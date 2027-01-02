pub mod session_features;
pub mod session_runtime;

use remotex_capture::{DisplayDescriptor, ScreenCapturer};
use remotex_common::{APP_NAME, APP_VERSION};
use remotex_core::CoreError;
use remotex_crypto::SecureKeyStore;
use remotex_device_identity::{DeviceIdentityManager, DeviceIdentityStatus};
use remotex_input::RemoteInputEvent;
use remotex_platform::{PlatformAdapter, PlatformCapabilities};
use remotex_transport::control_api::{DeviceRegistrationMetadata, RegisteredDeviceRecord};
use remotex_transport::ControlPlaneClient;
use serde::Serialize;
use session_runtime::{HardwareProfileDto, NativeRuntimeState, SessionRuntimeSnapshot};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use tauri::ipc::{Channel, Response as IpcBinaryResponse};
use tauri::State;

static GLOBAL_EMERGENCY_INPUT_STOP: AtomicBool = AtomicBool::new(false);

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SystemInfoResponse {
    pub app_name: String,
    pub app_version: String,
    pub runtime_mode: String,
    pub os: remotex_common::OsKind,
    pub arch: remotex_common::CpuArch,
    pub display_server: remotex_common::DisplayServerKind,
    pub platform_capabilities: PlatformCapabilities,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PreviewDeviceIdentityResponse {
    pub preview_device_id: String,
    pub formatted_device_id: String,
    pub is_persistent: bool,
    pub notice: String,
    pub device_uuid: String,
    pub key_id: String,
    pub key_version: u32,
    pub public_key_b64: String,
    pub fingerprint_sha256: String,
    pub storage_backend: String,
    pub status: String,
    pub server_registered: bool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ConnectionStatusResponse {
    pub phase: String,
    pub signaling_state: String,
    pub session_state: String,
    pub remote_connections_implemented: bool,
    pub summary: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeDisplayResponse {
    pub id: u32,
    pub name: String,
    pub is_primary: bool,
    pub origin_x: i32,
    pub origin_y: i32,
    pub logical_width: u32,
    pub logical_height: u32,
    pub physical_width: u32,
    pub physical_height: u32,
    pub scale_factor: f64,
}

impl From<DisplayDescriptor> for NativeDisplayResponse {
    fn from(d: DisplayDescriptor) -> Self {
        Self {
            id: d.id,
            name: d.name,
            is_primary: d.is_primary,
            origin_x: d.origin_x,
            origin_y: d.origin_y,
            logical_width: d.logical_width,
            logical_height: d.logical_height,
            physical_width: d.physical_width,
            physical_height: d.physical_height,
            scale_factor: d.scale_factor,
        }
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ConnectionAttemptResponse {
    pub accepted: bool,
    pub target_formatted_id: String,
    pub code: String,
    pub message: String,
}

fn active_platform_adapter() -> Box<dyn PlatformAdapter> {
    #[cfg(target_os = "windows")]
    {
        Box::new(remotex_native_windows::WindowsPlatformAdapter)
    }
    #[cfg(target_os = "macos")]
    {
        Box::new(remotex_native_macos::MacOsPlatformAdapter)
    }
    #[cfg(target_os = "linux")]
    {
        Box::new(remotex_native_linux::LinuxPlatformAdapter)
    }
    #[cfg(not(any(target_os = "windows", target_os = "macos", target_os = "linux")))]
    {
        compile_error!("Unsupported target OS for RemoteX desktop binary")
    }
}

fn active_key_store() -> Box<dyn SecureKeyStore> {
    #[cfg(target_os = "windows")]
    {
        Box::new(remotex_native_windows::WindowsKeyStore)
    }
    #[cfg(target_os = "macos")]
    {
        Box::new(remotex_native_macos::MacOsKeychainStore)
    }
    #[cfg(target_os = "linux")]
    {
        Box::new(remotex_native_linux::LinuxKeyStore)
    }
    #[cfg(not(any(target_os = "windows", target_os = "macos", target_os = "linux")))]
    {
        Box::new(remotex_crypto::StubKeyStore)
    }
}

struct BoxedKeyStore(Box<dyn SecureKeyStore>);

impl SecureKeyStore for BoxedKeyStore {
    fn backend_name(&self) -> &'static str {
        self.0.backend_name()
    }

    fn is_os_backed(&self) -> bool {
        self.0.is_os_backed()
    }

    fn store_secret(
        &self,
        service: &str,
        account: &str,
        secret: &[u8],
    ) -> remotex_core::CoreResult<()> {
        self.0.store_secret(service, account, secret)
    }

    fn load_secret(
        &self,
        service: &str,
        account: &str,
    ) -> remotex_core::CoreResult<Option<Vec<u8>>> {
        self.0.load_secret(service, account)
    }

    fn delete_secret(&self, service: &str, account: &str) -> remotex_core::CoreResult<()> {
        self.0.delete_secret(service, account)
    }
}

fn status_slug(status: DeviceIdentityStatus) -> &'static str {
    match status {
        DeviceIdentityStatus::Active => "active",
        DeviceIdentityStatus::Revoked => "revoked",
        DeviceIdentityStatus::KeyringLocked => "keyring_locked",
        DeviceIdentityStatus::KeyringUnavailable => "keyring_unavailable",
    }
}

fn map_identity_summary(
    summary: remotex_device_identity::DeviceIdentitySummary,
) -> PreviewDeviceIdentityResponse {
    PreviewDeviceIdentityResponse {
        preview_device_id: summary.device_id.as_str().to_string(),
        formatted_device_id: summary.device_id.format_spaced(),
        is_persistent: summary.is_persistent,
        notice: summary.notice,
        device_uuid: summary.device_uuid,
        key_id: summary.key_id,
        key_version: summary.key_version,
        public_key_b64: summary.public_key_b64,
        fingerprint_sha256: summary.fingerprint_sha256,
        storage_backend: summary.storage_backend,
        status: status_slug(summary.status).to_string(),
        server_registered: summary.server_registered,
    }
}

fn honest_keyring_error_response(err: CoreError, backend: &str) -> PreviewDeviceIdentityResponse {
    let (status, notice) = match err {
        CoreError::KeyringLocked(msg) => ("keyring_locked", msg),
        CoreError::KeyringUnavailable(msg) => ("keyring_unavailable", msg),
        CoreError::DeviceRevoked(msg) => ("revoked", msg),
        other => ("keyring_unavailable", other.to_string()),
    };
    PreviewDeviceIdentityResponse {
        preview_device_id: "000000000".to_string(),
        formatted_device_id: "--- --- ---".to_string(),
        is_persistent: false,
        notice,
        device_uuid: String::new(),
        key_id: String::new(),
        key_version: 0,
        public_key_b64: String::new(),
        fingerprint_sha256: String::new(),
        storage_backend: backend.to_string(),
        status: status.to_string(),
        server_registered: false,
    }
}

pub fn load_or_create_device_identity_with_store<S: SecureKeyStore>(
    mgr: &DeviceIdentityManager<S>,
) -> PreviewDeviceIdentityResponse {
    let backend = mgr.store().backend_name();
    match mgr.load_or_create() {
        Ok(summary) => map_identity_summary(summary),
        Err(err) => honest_keyring_error_response(err, backend),
    }
}

fn active_screen_capturer() -> Box<dyn ScreenCapturer> {
    #[cfg(target_os = "windows")]
    {
        Box::new(remotex_native_windows::WindowsScreenCapturer::default())
    }
    #[cfg(target_os = "macos")]
    {
        Box::new(remotex_native_macos::MacOsScreenCapturer::default())
    }
    #[cfg(target_os = "linux")]
    {
        Box::new(remotex_native_linux::LinuxScreenCapturer::default())
    }
    #[cfg(not(any(target_os = "windows", target_os = "macos", target_os = "linux")))]
    {
        Box::new(remotex_capture::StubScreenCapturer)
    }
}

pub mod commands {
    use super::*;
    use remotex_platform::{detect_cpu_arch, detect_host_os};

    #[tauri::command]
    pub fn get_system_info() -> SystemInfoResponse {
        let adapter = active_platform_adapter();
        let capabilities = adapter.capabilities();
        SystemInfoResponse {
            app_name: APP_NAME.to_string(),
            app_version: APP_VERSION.to_string(),
            runtime_mode: "tauri".to_string(),
            os: detect_host_os(),
            arch: detect_cpu_arch(),
            display_server: adapter.display_server(),
            platform_capabilities: capabilities,
        }
    }

    #[tauri::command]
    pub fn get_device_identity() -> PreviewDeviceIdentityResponse {
        let mgr = DeviceIdentityManager::new(BoxedKeyStore(active_key_store()));
        load_or_create_device_identity_with_store(&mgr)
    }

    #[tauri::command]
    pub fn get_preview_device_id() -> Result<PreviewDeviceIdentityResponse, String> {
        Ok(get_device_identity())
    }

    #[tauri::command]
    pub fn rotate_device_key() -> Result<PreviewDeviceIdentityResponse, String> {
        let mgr = DeviceIdentityManager::new(BoxedKeyStore(active_key_store()));
        mgr.rotate_key()
            .map(map_identity_summary)
            .map_err(|e| e.to_string())
    }

    #[tauri::command]
    pub fn revoke_device_identity() -> Result<PreviewDeviceIdentityResponse, String> {
        let mgr = DeviceIdentityManager::new(BoxedKeyStore(active_key_store()));
        mgr.revoke()
            .map(map_identity_summary)
            .map_err(|e| e.to_string())
    }

    #[tauri::command]
    pub fn reprovision_device_identity() -> Result<PreviewDeviceIdentityResponse, String> {
        let mgr = DeviceIdentityManager::new(BoxedKeyStore(active_key_store()));
        mgr.reprovision_after_revocation()
            .map(map_identity_summary)
            .map_err(|e| e.to_string())
    }

    #[tauri::command]
    pub fn list_native_displays() -> Result<Vec<NativeDisplayResponse>, String> {
        let capturer = active_screen_capturer();
        capturer
            .list_displays()
            .map(|list| list.into_iter().map(NativeDisplayResponse::from).collect())
            .map_err(|e| e.to_string())
    }

    #[tauri::command]
    pub async fn register_device_with_control_plane(
        api_base_url: String,
        access_token: String,
        device_name: String,
    ) -> Result<PreviewDeviceIdentityResponse, String> {
        let client = ControlPlaneClient::new(api_base_url).map_err(|e| e.to_string())?;
        let mgr = DeviceIdentityManager::new(BoxedKeyStore(active_key_store()));
        let os_name = match detect_host_os() {
            remotex_common::OsKind::Macos => "macos",
            remotex_common::OsKind::Windows => "windows",
            _ => "linux",
        };
        let arch_name = match detect_cpu_arch() {
            remotex_common::CpuArch::Arm64 => "arm64",
            _ => "x86_64",
        };
        let meta = DeviceRegistrationMetadata {
            device_name,
            os: os_name.to_string(),
            os_version: std::env::consts::OS.to_string(),
            arch: arch_name.to_string(),
            app_version: APP_VERSION.to_string(),
            organization_id: None,
        };
        let _ = client
            .register_device(&access_token, &mgr, meta)
            .await
            .map_err(|e| e.to_string())?;
        Ok(load_or_create_device_identity_with_store(&mgr))
    }

    #[tauri::command]
    pub fn get_hardware_profile() -> HardwareProfileDto {
        session_runtime::detect_hardware_profile()
    }

    #[tauri::command]
    pub fn request_screen_recording_permission() -> Option<bool> {
        #[cfg(target_os = "macos")]
        {
            remotex_native_macos::request_screen_recording()
        }
        #[cfg(not(target_os = "macos"))]
        {
            None
        }
    }

    #[tauri::command]
    pub fn request_accessibility_permission() -> Option<bool> {
        #[cfg(target_os = "macos")]
        {
            remotex_native_macos::check_accessibility(true)
        }
        #[cfg(not(target_os = "macos"))]
        {
            None
        }
    }

    #[tauri::command]
    pub fn open_permission_settings(permission_id: String) -> Result<(), String> {
        #[cfg(target_os = "macos")]
        {
            let url = match permission_id.as_str() {
                "macos_screen_recording" => {
                    "x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture"
                }
                "macos_accessibility" => {
                    "x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility"
                }
                _ => {
                    return Err(format!(
                        "Unsupported permission settings id: {permission_id}"
                    ))
                }
            };
            std::process::Command::new("/usr/bin/open")
                .arg(url)
                .status()
                .map_err(|e| format!("Failed to open macOS System Settings: {e}"))?;
            Ok(())
        }
        #[cfg(not(target_os = "macos"))]
        {
            let _ = permission_id;
            Ok(())
        }
    }

    #[tauri::command]
    pub fn relaunch_app(app: tauri::AppHandle) {
        app.restart();
    }

    #[tauri::command]
    pub async fn register_and_connect_signaling(
        state: State<'_, Arc<NativeRuntimeState>>,
        api_base_url: String,
        ws_url: String,
        access_token: String,
        device_name: String,
    ) -> Result<RegisteredDeviceRecord, String> {
        let store: Arc<dyn SecureKeyStore> = Arc::from(active_key_store());
        state
            .register_and_connect(api_base_url, ws_url, access_token, device_name, store)
            .await
            .map_err(|e| e.to_string())
    }

    #[tauri::command]
    pub async fn list_account_devices(
        state: State<'_, Arc<NativeRuntimeState>>,
        api_base_url: Option<String>,
        access_token: Option<String>,
    ) -> Result<Vec<RegisteredDeviceRecord>, String> {
        state
            .refresh_devices(api_base_url, access_token)
            .await
            .map_err(|e| e.to_string())
    }

    #[allow(clippy::too_many_arguments)]
    #[tauri::command]
    pub async fn respond_connection_request_native(
        state: State<'_, Arc<NativeRuntimeState>>,
        request_id: String,
        approve: bool,
        allow_view: bool,
        allow_control: bool,
        allow_clipboard: Option<bool>,
        allow_file_transfer: Option<bool>,
        allow_multi_monitor: Option<bool>,
        display_id: u32,
        ice_policy: String,
    ) -> Result<SessionRuntimeSnapshot, String> {
        state
            .respond_connection_request(
                request_id,
                approve,
                allow_view,
                allow_control,
                allow_clipboard.unwrap_or(false),
                allow_file_transfer.unwrap_or(false),
                allow_multi_monitor.unwrap_or(true),
                display_id,
                ice_policy,
            )
            .await
            .map_err(|e| e.to_string())
    }

    #[tauri::command]
    pub async fn start_viewer_session_native(
        state: State<'_, Arc<NativeRuntimeState>>,
        target_device_id: String,
        request_control: bool,
        request_clipboard: Option<bool>,
        request_file_transfer: Option<bool>,
        ice_policy: String,
    ) -> Result<SessionRuntimeSnapshot, String> {
        state
            .start_viewer_session(
                target_device_id,
                request_control,
                request_clipboard.unwrap_or(false),
                request_file_transfer.unwrap_or(false),
                ice_policy,
            )
            .await
            .map_err(|e| e.to_string())
    }

    #[tauri::command]
    pub async fn send_session_file_bytes(
        state: State<'_, Arc<NativeRuntimeState>>,
        file_name: String,
        bytes_base64: String,
    ) -> Result<(), String> {
        state
            .send_file_bytes(file_name, bytes_base64)
            .await
            .map_err(|e| e.to_string())
    }

    #[tauri::command]
    pub async fn set_host_clipboard_enabled(
        state: State<'_, Arc<NativeRuntimeState>>,
        enabled: bool,
    ) -> Result<(), String> {
        state
            .set_host_clipboard_enabled(enabled)
            .await
            .map_err(|e| e.to_string())
    }

    #[tauri::command]
    pub async fn set_host_file_transfer_enabled(
        state: State<'_, Arc<NativeRuntimeState>>,
        enabled: bool,
    ) -> Result<(), String> {
        state
            .set_host_file_transfer_enabled(enabled)
            .await
            .map_err(|e| e.to_string())
    }

    #[tauri::command]
    pub async fn switch_session_display(
        state: State<'_, Arc<NativeRuntimeState>>,
        display_id: u32,
    ) -> Result<(), String> {
        state
            .switch_display(display_id)
            .await
            .map_err(|e| e.to_string())
    }

    #[tauri::command]
    pub async fn set_session_quality(
        state: State<'_, Arc<NativeRuntimeState>>,
        quality: String,
    ) -> Result<(), String> {
        state
            .set_session_quality(quality)
            .await
            .map_err(|e| e.to_string())
    }

    #[tauri::command]
    pub async fn subscribe_viewer_video(
        state: State<'_, Arc<NativeRuntimeState>>,
        mode: String,
        on_frame: Channel<IpcBinaryResponse>,
    ) -> Result<(), String> {
        state.subscribe_viewer_video(mode, on_frame).await;
        Ok(())
    }

    #[tauri::command]
    pub async fn send_viewer_input_event(
        state: State<'_, Arc<NativeRuntimeState>>,
        event: RemoteInputEvent,
        reliable: bool,
    ) -> Result<(), String> {
        state
            .send_viewer_input(event, reliable)
            .await
            .map_err(|e| e.to_string())
    }

    #[tauri::command]
    pub async fn set_host_remote_input_enabled(
        state: State<'_, Arc<NativeRuntimeState>>,
        enabled: bool,
    ) -> Result<(), String> {
        state
            .set_host_remote_input_enabled(enabled)
            .await
            .map_err(|e| e.to_string())
    }

    #[tauri::command]
    pub async fn get_live_session_telemetry(
        state: State<'_, Arc<NativeRuntimeState>>,
    ) -> Result<SessionRuntimeSnapshot, String> {
        Ok(state.get_telemetry().await)
    }

    #[tauri::command]
    pub async fn disconnect_active_session(
        state: State<'_, Arc<NativeRuntimeState>>,
    ) -> Result<(), String> {
        state.disconnect_session().await.map_err(|e| e.to_string())
    }

    const AUTH_KEYRING_SERVICE: &str = "io.remotex.auth";
    const AUTH_REFRESH_ACCOUNT: &str = "supabase-refresh-token";

    #[tauri::command]
    pub fn store_auth_refresh_token(refresh_token: String) -> Result<(), String> {
        let trimmed = refresh_token.trim();
        if trimmed.is_empty() {
            return Err("Refresh token cannot be empty".to_string());
        }
        let store = active_key_store();
        store
            .store_secret(
                AUTH_KEYRING_SERVICE,
                AUTH_REFRESH_ACCOUNT,
                trimmed.as_bytes(),
            )
            .map_err(|e| e.to_string())
    }

    #[tauri::command]
    pub fn load_auth_refresh_token() -> Result<Option<String>, String> {
        let store = active_key_store();
        let bytes = store
            .load_secret(AUTH_KEYRING_SERVICE, AUTH_REFRESH_ACCOUNT)
            .map_err(|e| e.to_string())?;
        match bytes {
            Some(b) => {
                let s = String::from_utf8(b)
                    .map_err(|_| "Stored refresh token is invalid UTF-8".to_string())?;
                if s.trim().is_empty() {
                    Ok(None)
                } else {
                    Ok(Some(s))
                }
            }
            None => Ok(None),
        }
    }

    #[tauri::command]
    pub fn clear_auth_refresh_token() -> Result<(), String> {
        let store = active_key_store();
        store
            .delete_secret(AUTH_KEYRING_SERVICE, AUTH_REFRESH_ACCOUNT)
            .map_err(|e| e.to_string())
    }

    #[tauri::command]
    pub async fn update_runtime_access_token(
        state: State<'_, Arc<NativeRuntimeState>>,
        access_token: String,
    ) -> Result<(), String> {
        state.update_access_token(access_token).await;
        Ok(())
    }

    #[tauri::command]
    pub async fn request_session_keyframe(
        state: State<'_, Arc<NativeRuntimeState>>,
    ) -> Result<(), String> {
        state.request_keyframe().await.map_err(|e| e.to_string())
    }

    #[tauri::command]
    pub async fn trigger_emergency_input_stop(
        state: State<'_, Arc<NativeRuntimeState>>,
    ) -> Result<bool, String> {
        GLOBAL_EMERGENCY_INPUT_STOP.store(true, Ordering::SeqCst);
        state
            .trigger_emergency_stop()
            .await
            .map_err(|e| e.to_string())?;
        Ok(true)
    }

    #[tauri::command]
    pub fn get_connection_status() -> ConnectionStatusResponse {
        let state = remotex_session::SessionStateMachine::default().state();
        let session_state = match state {
            remotex_session::SessionState::Idle => "idle",
            _ => "unknown",
        };
        ConnectionStatusResponse {
            phase: "native_engine_wired".to_string(),
            signaling_state: "ready_when_authenticated".to_string(),
            session_state: session_state.to_string(),
            remote_connections_implemented: true,
            summary: "Native engine wired: Ed25519 identity, WebRTC (webrtc-rs 0.12) + ADR-007 signaling, VideoToolbox H.264 HW codec (macOS), NSPasteboard clipboard sync, chunked SHA-256 file transfer, and AuthorizedInputGate."
                .to_string(),
        }
    }

    #[tauri::command]
    pub fn request_remote_connection(
        target_device_id: String,
    ) -> Result<ConnectionAttemptResponse, String> {
        let parsed = remotex_device_identity::DeviceId::parse(&target_device_id)
            .map_err(|e| e.to_string())?;
        Ok(ConnectionAttemptResponse {
            accepted: false,
            target_formatted_id: parsed.format_spaced(),
            code: "NOT_IMPLEMENTED".to_string(),
            message: format!(
                "Connection to {} cannot be started yet: WebRTC transport and signaling integration are scheduled for later Phase 2/3 milestones.",
                parsed.format_spaced()
            ),
        })
    }

    /// Phase 6.1: collect privacy-minimised local health metrics. Runs off the main thread
    /// because CPU sampling sleeps for the sysinfo minimum update interval.
    #[tauri::command]
    pub async fn collect_health_snapshot() -> Result<remotex_diagnostics::HealthSnapshot, String> {
        let now = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map_err(|e| e.to_string())?
            .as_secs();
        tauri::async_runtime::spawn_blocking(move || {
            remotex_diagnostics::collect_health_snapshot(now)
        })
        .await
        .map_err(|e| e.to_string())
    }
}

pub fn run() {
    let runtime_state = Arc::new(NativeRuntimeState::default());
    tauri::Builder::default()
        .manage(runtime_state)
        .invoke_handler(tauri::generate_handler![
            commands::get_system_info,
            commands::get_hardware_profile,
            commands::get_device_identity,
            commands::get_preview_device_id,
            commands::rotate_device_key,
            commands::revoke_device_identity,
            commands::reprovision_device_identity,
            commands::get_connection_status,
            commands::request_remote_connection,
            commands::collect_health_snapshot,
            commands::list_native_displays,
            commands::request_screen_recording_permission,
            commands::request_accessibility_permission,
            commands::open_permission_settings,
            commands::relaunch_app,
            commands::register_device_with_control_plane,
            commands::register_and_connect_signaling,
            commands::list_account_devices,
            commands::respond_connection_request_native,
            commands::start_viewer_session_native,
            commands::send_session_file_bytes,
            commands::set_host_clipboard_enabled,
            commands::set_host_file_transfer_enabled,
            commands::switch_session_display,
            commands::set_session_quality,
            commands::subscribe_viewer_video,
            commands::send_viewer_input_event,
            commands::set_host_remote_input_enabled,
            commands::get_live_session_telemetry,
            commands::disconnect_active_session,
            commands::request_session_keyframe,
            commands::update_runtime_access_token,
            commands::store_auth_refresh_token,
            commands::load_auth_refresh_token,
            commands::clear_auth_refresh_token,
            commands::trigger_emergency_input_stop,
        ])
        .run(tauri::generate_context!())
        .expect("error while running RemoteX Tauri application");
}

#[cfg(test)]
mod tests {
    use super::commands::*;
    use super::*;
    use remotex_crypto::InMemoryKeyStore;

    #[test]
    fn connection_request_never_fakes_success() {
        let res = request_remote_connection("482 910 334".to_string()).expect("valid id format");
        assert!(!res.accepted);
        assert_eq!(res.code, "NOT_IMPLEMENTED");
    }

    #[test]
    fn system_info_reports_tauri_mode() {
        let info = get_system_info();
        assert_eq!(info.app_name, "RemoteX");
        assert_eq!(info.runtime_mode, "tauri");
    }

    #[test]
    fn native_display_response_serializes_camel_case_fields() {
        let dto = NativeDisplayResponse::from(DisplayDescriptor {
            id: 1,
            name: "Display 1 (Primary)".to_string(),
            is_primary: true,
            origin_x: 0,
            origin_y: 0,
            logical_width: 1440,
            logical_height: 900,
            physical_width: 2880,
            physical_height: 1800,
            scale_factor: 2.0,
        });
        let val = serde_json::to_value(dto).expect("serialize NativeDisplayResponse");
        assert_eq!(val["isPrimary"], true);
        assert_eq!(val["originX"], 0);
        assert_eq!(val["originY"], 0);
        assert_eq!(val["logicalWidth"], 1440);
        assert_eq!(val["logicalHeight"], 900);
        assert_eq!(val["physicalWidth"], 2880);
        assert_eq!(val["physicalHeight"], 1800);
        assert_eq!(val["scaleFactor"], 2.0);
        assert!(val.get("scale_factor").is_none());
    }

    #[test]
    fn device_identity_handler_reports_honest_locked_unavailable_and_revoked_states() {
        let store = InMemoryKeyStore::new();
        let mgr = DeviceIdentityManager::new(store.clone());

        let active = load_or_create_device_identity_with_store(&mgr);
        assert_eq!(active.status, "active");
        assert_eq!(active.key_version, 1);
        assert_eq!(active.fingerprint_sha256.len(), 64);

        store.set_locked(true);
        let locked = load_or_create_device_identity_with_store(&mgr);
        assert_eq!(locked.status, "keyring_locked");
        assert_eq!(locked.formatted_device_id, "--- --- ---");

        store.set_locked(false);
        store.set_unavailable(true);
        let unavail = load_or_create_device_identity_with_store(&mgr);
        assert_eq!(unavail.status, "keyring_unavailable");

        store.set_unavailable(false);
        let rev = mgr.revoke().expect("revoke");
        let mapped_rev = map_identity_summary(rev);
        assert_eq!(mapped_rev.status, "revoked");
        assert!(!mapped_rev.is_persistent);

        let reprov = mgr.reprovision_after_revocation().expect("reprovision");
        let mapped_reprov = map_identity_summary(reprov);
        assert_eq!(mapped_reprov.status, "active");
        assert_eq!(mapped_reprov.is_persistent, active.is_persistent);
        assert_eq!(mapped_reprov.key_version, 1);
        assert_eq!(mapped_reprov.fingerprint_sha256.len(), 64);
        assert_ne!(mapped_reprov.fingerprint_sha256, active.fingerprint_sha256);
    }
}

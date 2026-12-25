//! Thread-safe Tauri native session coordinator for real Mac-to-Mac sessions.
//! Strictly obeys `unsafe_code = "forbid"`, default-deny remote input, explicit host
//! consent (view and control granted separately), and zero synthetic frame fallbacks.

use crate::session_features::{
    decode_and_verify_file_envelope, encode_file_envelope, received_files_dir, sha256_hex,
    unique_destination_path, BulkTransferReassembler, ClipboardSyncMessage, ReceivedFileDto,
    MAX_FILE_TRANSFER_BYTES,
};
use base64::engine::general_purpose::STANDARD as B64_STD;
use base64::Engine as _;
use bytes::Bytes;
#[cfg(any(target_os = "macos", target_os = "windows"))]
use remotex_capture::{CaptureConfig, ScreenCapturer};
use remotex_common::{OsKind, APP_VERSION};
use remotex_core::{CoreError, CoreResult};
use remotex_crypto::SecureKeyStore;
use remotex_device_identity::DeviceIdentityManager;
use remotex_input::{
    AuthorizedInputGate, InputController, RemoteInputEvent, ShortcutPlatformPolicy,
};
use remotex_transport::control_api::{
    DeviceRegistrationMetadata, RegisteredDeviceRecord, RequestedCapabilities, SessionPermissions,
    TurnCredentialsBundle,
};
use remotex_transport::qos::{BulkChunkFrame, ChannelKind};
use remotex_transport::webrtc_session::{
    IceTransportPolicyMode, TransportSession, WebRtcSessionConfig, WebRtcTransportSession,
};
use remotex_transport::{
    ControlPlaneClient, SignalingClient, SignalingEvent, SignalingSessionRole,
};
use remotex_video::{
    annexb_to_avcc_vcl, build_avcc_extradata, contains_idr_nalu, extract_sps_pps_from_annexb,
};
#[cfg(any(target_os = "macos", target_os = "windows"))]
use remotex_video::{CongestionFramePacer, EncodedPacket, EncoderConfig, VideoEncoder};
#[cfg(target_os = "macos")]
use remotex_video::{H264PacketFormat, VideoDecoder};
use serde::{Deserialize, Serialize};
use std::sync::atomic::{AtomicBool, AtomicI64, AtomicU32, AtomicU64, AtomicU8, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};
use tauri::ipc::{Channel, Response as IpcBinaryResponse};
use tokio::sync::{Mutex, RwLock};
use tokio::task::JoinHandle;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HardwareProfileDto {
    pub chip: String,
    pub model: String,
    pub os_name: String,
    pub os_version: String,
    pub os_build: String,
    pub arch: String,
    pub total_ram_bytes: u64,
    pub total_ram_gb: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct IncomingRequestDto {
    pub id: String,
    pub requester_device_uuid: String,
    pub requester_public_device_id: String,
    pub requester_device_name: String,
    pub requested_capabilities: SessionPermissions,
    pub expires_at: String,
    pub status: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionRuntimeSnapshot {
    pub role: String,
    pub signaling_state: String,
    pub session_state: String,
    pub session_id: Option<String>,
    pub peer_device_id: Option<String>,
    pub visual_sas: Option<String>,
    pub granted_permissions: Option<SessionPermissions>,
    pub remote_input_enabled: bool,
    pub emergency_stopped: bool,
    pub ice_policy: String,
    pub local_candidate_type: Option<String>,
    pub remote_candidate_type: Option<String>,
    pub local_candidate_addr: Option<String>,
    pub remote_candidate_addr: Option<String>,
    pub video_width: u32,
    pub video_height: u32,
    pub fps: f64,
    pub encode_latency_ms: f64,
    pub decode_latency_ms: f64,
    pub rtt_ms: Option<f64>,
    pub jitter_ms: f64,
    pub rtp_packets_lost: u64,
    pub frames_dropped: u64,
    pub encoder_hw_active: bool,
    pub decoder_hw_active: bool,
    pub process_rss_mb: f64,
    pub process_cpu_percent: f64,
    pub total_system_ram_mb: f64,
    pub last_error: Option<String>,
    pub incoming_requests: Vec<IncomingRequestDto>,
    pub registered_devices: Vec<RegisteredDeviceRecord>,
    pub video_subscriber_mode: Option<String>,
    pub clipboard_sync_active: bool,
    pub last_clipboard_sync: Option<String>,
    pub file_transfer_active: bool,
    pub file_transfers_sent: u64,
    pub file_transfer_status: Option<String>,
    pub active_display_id: u32,
    pub received_files: Vec<ReceivedFileDto>,
}

impl Default for SessionRuntimeSnapshot {
    fn default() -> Self {
        Self {
            role: "idle".to_string(),
            signaling_state: "disconnected".to_string(),
            session_state: "idle".to_string(),
            session_id: None,
            peer_device_id: None,
            visual_sas: None,
            granted_permissions: None,
            remote_input_enabled: false,
            emergency_stopped: false,
            ice_policy: "all".to_string(),
            local_candidate_type: None,
            remote_candidate_type: None,
            local_candidate_addr: None,
            remote_candidate_addr: None,
            video_width: 0,
            video_height: 0,
            fps: 0.0,
            encode_latency_ms: 0.0,
            decode_latency_ms: 0.0,
            rtt_ms: None,
            jitter_ms: 0.0,
            rtp_packets_lost: 0,
            frames_dropped: 0,
            encoder_hw_active: false,
            decoder_hw_active: false,
            process_rss_mb: 0.0,
            process_cpu_percent: 0.0,
            total_system_ram_mb: 0.0,
            last_error: None,
            incoming_requests: Vec::new(),
            registered_devices: Vec::new(),
            video_subscriber_mode: None,
            clipboard_sync_active: false,
            last_clipboard_sync: None,
            file_transfer_active: false,
            file_transfers_sent: 0,
            file_transfer_status: None,
            active_display_id: 0,
            received_files: Vec::new(),
        }
    }
}

/// Platform-isolated dynamic hardware profile query.
pub fn detect_hardware_profile() -> HardwareProfileDto {
    #[cfg(target_os = "macos")]
    {
        let p = remotex_native_macos::query_macos_hardware_profile();
        HardwareProfileDto {
            chip: p.chip,
            model: p.model,
            os_name: "macOS".to_string(),
            os_version: p.os_version,
            os_build: p.os_build,
            arch: std::env::consts::ARCH.to_string(),
            total_ram_bytes: p.total_ram_bytes,
            total_ram_gb: p.total_ram_bytes as f64 / (1024.0 * 1024.0 * 1024.0),
        }
    }
    #[cfg(not(target_os = "macos"))]
    {
        HardwareProfileDto {
            chip: std::env::consts::ARCH.to_string(),
            model: std::env::consts::OS.to_string(),
            os_name: std::env::consts::OS.to_string(),
            os_version: "unknown".to_string(),
            os_build: "unknown".to_string(),
            arch: std::env::consts::ARCH.to_string(),
            total_ram_bytes: 0,
            total_ram_gb: 0.0,
        }
    }
}

fn current_process_rss_and_cpu() -> (f64, f64) {
    #[cfg(target_os = "macos")]
    {
        let u = remotex_native_macos::query_process_resource_usage();
        (u.rss_mb, u.cpu_time_ms)
    }
    #[cfg(not(target_os = "macos"))]
    {
        (0.0, 0.0)
    }
}

#[derive(Clone)]
pub struct BoxedKeyStore(pub Arc<dyn SecureKeyStore>);

impl SecureKeyStore for BoxedKeyStore {
    fn backend_name(&self) -> &'static str {
        self.0.backend_name()
    }
    fn is_os_backed(&self) -> bool {
        self.0.is_os_backed()
    }
    fn store_secret(&self, service: &str, account: &str, secret: &[u8]) -> CoreResult<()> {
        self.0.store_secret(service, account, secret)
    }
    fn load_secret(&self, service: &str, account: &str) -> CoreResult<Option<Vec<u8>>> {
        self.0.load_secret(service, account)
    }
    fn delete_secret(&self, service: &str, account: &str) -> CoreResult<()> {
        self.0.delete_secret(service, account)
    }
}

struct PendingViewerApproval {
    session_id: String,
    host_public_key_b64: String,
    granted_capabilities: SessionPermissions,
    ice_servers: Vec<remotex_transport::TurnIceServer>,
    turn_expires_at_unix: i64,
}

type PendingApprovalSlot =
    Arc<Mutex<Option<tokio::sync::oneshot::Sender<Result<PendingViewerApproval, String>>>>>;
type ViewerVideoChannelSlot = Arc<Mutex<Option<(String, Channel<IpcBinaryResponse>)>>>;

pub struct NativeRuntimeState {
    pub snapshot: Arc<RwLock<SessionRuntimeSnapshot>>,
    api_client: Arc<Mutex<Option<ControlPlaneClient>>>,
    access_token: Arc<Mutex<Option<String>>>,
    signaling: Arc<Mutex<Option<SignalingClient>>>,
    identity_mgr: Arc<Mutex<Option<Arc<DeviceIdentityManager<BoxedKeyStore>>>>>,
    active_pc: Arc<Mutex<Option<Arc<WebRtcTransportSession>>>>,
    input_gate: Arc<Mutex<Option<AuthorizedInputGate<BoxedInputController>>>>,
    stop_session_flag: Arc<AtomicBool>,
    session_tasks: Arc<Mutex<Vec<JoinHandle<()>>>>,
    bg_tasks: Arc<Mutex<Vec<JoinHandle<()>>>>,
    pending_approval_tx: PendingApprovalSlot,
    last_cpu_sample: Arc<Mutex<(Instant, f64)>>,
    video_frames_counter: Arc<AtomicU64>,
    last_fps_sample: Arc<Mutex<(Instant, u64)>>,
    viewer_video_channel: ViewerVideoChannelSlot,
    last_sps: Arc<Mutex<Option<Vec<u8>>>>,
    last_pps: Arc<Mutex<Option<Vec<u8>>>>,
    pending_offers: Arc<Mutex<Vec<remotex_transport::SdpSignal>>>,
    pending_ice: Arc<Mutex<Vec<remotex_transport::IceCandidateSignal>>>,
    remote_sdp_applied: Arc<AtomicBool>,
    host_selected_display_id: Arc<AtomicU32>,
    host_quality_mode: Arc<AtomicU8>,
    host_loss_events: Arc<AtomicU64>,
    last_clipboard_change_count: Arc<AtomicI64>,
    last_clipboard_sha256: Arc<Mutex<Option<String>>>,
    transfer_id_counter: Arc<AtomicU32>,
}

impl Default for NativeRuntimeState {
    fn default() -> Self {
        let hw = detect_hardware_profile();
        let (_, cpu_ms) = current_process_rss_and_cpu();
        let snap = SessionRuntimeSnapshot {
            total_system_ram_mb: hw.total_ram_bytes as f64 / (1024.0 * 1024.0),
            ..SessionRuntimeSnapshot::default()
        };
        Self {
            snapshot: Arc::new(RwLock::new(snap)),
            api_client: Arc::new(Mutex::new(None)),
            access_token: Arc::new(Mutex::new(None)),
            signaling: Arc::new(Mutex::new(None)),
            identity_mgr: Arc::new(Mutex::new(None)),
            active_pc: Arc::new(Mutex::new(None)),
            input_gate: Arc::new(Mutex::new(None)),
            stop_session_flag: Arc::new(AtomicBool::new(false)),
            session_tasks: Arc::new(Mutex::new(Vec::new())),
            bg_tasks: Arc::new(Mutex::new(Vec::new())),
            pending_approval_tx: Arc::new(Mutex::new(None)),
            last_cpu_sample: Arc::new(Mutex::new((Instant::now(), cpu_ms))),
            video_frames_counter: Arc::new(AtomicU64::new(0)),
            last_fps_sample: Arc::new(Mutex::new((Instant::now(), 0))),
            viewer_video_channel: Arc::new(Mutex::new(None)),
            last_sps: Arc::new(Mutex::new(None)),
            last_pps: Arc::new(Mutex::new(None)),
            pending_offers: Arc::new(Mutex::new(Vec::new())),
            pending_ice: Arc::new(Mutex::new(Vec::new())),
            remote_sdp_applied: Arc::new(AtomicBool::new(false)),
            host_selected_display_id: Arc::new(AtomicU32::new(0)),
            host_quality_mode: Arc::new(AtomicU8::new(0)),
            host_loss_events: Arc::new(AtomicU64::new(0)),
            last_clipboard_change_count: Arc::new(AtomicI64::new(-1)),
            last_clipboard_sha256: Arc::new(Mutex::new(None)),
            transfer_id_counter: Arc::new(AtomicU32::new(1)),
        }
    }
}

fn current_os_kind() -> OsKind {
    if cfg!(target_os = "macos") {
        OsKind::Macos
    } else if cfg!(target_os = "windows") {
        OsKind::Windows
    } else {
        OsKind::Linux
    }
}

fn current_os_label() -> &'static str {
    match current_os_kind() {
        OsKind::Macos => "macos",
        OsKind::Windows => "windows",
        OsKind::Linux => "linux",
        OsKind::Unknown => "unknown",
    }
}

fn parse_os_kind(raw: &str) -> Option<OsKind> {
    match raw.trim().to_ascii_lowercase().as_str() {
        "macos" | "darwin" => Some(OsKind::Macos),
        "windows" | "win32" => Some(OsKind::Windows),
        "linux" => Some(OsKind::Linux),
        _ => None,
    }
}

fn read_local_clipboard_change_count() -> Option<i64> {
    #[cfg(target_os = "macos")]
    {
        remotex_native_macos::MacOsClipboard::change_count()
    }
    #[cfg(target_os = "windows")]
    {
        remotex_native_windows::WindowsClipboard::change_count()
    }
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        None
    }
}

fn read_local_clipboard_text() -> Option<String> {
    #[cfg(target_os = "macos")]
    {
        remotex_native_macos::MacOsClipboard::read_text()
            .ok()
            .flatten()
    }
    #[cfg(target_os = "windows")]
    {
        remotex_native_windows::WindowsClipboard::read_text()
            .ok()
            .flatten()
    }
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        None
    }
}

fn write_local_clipboard_text(text: &str) -> CoreResult<i64> {
    #[cfg(target_os = "macos")]
    {
        remotex_native_macos::MacOsClipboard::write_text(text)
    }
    #[cfg(target_os = "windows")]
    {
        remotex_native_windows::WindowsClipboard::write_text(text)
    }
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        let _ = text;
        Err(CoreError::NotImplemented(
            "Native clipboard sync is currently implemented for macOS and Windows".into(),
        ))
    }
}

async fn send_clipboard_payload(
    pc: &WebRtcTransportSession,
    transfer_id: u32,
    text: String,
) -> CoreResult<String> {
    let msg = ClipboardSyncMessage::from_text(text)?;
    let hash = msg.sha256.clone();
    let json = serde_json::to_vec(&msg)
        .map_err(|e| CoreError::Internal(format!("Serialize clipboard failed: {e}")))?;
    for frame in BulkChunkFrame::split_payload(transfer_id, &json) {
        pc.send_channel_message(ChannelKind::Clipboard, frame.encode())
            .await?;
    }
    Ok(hash)
}

fn parse_quality_mode(raw: &str) -> Option<(u8, &'static str)> {
    match raw.trim().to_ascii_lowercase().as_str() {
        "balanced" => Some((0, "balanced")),
        "hd" => Some((1, "hd")),
        "speed" => Some((2, "speed")),
        _ => None,
    }
}

#[allow(clippy::too_many_arguments)]
async fn handle_incoming_channel_message(
    msg: remotex_transport::IncomingChannelMessage,
    snap: &Arc<RwLock<SessionRuntimeSnapshot>>,
    gate_slot: Option<&Arc<Mutex<Option<AuthorizedInputGate<BoxedInputController>>>>>,
    host_display_slot: Option<&Arc<AtomicU32>>,
    host_quality_slot: Option<&Arc<AtomicU8>>,
    host_loss_slot: Option<&Arc<AtomicU64>>,
    clip_reasm: &mut BulkTransferReassembler,
    file_reasm: &mut BulkTransferReassembler,
    last_clip_count: &Arc<AtomicI64>,
    last_clip_hash: &Arc<Mutex<Option<String>>>,
) {
    match msg.channel {
        ChannelKind::InputReliable | ChannelKind::InputUnreliable => {
            if let Some(quality_slot) = host_quality_slot {
                if let Some(raw_q) = msg.payload.strip_prefix(b"QUALITY:") {
                    if let Ok(s) = std::str::from_utf8(raw_q) {
                        if let Some((mode, _)) = parse_quality_mode(s) {
                            quality_slot.store(mode, Ordering::Relaxed);
                        }
                    }
                }
            }
            if let Some(loss_slot) = host_loss_slot {
                if let Some(raw_loss) = msg.payload.strip_prefix(b"LOSS:") {
                    if let Ok(s) = std::str::from_utf8(raw_loss) {
                        let count = s.trim().parse::<u64>().unwrap_or(1).max(1);
                        loss_slot.fetch_add(count, Ordering::Relaxed);
                    }
                }
            }
            if let Some(gate_slot) = gate_slot {
                if let Ok(ev) = serde_json::from_slice::<RemoteInputEvent>(&msg.payload) {
                    let res = gate_slot.lock().await.as_mut().map(|g| g.handle_event(ev));
                    if let Some(Err(CoreError::PermissionDenied(reason))) = res {
                        let mut s = snap.write().await;
                        if s.last_error.as_deref() != Some(reason.as_str()) {
                            s.last_error = Some(reason);
                        }
                    }
                }
            }
        }
        ChannelKind::Clipboard => {
            let allowed = snap
                .read()
                .await
                .granted_permissions
                .as_ref()
                .is_some_and(|p| p.clipboard);
            if !allowed {
                return;
            }
            if let Some(frame) = BulkChunkFrame::decode(&msg.payload) {
                if let Ok(Some(full)) = clip_reasm.push_chunk(frame) {
                    if let Ok(parsed) = serde_json::from_slice::<ClipboardSyncMessage>(&full) {
                        if parsed.verify() {
                            let prev = last_clip_hash.lock().await.clone();
                            if prev.as_deref() != Some(parsed.sha256.as_str()) {
                                if let Ok(new_cc) = write_local_clipboard_text(&parsed.text) {
                                    last_clip_count.store(new_cc, Ordering::Relaxed);
                                    *last_clip_hash.lock().await = Some(parsed.sha256);
                                    snap.write().await.last_clipboard_sync =
                                        Some(format!("received ({} bytes)", parsed.text.len()));
                                }
                            }
                        }
                    }
                }
            }
        }
        ChannelKind::FileTransfer => {
            let allowed = snap
                .read()
                .await
                .granted_permissions
                .as_ref()
                .is_some_and(|p| p.file_transfer);
            if !allowed {
                return;
            }
            if let Some(frame) = BulkChunkFrame::decode(&msg.payload) {
                match file_reasm.push_chunk(frame) {
                    Ok(Some(full)) => match decode_and_verify_file_envelope(&full) {
                        Ok((header, data)) => {
                            let dir = received_files_dir();
                            if let Err(err) = std::fs::create_dir_all(&dir) {
                                snap.write().await.file_transfer_status =
                                    Some(format!("Failed creating download dir: {err}"));
                                return;
                            }
                            let dest = unique_destination_path(&dir, &header.file_name);
                            match std::fs::write(&dest, &data) {
                                Ok(()) => {
                                    let entry = ReceivedFileDto {
                                        file_name: dest
                                            .file_name()
                                            .and_then(|s| s.to_str())
                                            .unwrap_or(&header.file_name)
                                            .to_string(),
                                        saved_path: dest.display().to_string(),
                                        size_bytes: header.size_bytes,
                                        sha256_verified: true,
                                        received_at: chrono::Utc::now().to_rfc3339(),
                                    };
                                    let mut s = snap.write().await;
                                    s.file_transfer_status = Some(format!(
                                        "Received '{}' ({} bytes, SHA-256 verified)",
                                        entry.file_name, entry.size_bytes
                                    ));
                                    s.received_files.insert(0, entry);
                                    if s.received_files.len() > 20 {
                                        s.received_files.truncate(20);
                                    }
                                }
                                Err(err) => {
                                    snap.write().await.file_transfer_status =
                                        Some(format!("Failed saving received file: {err}"));
                                }
                            }
                        }
                        Err(err) => {
                            snap.write().await.file_transfer_status =
                                Some(format!("Rejected file transfer: {err}"));
                        }
                    },
                    Ok(None) => {}
                    Err(err) => {
                        snap.write().await.file_transfer_status =
                            Some(format!("File chunk error: {err}"));
                    }
                }
            }
        }
        ChannelKind::Telemetry => {
            if let Some(display_slot) = host_display_slot {
                if let Some(raw_id) = msg.payload.strip_prefix(b"DISPLAY:") {
                    let allowed = snap
                        .read()
                        .await
                        .granted_permissions
                        .as_ref()
                        .is_some_and(|p| p.multi_monitor);
                    if allowed {
                        if let Ok(s) = std::str::from_utf8(raw_id) {
                            if let Ok(id) = s.trim().parse::<u32>() {
                                display_slot.store(id, Ordering::Relaxed);
                                snap.write().await.active_display_id = id;
                            }
                        }
                    }
                }
            }
            if let Some(quality_slot) = host_quality_slot {
                if let Some(raw_q) = msg.payload.strip_prefix(b"QUALITY:") {
                    if let Ok(s) = std::str::from_utf8(raw_q) {
                        if let Some((mode, _)) = parse_quality_mode(s) {
                            quality_slot.store(mode, Ordering::Relaxed);
                        }
                    }
                }
            }
            if let Some(loss_slot) = host_loss_slot {
                if let Some(raw_loss) = msg.payload.strip_prefix(b"LOSS:") {
                    if let Ok(s) = std::str::from_utf8(raw_loss) {
                        let count = s.trim().parse::<u64>().unwrap_or(1).max(1);
                        loss_slot.fetch_add(count, Ordering::Relaxed);
                    }
                }
            }
            if let Some(gate_slot) = gate_slot {
                if let Some(raw_os) = msg.payload.strip_prefix(b"VIEWER_OS:") {
                    if let Ok(os_str) = std::str::from_utf8(raw_os) {
                        if let Some(viewer_os) = parse_os_kind(os_str) {
                            if let Some(g) = gate_slot.lock().await.as_mut() {
                                g.set_shortcut_policy(
                                    ShortcutPlatformPolicy::TranslatePrimaryShortcut {
                                        viewer_os,
                                        host_os: current_os_kind(),
                                    },
                                );
                            }
                        }
                    }
                }
            }
        }
    }
}

async fn flush_pending_ice(
    pc: &Arc<WebRtcTransportSession>,
    session_id: &str,
    pending_ice: &Arc<Mutex<Vec<remotex_transport::IceCandidateSignal>>>,
) {
    let buffered: Vec<remotex_transport::IceCandidateSignal> = {
        let mut q = pending_ice.lock().await;
        let mut mine = Vec::new();
        let mut rest = Vec::new();
        for c in q.drain(..) {
            if c.session_id == session_id {
                mine.push(c);
            } else {
                rest.push(c);
            }
        }
        *q = rest;
        mine
    };
    for cand in buffered {
        let _ = pc
            .add_ice_candidate(&cand.candidate, cand.sdp_mid, cand.sdp_mline_index)
            .await;
    }
}

async fn process_incoming_sdp(
    sdp_sig: remotex_transport::SdpSignal,
    pc: &Arc<WebRtcTransportSession>,
    ws_reply: &SignalingClient,
    mgr_reply: &Arc<DeviceIdentityManager<BoxedKeyStore>>,
    snap_ev: &Arc<RwLock<SessionRuntimeSnapshot>>,
    remote_sdp_applied: &Arc<AtomicBool>,
    pending_ice: &Arc<Mutex<Vec<remotex_transport::IceCandidateSignal>>>,
) {
    if sdp_sig.is_offer {
        match pc
            .apply_remote_offer_and_create_answer(&sdp_sig.sdp, &sdp_sig.attestation)
            .await
        {
            Ok(answer_sdp) => {
                remote_sdp_applied.store(true, Ordering::SeqCst);
                flush_pending_ice(pc, &sdp_sig.session_id, pending_ice).await;
                if let Err(err) = ws_reply
                    .send_attested_sdp(
                        &sdp_sig.session_id,
                        SignalingSessionRole::Host,
                        false,
                        &answer_sdp,
                        mgr_reply,
                    )
                    .await
                {
                    snap_ev.write().await.last_error =
                        Some(format!("Failed sending attested SDP answer: {err}"));
                }
            }
            Err(err) => {
                snap_ev.write().await.last_error =
                    Some(format!("ADR-007 SDP offer verification failed: {err}"));
                snap_ev.write().await.session_state = "error".to_string();
                let _ = pc.close().await;
            }
        }
    } else {
        match pc
            .apply_remote_answer(&sdp_sig.sdp, &sdp_sig.attestation)
            .await
        {
            Ok(()) => {
                remote_sdp_applied.store(true, Ordering::SeqCst);
                flush_pending_ice(pc, &sdp_sig.session_id, pending_ice).await;
            }
            Err(err) => {
                snap_ev.write().await.last_error =
                    Some(format!("ADR-007 SDP answer verification failed: {err}"));
                snap_ev.write().await.session_state = "error".to_string();
                let _ = pc.close().await;
            }
        }
    }
}

fn spawn_clipboard_watcher_task(
    pc: Arc<WebRtcTransportSession>,
    snap: Arc<RwLock<SessionRuntimeSnapshot>>,
    stop_flag: Arc<AtomicBool>,
    last_clip_count: Arc<AtomicI64>,
    last_clip_hash: Arc<Mutex<Option<String>>>,
    transfer_id_counter: Arc<AtomicU32>,
) -> JoinHandle<()> {
    tokio::spawn(async move {
        if let Err(_err) = pc.wait_connected(Duration::from_secs(20)).await {
            return;
        }
        if let Some(cc) = read_local_clipboard_change_count() {
            last_clip_count.store(cc, Ordering::Relaxed);
        }
        let mut interval = tokio::time::interval(Duration::from_millis(450));
        while !stop_flag.load(Ordering::Relaxed) {
            interval.tick().await;
            let allowed = snap
                .read()
                .await
                .granted_permissions
                .as_ref()
                .is_some_and(|p| p.clipboard);
            if !allowed {
                continue;
            }
            let Some(cur_cc) = read_local_clipboard_change_count() else {
                continue;
            };
            if cur_cc == last_clip_count.load(Ordering::Relaxed) {
                continue;
            }
            last_clip_count.store(cur_cc, Ordering::Relaxed);
            let Some(text) = read_local_clipboard_text() else {
                continue;
            };
            let new_hash = sha256_hex(text.as_bytes());
            if last_clip_hash.lock().await.as_deref() == Some(new_hash.as_str()) {
                continue;
            }
            let tid = transfer_id_counter.fetch_add(1, Ordering::Relaxed);
            let byte_len = text.len();
            if let Ok(sent_hash) = send_clipboard_payload(&pc, tid, text).await {
                *last_clip_hash.lock().await = Some(sent_hash);
                snap.write().await.last_clipboard_sync = Some(format!("sent ({byte_len} bytes)"));
            }
        }
    })
}

fn parse_ice_policy(raw: &str) -> IceTransportPolicyMode {
    if raw.eq_ignore_ascii_case("relay") || raw.eq_ignore_ascii_case("turn_only") {
        IceTransportPolicyMode::RelayOnly
    } else {
        IceTransportPolicyMode::All
    }
}

pub struct BoxedInputController(pub Box<dyn InputController>);

fn active_input_controller() -> BoxedInputController {
    #[cfg(target_os = "macos")]
    {
        BoxedInputController(Box::new(remotex_native_macos::MacOsInputController))
    }
    #[cfg(target_os = "windows")]
    {
        BoxedInputController(Box::new(remotex_native_windows::WindowsInputController))
    }
    #[cfg(target_os = "linux")]
    {
        BoxedInputController(Box::new(
            remotex_native_linux::LinuxInputController::default(),
        ))
    }
    #[cfg(not(any(target_os = "windows", target_os = "macos", target_os = "linux")))]
    {
        BoxedInputController(Box::new(remotex_input::StubInputController))
    }
}

impl InputController for BoxedInputController {
    fn permission_status(&self) -> remotex_input::InputPermissionStatus {
        self.0.permission_status()
    }
    fn inject_pointer(&self, event: remotex_input::NormalizedPointerEvent) -> CoreResult<()> {
        self.0.inject_pointer(event)
    }
    fn inject_scroll(&self, delta: remotex_input::ScrollDelta) -> CoreResult<()> {
        self.0.inject_scroll(delta)
    }
    fn inject_keyboard(&self, event: remotex_input::KeyboardEvent) -> CoreResult<()> {
        self.0.inject_keyboard(event)
    }
    fn release_all_modifiers(&self) -> CoreResult<()> {
        self.0.release_all_modifiers()
    }
}

impl NativeRuntimeState {
    pub async fn register_and_connect(
        &self,
        api_base_url: String,
        ws_url: String,
        access_token: String,
        device_name: String,
        keystore: Arc<dyn SecureKeyStore>,
    ) -> CoreResult<RegisteredDeviceRecord> {
        // Tear down prior background signaling loop if any
        for h in self.bg_tasks.lock().await.drain(..) {
            h.abort();
        }
        if let Some(old_ws) = self.signaling.lock().await.take() {
            old_ws.close();
        }

        self.snapshot.write().await.signaling_state = "connecting".to_string();
        let client = ControlPlaneClient::new(&api_base_url)?;
        let mgr = Arc::new(DeviceIdentityManager::new(BoxedKeyStore(keystore)));
        let hw = detect_hardware_profile();

        let os_name = if cfg!(target_os = "macos") {
            "macos"
        } else if cfg!(target_os = "windows") {
            "windows"
        } else {
            "linux"
        };
        let arch_name = if cfg!(target_arch = "aarch64") {
            "arm64"
        } else {
            "x86_64"
        };
        let record = client
            .register_device(
                &access_token,
                &mgr,
                DeviceRegistrationMetadata {
                    device_name,
                    os: os_name.to_string(),
                    os_version: format!("{} ({})", hw.os_version, hw.os_build),
                    arch: arch_name.to_string(),
                    app_version: APP_VERSION.to_string(),
                    organization_id: None,
                },
            )
            .await?;

        let devices = client
            .list_owned_devices(&access_token)
            .await
            .unwrap_or_default();
        let ws = SignalingClient::connect(&ws_url, Arc::clone(&mgr), true).await?;
        let _ = ws.send_heartbeat(0).await;

        *self.api_client.lock().await = Some(client);
        *self.access_token.lock().await = Some(access_token);
        let mgr_store_ref = Arc::clone(&mgr);
        *self.identity_mgr.lock().await = Some(mgr);
        *self.signaling.lock().await = Some(ws.clone());

        {
            let mut s = self.snapshot.write().await;
            s.signaling_state = "online".to_string();
            s.registered_devices = devices;
            s.last_error = None;
        }

        // Spawn heartbeat loop
        let ws_hb = ws.clone();
        let snap_hb = Arc::clone(&self.snapshot);
        let hb_handle = tokio::spawn(async move {
            let mut interval = tokio::time::interval(Duration::from_secs(15));
            loop {
                interval.tick().await;
                let active_count = u32::from(snap_hb.read().await.session_state == "active");
                let _ = ws_hb.send_heartbeat(active_count).await;
            }
        });

        // Spawn signaling event router
        let ws_ev = ws;
        let ws_reply = ws_ev.clone();
        let mgr_reply = Arc::clone(&mgr_store_ref);
        let snap_ev = Arc::clone(&self.snapshot);
        let pc_slot = Arc::clone(&self.active_pc);
        let approval_tx_slot = Arc::clone(&self.pending_approval_tx);
        let pending_offers_slot = Arc::clone(&self.pending_offers);
        let pending_ice_slot = Arc::clone(&self.pending_ice);
        let remote_sdp_slot = Arc::clone(&self.remote_sdp_applied);
        let ev_handle = tokio::spawn(async move {
            while let Some(ev) = ws_ev.next_event().await {
                match ev {
                    SignalingEvent::IncomingConnectionRequest {
                        request_id,
                        requester_device_uuid,
                        requester_public_device_id,
                        requester_device_name,
                        requested_capabilities,
                        expires_at,
                    } => {
                        let mut s = snap_ev.write().await;
                        s.incoming_requests.retain(|r| r.id != request_id);
                        s.incoming_requests.push(IncomingRequestDto {
                            id: request_id,
                            requester_device_uuid,
                            requester_public_device_id,
                            requester_device_name,
                            requested_capabilities,
                            expires_at,
                            status: "pending".to_string(),
                        });
                    }
                    SignalingEvent::SessionApproved {
                        session_id,
                        host_public_key_b64,
                        granted_capabilities,
                        ice_servers,
                        turn_expires_at_unix,
                        ..
                    } => {
                        if let Some(tx) = approval_tx_slot.lock().await.take() {
                            let _ = tx.send(Ok(PendingViewerApproval {
                                session_id,
                                host_public_key_b64,
                                granted_capabilities,
                                ice_servers,
                                turn_expires_at_unix,
                            }));
                        }
                    }
                    SignalingEvent::SessionDeclined { reason, .. } => {
                        if let Some(tx) = approval_tx_slot.lock().await.take() {
                            let _ = tx.send(Err(format!("Host rejected connection ({reason})")));
                        }
                    }
                    SignalingEvent::IncomingIceCandidate(cand) => {
                        let pc_opt = pc_slot.lock().await.clone();
                        let sdp_ready = remote_sdp_slot.load(Ordering::SeqCst);
                        match pc_opt {
                            Some(pc) if sdp_ready => {
                                let _ = pc
                                    .add_ice_candidate(
                                        &cand.candidate,
                                        cand.sdp_mid,
                                        cand.sdp_mline_index,
                                    )
                                    .await;
                            }
                            _ => {
                                // Buffer early trickle ICE until pc exists & remote SDP is applied.
                                let mut q = pending_ice_slot.lock().await;
                                if q.len() >= 128 {
                                    q.remove(0);
                                }
                                q.push(cand);
                            }
                        }
                    }
                    SignalingEvent::IncomingSdp(sdp_sig) => {
                        let pc_opt = pc_slot.lock().await.clone();
                        let Some(pc) = pc_opt else {
                            // CRITICAL RACE FIX: Viewer may send signal.sdp.offer before Host finishes
                            // WebRtcTransportSession::new(). Buffer it instead of dropping it!
                            let mut q = pending_offers_slot.lock().await;
                            if q.len() >= 8 {
                                q.remove(0);
                            }
                            q.push(sdp_sig);
                            continue;
                        };
                        process_incoming_sdp(
                            sdp_sig,
                            &pc,
                            &ws_reply,
                            &mgr_reply,
                            &snap_ev,
                            &remote_sdp_slot,
                            &pending_ice_slot,
                        )
                        .await;
                    }
                    SignalingEvent::SessionTerminated { reason, .. } => {
                        snap_ev.write().await.session_state = "idle".to_string();
                        snap_ev.write().await.role = "idle".to_string();
                        snap_ev.write().await.last_error =
                            Some(format!("Session terminated: {reason}"));
                    }
                    SignalingEvent::ServerDraining { .. } => {
                        snap_ev.write().await.signaling_state = "reconnecting".to_string();
                    }
                    SignalingEvent::Reconnected { .. } => {
                        snap_ev.write().await.signaling_state = "online".to_string();
                    }
                    SignalingEvent::Error { code, message } => {
                        snap_ev.write().await.last_error = Some(format!("{code}: {message}"));
                    }
                    _ => {}
                }
            }
            snap_ev.write().await.signaling_state = "disconnected".to_string();
        });

        let mut bg = self.bg_tasks.lock().await;
        bg.push(hb_handle);
        bg.push(ev_handle);
        Ok(record)
    }

    pub async fn refresh_devices(
        &self,
        api_base_url: Option<String>,
        access_token: Option<String>,
    ) -> CoreResult<Vec<RegisteredDeviceRecord>> {
        let client = match api_base_url {
            Some(url) => ControlPlaneClient::new(url)?,
            None => self
                .api_client
                .lock()
                .await
                .clone()
                .ok_or_else(|| CoreError::InvalidInput("Control plane not connected".into()))?,
        };
        let token = match access_token {
            Some(t) => t,
            None => self
                .access_token
                .lock()
                .await
                .clone()
                .ok_or_else(|| CoreError::PermissionDenied("Sign in first".into()))?,
        };
        let devices = client.list_owned_devices(&token).await?;
        self.snapshot.write().await.registered_devices = devices.clone();
        Ok(devices)
    }

    #[allow(clippy::too_many_arguments)]
    pub async fn respond_connection_request(
        &self,
        request_id: String,
        approve: bool,
        allow_view: bool,
        allow_control: bool,
        allow_clipboard: bool,
        allow_file_transfer: bool,
        allow_multi_monitor: bool,
        display_id: u32,
        ice_policy_raw: String,
    ) -> CoreResult<SessionRuntimeSnapshot> {
        let client = self
            .api_client
            .lock()
            .await
            .clone()
            .ok_or_else(|| CoreError::InvalidInput("Register & go online first".into()))?;
        let token = self
            .access_token
            .lock()
            .await
            .clone()
            .ok_or_else(|| CoreError::PermissionDenied("Sign in first".into()))?;
        let ws = self
            .signaling
            .lock()
            .await
            .clone()
            .ok_or_else(|| CoreError::InvalidInput("Signaling is offline".into()))?;
        let mgr = self
            .identity_mgr
            .lock()
            .await
            .clone()
            .ok_or_else(|| CoreError::InvalidInput("Device identity missing".into()))?;

        // Remove request from incoming queue
        self.snapshot
            .write()
            .await
            .incoming_requests
            .retain(|r| r.id != request_id);

        if !approve {
            let _ = client
                .respond_connection_request(&token, &request_id, false, None)
                .await?;
            return Ok(self.get_telemetry().await);
        }

        // Strict TCC enforcement: NEVER substitute synthetic frames if Screen Recording is denied!
        #[cfg(target_os = "macos")]
        if allow_view && remotex_native_macos::preflight_screen_recording() != Some(true) {
            return Err(CoreError::PermissionDenied(
                "macOS Screen Recording (TCC) permission is required before approving screen viewing. Click 'Request Screen Permission', enable RemoteX in System Settings → Privacy & Security → Screen & System Audio Recording, then press Cmd+Q and reopen RemoteX. If RemoteX was rebuilt, remove the old RemoteX entry with '−' first (or run: tccutil reset ScreenCapture io.remotex.desktop)."
                    .to_string(),
            ));
        }

        let granted = RequestedCapabilities {
            view: allow_view,
            control: allow_control,
            clipboard: allow_clipboard,
            file_transfer: allow_file_transfer,
            multi_monitor: allow_multi_monitor,
        };
        let res = client
            .respond_connection_request(&token, &request_id, true, Some(granted.clone()))
            .await?;
        let session = res
            .session
            .ok_or_else(|| CoreError::Internal("Server approved request without session".into()))?;
        let ice_policy = parse_ice_policy(&ice_policy_raw);
        let turn_bundle = TurnCredentialsBundle {
            ice_servers: res.ice_servers.unwrap_or_default(),
            expires_at_unix: res.turn_expires_at_unix.unwrap_or(0),
            ttl_seconds: 600,
        };

        self.remote_sdp_applied.store(false, Ordering::SeqCst);
        self.stop_session_flag.store(false, Ordering::SeqCst);
        let pc = Arc::new(
            WebRtcTransportSession::new(WebRtcSessionConfig {
                session_id: session.id.clone(),
                is_offerer: false,
                peer_public_key_b64: session.viewer_public_key_b64.clone(),
                turn_credentials: turn_bundle,
                ice_policy,
                permissions: granted.clone(),
                host_approved: true,
                target_fps: 30,
            })
            .await?,
        );
        *self.active_pc.lock().await = Some(Arc::clone(&pc));

        // Drain any early SDP offer(s) buffered while WebRtcTransportSession::new() ran.
        let early_offers: Vec<remotex_transport::SdpSignal> = {
            let mut q = self.pending_offers.lock().await;
            let mut mine = Vec::new();
            let mut rest = Vec::new();
            for sdp in q.drain(..) {
                if sdp.session_id == session.id {
                    mine.push(sdp);
                } else {
                    rest.push(sdp);
                }
            }
            *q = rest;
            mine
        };
        for offer in early_offers {
            process_incoming_sdp(
                offer,
                &pc,
                &ws,
                &mgr,
                &self.snapshot,
                &self.remote_sdp_applied,
                &self.pending_ice,
            )
            .await;
        }

        let mut gate = AuthorizedInputGate::new(active_input_controller());
        gate.authorize_session(true, allow_control);
        *self.input_gate.lock().await = Some(gate);

        self.host_selected_display_id
            .store(display_id, Ordering::Relaxed);
        self.host_quality_mode.store(0, Ordering::Relaxed);
        self.host_loss_events.store(0, Ordering::Relaxed);
        {
            let mut s = self.snapshot.write().await;
            s.role = "host".to_string();
            s.session_state = "negotiating".to_string();
            s.session_id = Some(session.id.clone());
            s.peer_device_id = Some(session.viewer_device_uuid.clone());
            s.granted_permissions = Some(granted);
            s.remote_input_enabled = allow_control;
            s.clipboard_sync_active = allow_clipboard;
            s.file_transfer_active = allow_file_transfer;
            s.active_display_id = display_id;
            s.emergency_stopped = false;
            s.ice_policy = ice_policy_raw;
            s.last_error = None;
            s.file_transfer_status = None;
        }

        // Forward local ICE candidates to viewer
        let pc_ice = Arc::clone(&pc);
        let ws_ice = ws.clone();
        let sid_ice = session.id.clone();
        let stop_ice = Arc::clone(&self.stop_session_flag);
        let ice_task = tokio::spawn(async move {
            while !stop_ice.load(Ordering::Relaxed) {
                let Some(cand) = pc_ice
                    .next_local_ice_candidate(Duration::from_millis(500))
                    .await
                else {
                    continue;
                };
                let _ = ws_ice
                    .send_ice_candidate(&remotex_transport::IceCandidateSignal {
                        session_id: sid_ice.clone(),
                        candidate: cand.candidate,
                        sdp_mid: cand.sdp_mid,
                        sdp_mline_index: cand.sdp_mline_index,
                    })
                    .await;
            }
        });

        // Wait for offer applied via signaling router, send ADR-007 attested answer once available
        let pc_ans = Arc::clone(&pc);
        let ws_ans = ws.clone();
        let mgr_ans = Arc::clone(&mgr);
        let sid_ans = session.id.clone();
        let snap_host = Arc::clone(&self.snapshot);
        let stop_host = Arc::clone(&self.stop_session_flag);
        let gate_slot = Arc::clone(&self.input_gate);
        let frames_counter = Arc::clone(&self.video_frames_counter);

        let pc_data = Arc::clone(&pc);
        let snap_data = Arc::clone(&self.snapshot);
        let stop_data = Arc::clone(&self.stop_session_flag);
        let gate_data = Arc::clone(&self.input_gate);
        let host_disp_data = Arc::clone(&self.host_selected_display_id);
        let host_qual_data = Arc::clone(&self.host_quality_mode);
        let host_loss_data = Arc::clone(&self.host_loss_events);
        let clip_cc_data = Arc::clone(&self.last_clipboard_change_count);
        let clip_hash_data = Arc::clone(&self.last_clipboard_sha256);
        let host_data_task = tokio::spawn(async move {
            let mut clip_reasm = BulkTransferReassembler::default();
            let mut file_reasm = BulkTransferReassembler::default();
            while !stop_data.load(Ordering::Relaxed) {
                if let Some(msg) = pc_data
                    .recv_channel_message(Duration::from_millis(100))
                    .await
                {
                    handle_incoming_channel_message(
                        msg,
                        &snap_data,
                        Some(&gate_data),
                        Some(&host_disp_data),
                        Some(&host_qual_data),
                        Some(&host_loss_data),
                        &mut clip_reasm,
                        &mut file_reasm,
                        &clip_cc_data,
                        &clip_hash_data,
                    )
                    .await;
                }
            }
        });

        let host_clip_task = spawn_clipboard_watcher_task(
            Arc::clone(&pc),
            Arc::clone(&self.snapshot),
            Arc::clone(&self.stop_session_flag),
            Arc::clone(&self.last_clipboard_change_count),
            Arc::clone(&self.last_clipboard_sha256),
            Arc::clone(&self.transfer_id_counter),
        );

        let host_disp_media = Arc::clone(&self.host_selected_display_id);
        let host_qual_media = Arc::clone(&self.host_quality_mode);
        let host_loss_media = Arc::clone(&self.host_loss_events);
        let host_media_task = tokio::spawn(async move {
            // Note: Signaling router calls apply_remote_offer_and_create_answer when offer arrives;
            // here we wait until connected, then start live ScreenCaptureKit + HW VideoToolbox!
            if let Err(err) = pc_ans.wait_connected(Duration::from_secs(30)).await {
                snap_host.write().await.last_error = Some(err.to_string());
                snap_host.write().await.session_state = "error".to_string();
                return;
            }
            snap_host.write().await.session_state = "active".to_string();
            let _ = (ws_ans, mgr_ans, sid_ans, gate_slot);

            #[cfg(any(target_os = "macos", target_os = "windows"))]
            if allow_view {
                let target_bitrate = Arc::new(AtomicU32::new(2_200_000));
                let target_fps = Arc::new(AtomicU32::new(30));
                let target_max_width = Arc::new(AtomicU32::new(1920));
                let kf_flag = Arc::new(AtomicBool::new(true));
                let bp_flag = Arc::new(AtomicBool::new(false));
                let dropped_counter = Arc::new(AtomicU64::new(0));
                let thread_err: Arc<std::sync::Mutex<Option<String>>> =
                    Arc::new(std::sync::Mutex::new(None));
                let (pkt_tx, mut pkt_rx) =
                    tokio::sync::mpsc::channel::<(EncodedPacket, u32, u32)>(2);

                let stop_thread = Arc::clone(&stop_host);
                let host_disp_thread = Arc::clone(&host_disp_media);
                let br_thread = Arc::clone(&target_bitrate);
                let fps_thread = Arc::clone(&target_fps);
                let max_w_thread = Arc::clone(&target_max_width);
                let kf_thread = Arc::clone(&kf_flag);
                let bp_thread = Arc::clone(&bp_flag);
                let dropped_thread = Arc::clone(&dropped_counter);
                let err_thread = Arc::clone(&thread_err);

                let capture_fps = if cfg!(target_os = "windows") { 30 } else { 60 };
                let spawn_res = std::thread::Builder::new()
                    .name("remotex-host-media".into())
                    .spawn(move || {
                        let mut current_display_id = host_disp_thread.load(Ordering::Relaxed);
                        #[cfg(target_os = "macos")]
                        let mut capturer = remotex_native_macos::MacOsScreenCapturer::new(2);
                        #[cfg(target_os = "windows")]
                        let mut capturer = remotex_native_windows::WindowsScreenCapturer::new(2);
                        if let Err(err) = capturer.start(CaptureConfig {
                            display_id: current_display_id,
                            target_fps: capture_fps,
                            include_cursor: true,
                        }) {
                            if let Ok(mut g) = err_thread.lock() {
                                *g = Some(err.to_string());
                            }
                            return;
                        }
                        let enc_cfg = EncoderConfig {
                            width: 1920,
                            height: 1080,
                            target_fps: 30,
                            bitrate_bps: 2_200_000,
                            keyframe_interval_frames: 180,
                        };
                        #[cfg(target_os = "macos")]
                        let mut encoder =
                            match remotex_native_macos::MacOsVideoToolboxEncoder::new(&enc_cfg) {
                                Ok(e) => e,
                                Err(err) => {
                                    if let Ok(mut g) = err_thread.lock() {
                                        *g = Some(err.to_string());
                                    }
                                    let _ = capturer.stop();
                                    return;
                                }
                            };
                        #[cfg(target_os = "windows")]
                        let mut encoder =
                            match remotex_native_windows::WindowsMfEncoder::new(&enc_cfg) {
                                Ok(e) => e,
                                Err(err) => {
                                    if let Ok(mut g) = err_thread.lock() {
                                        *g = Some(err.to_string());
                                    }
                                    let _ = capturer.stop();
                                    return;
                                }
                            };

                        let mut pacer = CongestionFramePacer::new(30, 128 * 1024);
                        let mut applied_bitrate: u32 = 2_200_000;
                        let mut applied_fps: u32 = 30;
                        let mut applied_max_width: u32 = 1920;
                        let mut channel_drops: u64 = 0;
                        let mut consecutive_encode_errors: u32 = 0;
                        let mut last_frame: Option<remotex_capture::CapturedFrame> = None;
                        let mut kf_pending = false;
                        let mut last_idle_idr = Instant::now() - Duration::from_secs(1);

                        while !stop_thread.load(Ordering::Relaxed) {
                            let desired_display = host_disp_thread.load(Ordering::Relaxed);
                            if desired_display != current_display_id {
                                let _ = capturer.stop();
                                current_display_id = desired_display;
                                if let Err(err) = capturer.start(CaptureConfig {
                                    display_id: current_display_id,
                                    target_fps: capture_fps,
                                    include_cursor: true,
                                }) {
                                    if let Ok(mut g) = err_thread.lock() {
                                        *g = Some(format!(
                                            "Display switch failed ({current_display_id}): {err}"
                                        ));
                                    }
                                    break;
                                }
                                let _ = encoder.request_keyframe();
                            }

                            let next_bps = br_thread.load(Ordering::Relaxed);
                            if next_bps != applied_bitrate {
                                let _ = encoder.set_bitrate_bps(next_bps);
                                applied_bitrate = next_bps;
                            }
                            let next_fps = fps_thread.load(Ordering::Relaxed);
                            if next_fps != applied_fps {
                                pacer.set_target_fps(next_fps);
                                applied_fps = next_fps;
                            }
                            let next_max_w = max_w_thread.load(Ordering::Relaxed);
                            if next_max_w != applied_max_width {
                                encoder.set_max_encode_width(next_max_w);
                                applied_max_width = next_max_w;
                            }
                            if kf_thread.swap(false, Ordering::Relaxed) {
                                kf_pending = true;
                                let _ = encoder.request_keyframe();
                            }

                            match capturer.next_frame(Duration::from_millis(25)) {
                                Ok(Some(frame)) => {
                                    last_frame = Some(frame.clone());
                                    let queued_bytes = if bp_thread.load(Ordering::Relaxed) {
                                        256 * 1024
                                    } else {
                                        0
                                    };
                                    if !pacer.should_encode(frame.timestamp_us, queued_bytes) {
                                        dropped_thread.store(
                                            pacer.total_dropped()
                                                + capturer.status().frames_dropped_backpressure
                                                + channel_drops,
                                            Ordering::Relaxed,
                                        );
                                        continue;
                                    }
                                    if pacer.take_keyframe_needed() {
                                        kf_pending = true;
                                        let _ = encoder.request_keyframe();
                                    }
                                    let fw = frame.width;
                                    let fh = frame.height;
                                    match encoder.encode(&frame) {
                                        Ok(Some(pkt)) => {
                                            consecutive_encode_errors = 0;
                                            if pkt.is_keyframe {
                                                kf_pending = false;
                                            }
                                            match pkt_tx.try_send((pkt, fw, fh)) {
                                                Ok(()) => {}
                                                Err(
                                                    tokio::sync::mpsc::error::TrySendError::Full(_),
                                                ) => {
                                                    channel_drops = channel_drops.saturating_add(1);
                                                    bp_thread.store(true, Ordering::Relaxed);
                                                    kf_thread.store(true, Ordering::Relaxed);
                                                }
                                                Err(
                                                    tokio::sync::mpsc::error::TrySendError::Closed(
                                                        _,
                                                    ),
                                                ) => break,
                                            }
                                            dropped_thread.store(
                                                pacer.total_dropped()
                                                    + capturer.status().frames_dropped_backpressure
                                                    + channel_drops,
                                                Ordering::Relaxed,
                                            );
                                        }
                                        Ok(None) => {
                                            consecutive_encode_errors = 0;
                                        }
                                        Err(err) => {
                                            consecutive_encode_errors =
                                                consecutive_encode_errors.saturating_add(1);
                                            if consecutive_encode_errors >= 5 {
                                                if let Ok(mut g) = err_thread.lock() {
                                                    *g = Some(err.to_string());
                                                }
                                                break;
                                            }
                                        }
                                    }
                                }
                                Ok(None) => {
                                    if kf_pending
                                        && !bp_thread.load(Ordering::Relaxed)
                                        && last_idle_idr.elapsed() >= Duration::from_millis(500)
                                    {
                                        if let Some(mut cached) = last_frame.clone() {
                                            cached.timestamp_us = std::time::SystemTime::now()
                                                .duration_since(std::time::UNIX_EPOCH)
                                                .unwrap_or_default()
                                                .as_micros()
                                                as u64;
                                            let _ = encoder.request_keyframe();
                                            last_idle_idr = Instant::now();
                                            let cw = cached.width;
                                            let ch = cached.height;
                                            if let Ok(Some(pkt)) = encoder.encode(&cached) {
                                                if pkt.is_keyframe {
                                                    kf_pending = false;
                                                }
                                                match pkt_tx.try_send((pkt, cw, ch)) {
                                                    Ok(()) => {}
                                                    Err(
                                                        tokio::sync::mpsc::error::TrySendError::Full(
                                                            _,
                                                        ),
                                                    ) => {
                                                        channel_drops =
                                                            channel_drops.saturating_add(1);
                                                        bp_thread.store(true, Ordering::Relaxed);
                                                        kf_thread.store(true, Ordering::Relaxed);
                                                    }
                                                    Err(
                                                        tokio::sync::mpsc::error::TrySendError::Closed(
                                                            _,
                                                        ),
                                                    ) => break,
                                                }
                                            }
                                        }
                                    }
                                    continue;
                                }
                                Err(err) => {
                                    if let Ok(mut g) = err_thread.lock() {
                                        *g = Some(err.to_string());
                                    }
                                    break;
                                }
                            }
                        }
                        let _ = capturer.stop();
                    });

                if let Err(err) = spawn_res {
                    snap_host.write().await.last_error =
                        Some(format!("Failed to start host media thread: {err}"));
                    return;
                }

                let mut last_snap_write = Instant::now();
                let mut last_adapt = Instant::now();
                let mut current_bitrate: u32 = 2_200_000;
                let mut current_fps: u32 = 30;
                let mut current_max_width: u32 = 1920;
                let mut last_quality_mode: u8 = host_qual_media.load(Ordering::Relaxed);
                let mut slow_send_streak: u32 = 0;
                let mut congestion_scale: f64 = 1.0;

                while !stop_host.load(Ordering::Relaxed) {
                    if pc_ans.take_keyframe_requested() {
                        kf_flag.store(true, Ordering::Relaxed);
                    }

                    let loss_delta = host_loss_media.swap(0, Ordering::Relaxed);
                    let cur_q = host_qual_media.load(Ordering::Relaxed);
                    let periodic_tick = last_adapt.elapsed() >= Duration::from_secs(1);
                    if loss_delta > 0 || cur_q != last_quality_mode || periodic_tick {
                        if cur_q != last_quality_mode {
                            last_quality_mode = cur_q;
                            congestion_scale = 1.0;
                            kf_flag.store(true, Ordering::Relaxed);
                        }
                        if loss_delta > 0 {
                            congestion_scale = (congestion_scale * 0.72).max(0.35);
                        } else if slow_send_streak >= 2 {
                            congestion_scale = (congestion_scale * 0.80).max(0.35);
                        } else if periodic_tick {
                            congestion_scale = (congestion_scale + 0.08).min(1.0);
                        }
                        last_adapt = Instant::now();
                        let st = pc_ans.stats().await;
                        let relayed = pc_ans.is_relayed().await;
                        let rtt = st.rtt_ms.unwrap_or(50.0);
                        let (next_fps, base_bps, next_max_w) = match cur_q {
                            1 => {
                                // Sharp HD (Text) — prioritize 1080p clarity & bits per frame
                                if slow_send_streak >= 2 || rtt > 180.0 {
                                    (15u32, 1_800_000u32, 1920u32)
                                } else if relayed || rtt > 90.0 {
                                    (24u32, 3_200_000u32, 1920u32)
                                } else if rtt > 35.0 {
                                    (30u32, 5_000_000u32, 1920u32)
                                } else {
                                    (30u32, 6_500_000u32, 1920u32)
                                }
                            }
                            2 => {
                                // Speed (720p) — lowest latency / bandwidth
                                if slow_send_streak >= 2 || rtt > 180.0 {
                                    (15u32, 700_000u32, 1280u32)
                                } else if relayed || rtt > 90.0 {
                                    (24u32, 1_100_000u32, 1280u32)
                                } else if rtt > 35.0 {
                                    (30u32, 1_800_000u32, 1280u32)
                                } else {
                                    (60u32, 2_500_000u32, 1280u32)
                                }
                            }
                            _ => {
                                // Balanced (Auto 1080p) — sharp desktop text + responsive speed
                                if slow_send_streak >= 2 || rtt > 180.0 {
                                    (15u32, 1_200_000u32, 1280u32)
                                } else if relayed || rtt > 90.0 {
                                    let max_w = if congestion_scale < 0.55 {
                                        1280u32
                                    } else {
                                        1920u32
                                    };
                                    (24u32, 2_000_000u32, max_w)
                                } else if rtt > 35.0 {
                                    (30u32, 3_500_000u32, 1920u32)
                                } else {
                                    (60u32, 5_500_000u32, 1920u32)
                                }
                            }
                        };
                        let next_bps = (((base_bps as f64) * congestion_scale) as u32).max(500_000);
                        if next_bps != current_bitrate {
                            target_bitrate.store(next_bps, Ordering::Relaxed);
                            current_bitrate = next_bps;
                        }
                        if next_fps != current_fps {
                            target_fps.store(next_fps, Ordering::Relaxed);
                            current_fps = next_fps;
                        }
                        if next_max_w != current_max_width {
                            target_max_width.store(next_max_w, Ordering::Relaxed);
                            current_max_width = next_max_w;
                        }
                    }

                    match tokio::time::timeout(Duration::from_millis(50), pkt_rx.recv()).await {
                        Ok(Some((pkt, fw, fh))) => {
                            let enc_ms = pkt.encode_latency_us as f64 / 1000.0;
                            let hw = pkt.hardware_accelerated;
                            let send_t0 = Instant::now();
                            let send_ok = pc_ans.send_video_packet(&pkt).await.is_ok();
                            let send_ms = send_t0.elapsed().as_millis();
                            if send_ms >= 25 {
                                slow_send_streak = slow_send_streak.saturating_add(1);
                                // Only signal backpressure on sustained slowness, not one
                                // jittery TURN/relay write.
                                if slow_send_streak >= 2 {
                                    bp_flag.store(true, Ordering::Relaxed);
                                }
                            } else {
                                slow_send_streak = slow_send_streak.saturating_sub(1);
                                bp_flag.store(false, Ordering::Relaxed);
                            }
                            if send_ok {
                                frames_counter.fetch_add(1, Ordering::Relaxed);
                                if last_snap_write.elapsed() >= Duration::from_millis(200) {
                                    last_snap_write = Instant::now();
                                    let mut s = snap_host.write().await;
                                    s.video_width = fw;
                                    s.video_height = fh;
                                    s.encode_latency_ms = enc_ms;
                                    s.encoder_hw_active = hw;
                                    s.frames_dropped = dropped_counter.load(Ordering::Relaxed);
                                }
                            }
                        }
                        Ok(None) => {
                            let err_msg = thread_err.lock().ok().and_then(|mut g| g.take());
                            if let Some(msg) = err_msg {
                                snap_host.write().await.last_error = Some(msg);
                            }
                            break;
                        }
                        Err(_) => {
                            // Channel drained for 50ms: transport is no longer backed up.
                            // Without this, one slow send left `bp_flag` stuck at true,
                            // the capture thread then dropped every frame, no packet ever
                            // reached this loop to clear it, and the viewer froze on the
                            // last frame while remote input kept working.
                            slow_send_streak = 0;
                            if bp_flag.swap(false, Ordering::Relaxed) {
                                kf_flag.store(true, Ordering::Relaxed);
                            }
                            continue;
                        }
                    }
                }
            }
            #[cfg(not(any(target_os = "macos", target_os = "windows")))]
            let _ = (
                display_id,
                host_disp_media,
                host_qual_media,
                host_loss_media,
                frames_counter,
                stop_host,
            );
        });

        let mut tasks = self.session_tasks.lock().await;
        tasks.push(ice_task);
        tasks.push(host_data_task);
        tasks.push(host_clip_task);
        tasks.push(host_media_task);
        Ok(self.get_telemetry().await)
    }

    #[allow(clippy::too_many_arguments)]
    pub async fn start_viewer_session(
        &self,
        target_device_id: String,
        request_control: bool,
        request_clipboard: bool,
        request_file_transfer: bool,
        ice_policy_raw: String,
    ) -> CoreResult<SessionRuntimeSnapshot> {
        let client = self
            .api_client
            .lock()
            .await
            .clone()
            .ok_or_else(|| CoreError::InvalidInput("Register & go online first".into()))?;
        let token = self
            .access_token
            .lock()
            .await
            .clone()
            .ok_or_else(|| CoreError::PermissionDenied("Sign in first".into()))?;
        let ws = self
            .signaling
            .lock()
            .await
            .clone()
            .ok_or_else(|| CoreError::InvalidInput("Signaling is offline".into()))?;
        let mgr = self
            .identity_mgr
            .lock()
            .await
            .clone()
            .ok_or_else(|| CoreError::InvalidInput("Device identity missing".into()))?;
        let my_summary = mgr.load_or_create()?;

        let (tx, rx) = tokio::sync::oneshot::channel();
        *self.pending_approval_tx.lock().await = Some(tx);

        self.snapshot.write().await.session_state = "awaiting_approval".to_string();
        self.snapshot.write().await.role = "viewer".to_string();
        self.snapshot.write().await.peer_device_id = Some(target_device_id.clone());

        let _req = client
            .create_connection_request(
                &token,
                &my_summary.device_uuid,
                &target_device_id.replace(' ', ""),
                RequestedCapabilities {
                    view: true,
                    control: request_control,
                    clipboard: request_clipboard,
                    file_transfer: request_file_transfer,
                    multi_monitor: true,
                },
            )
            .await?;

        let approval = tokio::time::timeout(Duration::from_secs(60), rx)
            .await
            .map_err(|_| {
                CoreError::PermissionDenied(
                    "Connection request expired waiting for host approval".into(),
                )
            })?
            .map_err(|_| CoreError::Internal("Approval wait channel cancelled".into()))?
            .map_err(CoreError::PermissionDenied)?;

        let turn_bundle = TurnCredentialsBundle {
            ice_servers: approval.ice_servers,
            expires_at_unix: approval.turn_expires_at_unix,
            ttl_seconds: 600,
        };
        let ice_policy = parse_ice_policy(&ice_policy_raw);
        self.remote_sdp_applied.store(false, Ordering::SeqCst);
        self.pending_offers.lock().await.clear();
        self.pending_ice.lock().await.clear();
        self.stop_session_flag.store(false, Ordering::SeqCst);

        let pc = Arc::new(
            WebRtcTransportSession::new(WebRtcSessionConfig {
                session_id: approval.session_id.clone(),
                is_offerer: true,
                peer_public_key_b64: approval.host_public_key_b64,
                turn_credentials: turn_bundle,
                ice_policy,
                permissions: approval.granted_capabilities.clone(),
                host_approved: true,
                target_fps: 30,
            })
            .await?,
        );
        *self.active_pc.lock().await = Some(Arc::clone(&pc));

        let offer_sdp = pc.create_offer_sdp().await?;
        ws.send_attested_sdp(
            &approval.session_id,
            SignalingSessionRole::Viewer,
            true,
            &offer_sdp,
            &mgr,
        )
        .await?;

        {
            let mut s = self.snapshot.write().await;
            s.session_id = Some(approval.session_id.clone());
            s.granted_permissions = Some(approval.granted_capabilities.clone());
            s.remote_input_enabled = approval.granted_capabilities.control;
            s.clipboard_sync_active = approval.granted_capabilities.clipboard;
            s.file_transfer_active = approval.granted_capabilities.file_transfer;
            s.ice_policy = ice_policy_raw;
            s.session_state = "negotiating".to_string();
            s.last_error = None;
            s.file_transfer_status = None;
        }

        // Forward local ICE candidates
        let pc_ice = Arc::clone(&pc);
        let ws_ice = ws;
        let sid_ice = approval.session_id.clone();
        let stop_ice = Arc::clone(&self.stop_session_flag);
        let ice_task = tokio::spawn(async move {
            while !stop_ice.load(Ordering::Relaxed) {
                let Some(cand) = pc_ice
                    .next_local_ice_candidate(Duration::from_millis(500))
                    .await
                else {
                    continue;
                };
                let _ = ws_ice
                    .send_ice_candidate(&remotex_transport::IceCandidateSignal {
                        session_id: sid_ice.clone(),
                        candidate: cand.candidate,
                        sdp_mid: cand.sdp_mid,
                        sdp_mline_index: cand.sdp_mline_index,
                    })
                    .await;
            }
        });

        // Viewer video decode + telemetry PING task (single-slot overwrite, 8 GB RAM safe)
        let pc_vid = Arc::clone(&pc);
        let snap_vid = Arc::clone(&self.snapshot);
        let stop_vid = Arc::clone(&self.stop_session_flag);
        let chan_slot = Arc::clone(&self.viewer_video_channel);
        let sps_slot = Arc::clone(&self.last_sps);
        let pps_slot = Arc::clone(&self.last_pps);
        let frames_counter = Arc::clone(&self.video_frames_counter);

        let vid_task = tokio::spawn(async move {
            if let Err(err) = pc_vid.wait_connected(Duration::from_secs(30)).await {
                snap_vid.write().await.last_error = Some(err.to_string());
                snap_vid.write().await.session_state = "error".to_string();
                return;
            }
            snap_vid.write().await.session_state = "active".to_string();
            let _ = pc_vid.send_keyframe_request().await;
            let _ = pc_vid
                .send_channel_message(
                    ChannelKind::Telemetry,
                    Bytes::from(format!("VIEWER_OS:{}", current_os_label())),
                )
                .await;

            #[cfg(target_os = "macos")]
            let mut vt_dec = remotex_native_macos::MacOsVideoToolboxDecoder::new().ok();

            let mut last_ping = Instant::now();
            let mut last_os_announce = Instant::now();
            let mut last_pli_sent = Instant::now() - Duration::from_secs(2);
            #[cfg(target_os = "macos")]
            let mut last_vid_snap = Instant::now();
            #[cfg(target_os = "macos")]
            let mut last_nv12_ipc_send = Instant::now() - Duration::from_millis(50);
            let mut waiting_for_idr = true;
            let mut waiting_idr_since: Option<Instant> = Some(Instant::now());
            let vid_epoch = Instant::now();
            while !stop_vid.load(Ordering::Relaxed) {
                if last_ping.elapsed() >= Duration::from_secs(1) {
                    last_ping = Instant::now();
                    let _ = pc_vid.send_telemetry_ping().await;
                }
                if last_os_announce.elapsed() >= Duration::from_secs(5) {
                    last_os_announce = Instant::now();
                    let _ = pc_vid
                        .send_channel_message(
                            ChannelKind::Telemetry,
                            Bytes::from(format!("VIEWER_OS:{}", current_os_label())),
                        )
                        .await;
                }
                let loss_delta = pc_vid.take_video_loss_delta();
                if loss_delta > 0 {
                    waiting_for_idr = true;
                    waiting_idr_since.get_or_insert_with(Instant::now);
                    if last_pli_sent.elapsed() >= Duration::from_millis(600) {
                        let _ = pc_vid.send_keyframe_request().await;
                        let _ = pc_vid
                            .send_channel_message(
                                ChannelKind::Telemetry,
                                Bytes::from(format!("LOSS:{loss_delta}")),
                            )
                            .await;
                        last_pli_sent = Instant::now();
                    }
                }
                let Some((first_au, _)) = pc_vid
                    .recv_video_access_unit(Duration::from_millis(200))
                    .await
                else {
                    continue;
                };

                // Drain any additional buffered AUs; jump straight to the newest IDR if present.
                let mut batch = vec![first_au];
                let mut newest_idr_idx = if contains_idr_nalu(&batch[0]) {
                    Some(0usize)
                } else {
                    None
                };
                while let Some((newer_au, _)) = pc_vid.try_recv_video_access_unit() {
                    if contains_idr_nalu(&newer_au) {
                        newest_idr_idx = Some(batch.len());
                    }
                    batch.push(newer_au);
                }
                if newest_idr_idx.is_some() {
                    waiting_for_idr = false;
                    waiting_idr_since = None;
                } else if waiting_for_idr {
                    if last_pli_sent.elapsed() >= Duration::from_millis(800) {
                        let _ = pc_vid.send_keyframe_request().await;
                        if waiting_idr_since.is_some_and(|t| t.elapsed() >= Duration::from_secs(2))
                        {
                            let _ = pc_vid
                                .send_channel_message(
                                    ChannelKind::Telemetry,
                                    Bytes::from_static(b"LOSS:4"),
                                )
                                .await;
                        }
                        last_pli_sent = Instant::now();
                    }
                    continue;
                }
                let start_idx = newest_idr_idx.unwrap_or(0);

                for au in batch.into_iter().skip(start_idx) {
                    let (obs_sps, obs_pps) = extract_sps_pps_from_annexb(&au);
                    if let Some(s) = obs_sps {
                        *sps_slot.lock().await = Some(s);
                    }
                    if let Some(p) = obs_pps {
                        *pps_slot.lock().await = Some(p);
                    }
                    let is_idr = contains_idr_nalu(&au);

                    let chan_opt = chan_slot.lock().await.clone();
                    let Some((mode, chan)) = chan_opt else {
                        continue;
                    };

                    if mode == "webcodecs" {
                        let avcc_vcl = annexb_to_avcc_vcl(&au);
                        if avcc_vcl.is_empty() {
                            continue;
                        }
                        let extradata = if is_idr {
                            let s = sps_slot.lock().await.clone();
                            let p = pps_slot.lock().await.clone();
                            match (s, p) {
                                (Some(sps), Some(pps)) => {
                                    build_avcc_extradata(&sps, &pps).unwrap_or_default()
                                }
                                _ => Vec::new(),
                            }
                        } else {
                            Vec::new()
                        };
                        let mut buf = Vec::with_capacity(18 + extradata.len() + avcc_vcl.len());
                        buf.extend_from_slice(b"RXV1");
                        buf.push(1); // kind=1 => AVCC WebCodecs
                        buf.push(u8::from(is_idr));
                        buf.extend_from_slice(&0u16.to_be_bytes());
                        buf.extend_from_slice(&0u16.to_be_bytes());
                        let ts_us = vid_epoch.elapsed().as_micros() as u64;
                        buf.extend_from_slice(&ts_us.to_be_bytes());
                        buf.extend_from_slice(&(extradata.len() as u16).to_be_bytes());
                        buf.extend_from_slice(&extradata);
                        buf.extend_from_slice(&avcc_vcl);
                        let _ = chan.send(IpcBinaryResponse::new(buf));
                        frames_counter.fetch_add(1, Ordering::Relaxed);
                    } else {
                        #[cfg(target_os = "macos")]
                        if let Some(dec) = vt_dec.as_mut() {
                            let pkt = EncodedPacket {
                                data: au,
                                format: H264PacketFormat::AnnexB,
                                is_keyframe: is_idr,
                                timestamp_us: 0,
                                sequence: 0,
                                sps: None,
                                pps: None,
                                encode_latency_us: 0,
                                hardware_accelerated: false,
                            };
                            if let Ok(Some(frame)) = dec.decode(&pkt) {
                                // Always decode to preserve reference state, but cap uncompressed NV12 IPC at ~30 FPS.
                                if last_nv12_ipc_send.elapsed() < Duration::from_millis(33) {
                                    continue;
                                }
                                last_nv12_ipc_send = Instant::now();
                                let dec_ms = frame.decode_latency_us as f64 / 1000.0;
                                let mut buf = Vec::with_capacity(14 + frame.data.len());
                                buf.extend_from_slice(b"RXV1");
                                buf.push(2); // kind=2 => decoded NV12 for WebGL2
                                buf.push(u8::from(frame.hardware_accelerated));
                                buf.extend_from_slice(&(frame.width as u16).to_be_bytes());
                                buf.extend_from_slice(&(frame.height as u16).to_be_bytes());
                                buf.extend_from_slice(
                                    &(frame.decode_latency_us as u32).to_be_bytes(),
                                );
                                buf.extend_from_slice(&frame.data);
                                let _ = chan.send(IpcBinaryResponse::new(buf));
                                frames_counter.fetch_add(1, Ordering::Relaxed);
                                if last_vid_snap.elapsed() >= Duration::from_millis(200) {
                                    last_vid_snap = Instant::now();
                                    let mut s = snap_vid.write().await;
                                    s.video_width = frame.width;
                                    s.video_height = frame.height;
                                    s.decode_latency_ms = dec_ms;
                                    s.decoder_hw_active = frame.hardware_accelerated;
                                }
                            }
                        }
                        #[cfg(not(target_os = "macos"))]
                        let _ = (chan, is_idr);
                    }
                }
            }
        });

        let pc_vdata = Arc::clone(&pc);
        let snap_vdata = Arc::clone(&self.snapshot);
        let stop_vdata = Arc::clone(&self.stop_session_flag);
        let clip_cc_vdata = Arc::clone(&self.last_clipboard_change_count);
        let clip_hash_vdata = Arc::clone(&self.last_clipboard_sha256);
        let viewer_data_task = tokio::spawn(async move {
            let mut clip_reasm = BulkTransferReassembler::default();
            let mut file_reasm = BulkTransferReassembler::default();
            while !stop_vdata.load(Ordering::Relaxed) {
                if let Some(msg) = pc_vdata
                    .recv_channel_message(Duration::from_millis(100))
                    .await
                {
                    handle_incoming_channel_message(
                        msg,
                        &snap_vdata,
                        None,
                        None,
                        None,
                        None,
                        &mut clip_reasm,
                        &mut file_reasm,
                        &clip_cc_vdata,
                        &clip_hash_vdata,
                    )
                    .await;
                }
            }
        });

        let viewer_clip_task = spawn_clipboard_watcher_task(
            Arc::clone(&pc),
            Arc::clone(&self.snapshot),
            Arc::clone(&self.stop_session_flag),
            Arc::clone(&self.last_clipboard_change_count),
            Arc::clone(&self.last_clipboard_sha256),
            Arc::clone(&self.transfer_id_counter),
        );

        let mut tasks = self.session_tasks.lock().await;
        tasks.push(ice_task);
        tasks.push(viewer_data_task);
        tasks.push(viewer_clip_task);
        tasks.push(vid_task);
        Ok(self.get_telemetry().await)
    }

    pub async fn send_file_bytes(&self, file_name: String, bytes_base64: String) -> CoreResult<()> {
        let allowed = self
            .snapshot
            .read()
            .await
            .granted_permissions
            .as_ref()
            .is_some_and(|p| p.file_transfer);
        if !allowed {
            return Err(CoreError::PermissionDenied(
                "File transfer permission was not granted for this session".into(),
            ));
        }
        let pc = self
            .active_pc
            .lock()
            .await
            .clone()
            .ok_or_else(|| CoreError::InvalidInput("No active session".into()))?;
        let data = B64_STD
            .decode(bytes_base64.trim())
            .map_err(|e| CoreError::InvalidInput(format!("Invalid file base64 payload: {e}")))?;
        if data.len() > MAX_FILE_TRANSFER_BYTES {
            return Err(CoreError::InvalidInput(format!(
                "File exceeds {MAX_FILE_TRANSFER_BYTES} byte limit"
            )));
        }
        let envelope = encode_file_envelope(&file_name, &data)?;
        let tid = self.transfer_id_counter.fetch_add(1, Ordering::Relaxed);
        self.snapshot.write().await.file_transfer_status = Some(format!(
            "Sending '{}' ({} bytes)...",
            crate::session_features::sanitize_transfer_filename(&file_name),
            data.len()
        ));
        pc.send_bulk_file(tid, &envelope).await?;
        let mut s = self.snapshot.write().await;
        s.file_transfers_sent += 1;
        s.file_transfer_status = Some(format!(
            "Sent '{}' ({} bytes)",
            crate::session_features::sanitize_transfer_filename(&file_name),
            data.len()
        ));
        Ok(())
    }

    pub async fn set_host_clipboard_enabled(&self, enabled: bool) -> CoreResult<()> {
        if let Some(pc) = self.active_pc.lock().await.clone() {
            pc.set_clipboard_permission(enabled).await;
        }
        let mut s = self.snapshot.write().await;
        s.clipboard_sync_active = enabled;
        if let Some(perms) = s.granted_permissions.as_mut() {
            perms.clipboard = enabled;
        }
        Ok(())
    }

    pub async fn set_host_file_transfer_enabled(&self, enabled: bool) -> CoreResult<()> {
        if let Some(pc) = self.active_pc.lock().await.clone() {
            pc.set_file_transfer_permission(enabled).await;
        }
        let mut s = self.snapshot.write().await;
        s.file_transfer_active = enabled;
        if let Some(perms) = s.granted_permissions.as_mut() {
            perms.file_transfer = enabled;
        }
        Ok(())
    }

    pub async fn switch_display(&self, display_id: u32) -> CoreResult<()> {
        let (role, multi_ok) = {
            let s = self.snapshot.read().await;
            (
                s.role.clone(),
                s.granted_permissions
                    .as_ref()
                    .is_some_and(|p| p.multi_monitor),
            )
        };
        if role == "host" {
            self.host_selected_display_id
                .store(display_id, Ordering::Relaxed);
            self.snapshot.write().await.active_display_id = display_id;
            return Ok(());
        }
        if !multi_ok {
            return Err(CoreError::PermissionDenied(
                "Multi-monitor switching permission was not granted".into(),
            ));
        }
        let pc = self
            .active_pc
            .lock()
            .await
            .clone()
            .ok_or_else(|| CoreError::InvalidInput("No active session".into()))?;
        pc.send_channel_message(
            ChannelKind::Telemetry,
            Bytes::from(format!("DISPLAY:{display_id}")),
        )
        .await?;
        self.snapshot.write().await.active_display_id = display_id;
        Ok(())
    }

    pub async fn set_session_quality(&self, quality: String) -> CoreResult<()> {
        let (mode, slug) = parse_quality_mode(&quality).ok_or_else(|| {
            CoreError::InvalidInput(format!(
                "Invalid quality mode '{quality}'. Expected balanced, hd, or speed"
            ))
        })?;
        let role = self.snapshot.read().await.role.clone();
        if role == "host" {
            self.host_quality_mode.store(mode, Ordering::Relaxed);
            return Ok(());
        }
        let pc = self
            .active_pc
            .lock()
            .await
            .clone()
            .ok_or_else(|| CoreError::InvalidInput("No active session".into()))?;
        pc.send_channel_message(
            ChannelKind::Telemetry,
            Bytes::from(format!("QUALITY:{slug}")),
        )
        .await?;
        let _ = pc.send_keyframe_request().await;
        Ok(())
    }

    pub async fn subscribe_viewer_video(&self, mode: String, channel: Channel<IpcBinaryResponse>) {
        self.snapshot.write().await.video_subscriber_mode = Some(mode.clone());
        *self.viewer_video_channel.lock().await = Some((mode, channel));
    }

    pub async fn send_viewer_input(
        &self,
        event: RemoteInputEvent,
        reliable: bool,
    ) -> CoreResult<()> {
        let pc = self
            .active_pc
            .lock()
            .await
            .clone()
            .ok_or_else(|| CoreError::InvalidInput("No active session".into()))?;
        let payload = serde_json::to_vec(&event)
            .map_err(|e| CoreError::InvalidInput(format!("Serialize input failed: {e}")))?;
        let ch = if reliable {
            ChannelKind::InputReliable
        } else {
            ChannelKind::InputUnreliable
        };
        pc.send_channel_message(ch, Bytes::from(payload)).await
    }

    pub async fn set_host_remote_input_enabled(&self, enabled: bool) -> CoreResult<()> {
        if let Some(pc) = self.active_pc.lock().await.clone() {
            pc.set_control_permission(enabled).await;
        }
        if let Some(gate) = self.input_gate.lock().await.as_mut() {
            if enabled {
                gate.authorize_session(true, true);
            } else {
                gate.authorize_session(true, false);
                let _ = gate.release_held_inputs();
            }
        }
        let mut s = self.snapshot.write().await;
        s.remote_input_enabled = enabled;
        if let Some(perms) = s.granted_permissions.as_mut() {
            perms.control = enabled;
        }
        Ok(())
    }

    pub async fn trigger_emergency_stop(&self) -> CoreResult<()> {
        if let Some(pc) = self.active_pc.lock().await.clone() {
            pc.set_control_permission(false).await;
        }
        if let Some(gate) = self.input_gate.lock().await.as_mut() {
            let _ = gate.trigger_emergency_stop();
        } else {
            let _ = active_input_controller().release_all_modifiers();
        }
        let mut s = self.snapshot.write().await;
        s.emergency_stopped = true;
        s.remote_input_enabled = false;
        Ok(())
    }

    pub async fn disconnect_session(&self) -> CoreResult<()> {
        self.stop_session_flag.store(true, Ordering::SeqCst);
        self.remote_sdp_applied.store(false, Ordering::SeqCst);
        self.pending_offers.lock().await.clear();
        self.pending_ice.lock().await.clear();
        if let Some(gate) = self.input_gate.lock().await.as_mut() {
            let _ = gate.revoke_or_disconnect();
        }
        *self.input_gate.lock().await = None;

        for h in self.session_tasks.lock().await.drain(..) {
            h.abort();
        }

        let sid = self.snapshot.read().await.session_id.clone();
        if let Some(pc) = self.active_pc.lock().await.take() {
            let _ = pc.close().await;
        }
        if let (Some(sid), Some(ws)) = (sid.as_deref(), self.signaling.lock().await.clone()) {
            let _ = ws.send_session_terminate(sid, "user_disconnect").await;
        }
        if let (Some(sid), Some(client), Some(token)) = (
            sid.as_deref(),
            self.api_client.lock().await.clone(),
            self.access_token.lock().await.clone(),
        ) {
            let _ = client
                .terminate_session(&token, sid, "user_disconnect")
                .await;
        }

        let mut s = self.snapshot.write().await;
        s.role = "idle".to_string();
        s.session_state = "idle".to_string();
        s.session_id = None;
        s.peer_device_id = None;
        s.visual_sas = None;
        s.granted_permissions = None;
        s.remote_input_enabled = false;
        s.clipboard_sync_active = false;
        s.file_transfer_active = false;
        s.last_clipboard_sync = None;
        s.file_transfer_status = None;
        s.active_display_id = 0;
        s.local_candidate_type = None;
        s.remote_candidate_type = None;
        s.local_candidate_addr = None;
        s.remote_candidate_addr = None;
        s.fps = 0.0;
        Ok(())
    }

    pub async fn update_access_token(&self, token: String) {
        let trimmed = token.trim().to_string();
        if !trimmed.is_empty() {
            *self.access_token.lock().await = Some(trimmed);
        }
    }

    pub async fn request_keyframe(&self) -> CoreResult<()> {
        let pc = self
            .active_pc
            .lock()
            .await
            .clone()
            .ok_or_else(|| CoreError::InvalidInput("No active session".into()))?;
        pc.send_keyframe_request().await
    }

    pub async fn get_telemetry(&self) -> SessionRuntimeSnapshot {
        let mut s = self.snapshot.read().await.clone();
        if let Some(pc) = self.active_pc.lock().await.clone() {
            let st = pc.stats().await;
            s.visual_sas = st.visual_sas;
            s.local_candidate_type = st.local_candidate_type;
            s.remote_candidate_type = st.remote_candidate_type;
            s.local_candidate_addr = st.local_candidate_addr;
            s.remote_candidate_addr = st.remote_candidate_addr;
            s.rtt_ms = st.rtt_ms;
            s.jitter_ms = st.jitter_ms;
            s.rtp_packets_lost = st.rtp_packets_lost;
        }

        let (rss_mb, cpu_ms) = current_process_rss_and_cpu();
        s.process_rss_mb = rss_mb;
        let mut last_cpu = self.last_cpu_sample.lock().await;
        let dt_ms = last_cpu.0.elapsed().as_secs_f64() * 1000.0;
        if dt_ms >= 250.0 {
            s.process_cpu_percent = ((cpu_ms - last_cpu.1).max(0.0) / dt_ms) * 100.0;
            *last_cpu = (Instant::now(), cpu_ms);
        }

        let cur_frames = self.video_frames_counter.load(Ordering::Relaxed);
        let mut last_fps = self.last_fps_sample.lock().await;
        let dt_s = last_fps.0.elapsed().as_secs_f64();
        if dt_s >= 0.5 {
            s.fps = cur_frames.saturating_sub(last_fps.1) as f64 / dt_s;
            *last_fps = (Instant::now(), cur_frames);
        }
        s
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_cross_os_viewer_labels() {
        assert_eq!(parse_os_kind("macos"), Some(OsKind::Macos));
        assert_eq!(parse_os_kind("Darwin"), Some(OsKind::Macos));
        assert_eq!(parse_os_kind("windows"), Some(OsKind::Windows));
        assert_eq!(parse_os_kind("linux"), Some(OsKind::Linux));
        assert_eq!(parse_os_kind("unknown"), None);
    }
}

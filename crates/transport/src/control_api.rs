//! HTTP client matching the live NestJS control plane API contracts:
//! - `POST /api/v1/devices/register` (Ed25519 PoP over `register|device_register`)
//! - `POST /api/v1/devices/:deviceUuid/rotate-key` (Ed25519 PoP signed by old key)
//! - `DELETE /api/v1/devices/:deviceUuid`
//! - `POST /api/v1/sessions/request`
//! - `POST /api/v1/sessions/requests/:requestId/respond`
//! - `POST /api/v1/sessions/:sessionId/turn-credentials`

use chrono::Utc;
use remotex_core::{CoreError, CoreResult};
use remotex_crypto::SecureKeyStore;
use remotex_device_identity::DeviceIdentityManager;
use serde::{Deserialize, Serialize};
use uuid::Uuid;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DeviceRegistrationMetadata {
    pub device_name: String,
    pub os: String,
    pub os_version: String,
    pub arch: String,
    pub app_version: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub organization_id: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RegisterDeviceRequest {
    pub public_key_b64: String,
    pub key_id: String,
    pub device_name: String,
    pub os: String,
    pub os_version: String,
    pub arch: String,
    pub app_version: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub organization_id: Option<String>,
    pub timestamp_unix: i64,
    pub nonce: String,
    pub signature_b64: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RegisteredDeviceRecord {
    pub device_uuid: String,
    pub public_device_id: String,
    pub owner_user_id: String,
    pub device_name: String,
    pub key_id: String,
    pub key_version: u32,
    pub public_key_b64: String,
    pub key_fingerprint_sha256: String,
    pub is_revoked: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct RotateDeviceKeyRequest {
    pub new_public_key_b64: String,
    pub new_key_id: String,
    pub timestamp_unix: i64,
    pub nonce: String,
    pub signature_b64: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RequestedCapabilities {
    pub view: bool,
    pub control: bool,
    pub clipboard: bool,
    pub file_transfer: bool,
    pub multi_monitor: bool,
}

impl RequestedCapabilities {
    pub fn view_only() -> Self {
        Self {
            view: true,
            control: false,
            clipboard: true,
            file_transfer: true,
            multi_monitor: true,
        }
    }

    pub fn full_interactive() -> Self {
        Self {
            view: true,
            control: true,
            clipboard: true,
            file_transfer: true,
            multi_monitor: true,
        }
    }
}

pub type SessionPermissions = RequestedCapabilities;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct CreateConnectionRequestBody {
    requester_device_uuid: String,
    target_public_device_id: String,
    requested_capabilities: RequestedCapabilities,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ConnectionRequestRecord {
    pub id: String,
    pub status: String,
    pub requester_device_uuid: String,
    pub target_device_uuid: String,
    pub session_id: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct RespondConnectionRequestBody {
    decision: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    granted_capabilities: Option<RequestedCapabilities>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AuthorizedSessionSummary {
    pub id: String,
    pub host_device_uuid: String,
    pub viewer_device_uuid: String,
    pub host_public_key_b64: String,
    pub viewer_public_key_b64: String,
    pub granted_permissions: SessionPermissions,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RespondRequestResult {
    pub request: ConnectionRequestRecord,
    pub session: Option<AuthorizedSessionSummary>,
    #[serde(default)]
    pub ice_servers: Option<Vec<TurnIceServer>>,
    #[serde(default)]
    pub turn_expires_at_unix: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TurnIceServer {
    pub urls: Vec<String>,
    #[serde(default)]
    pub username: Option<String>,
    #[serde(default)]
    pub credential: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TurnCredentialsBundle {
    pub ice_servers: Vec<TurnIceServer>,
    #[serde(default)]
    pub expires_at_unix: i64,
    #[serde(default)]
    pub ttl_seconds: u64,
}

#[derive(Debug, Clone)]
pub struct ControlPlaneClient {
    base_url: String,
    http: reqwest::Client,
}

impl ControlPlaneClient {
    pub fn new(api_base_url: impl Into<String>) -> CoreResult<Self> {
        let base = api_base_url.into().trim_end_matches('/').to_string();
        let http = reqwest::Client::builder()
            .timeout(std::time::Duration::from_secs(15))
            .build()
            .map_err(|e| CoreError::Internal(format!("HTTP client init failed: {e}")))?;
        Ok(Self {
            base_url: base,
            http,
        })
    }

    pub fn base_url(&self) -> &str {
        &self.base_url
    }

    pub async fn register_device<S: SecureKeyStore>(
        &self,
        access_token: &str,
        identity_mgr: &DeviceIdentityManager<S>,
        meta: DeviceRegistrationMetadata,
    ) -> CoreResult<RegisteredDeviceRecord> {
        let summary = identity_mgr.load_or_create()?;
        let now_unix = Utc::now().timestamp();
        let nonce = Uuid::new_v4().to_string();
        let proof = identity_mgr.sign_registration_pop(now_unix, &nonce)?;

        let body = RegisterDeviceRequest {
            public_key_b64: summary.public_key_b64,
            key_id: proof.key_id,
            device_name: meta.device_name,
            os: meta.os,
            os_version: meta.os_version,
            arch: meta.arch,
            app_version: meta.app_version,
            organization_id: meta.organization_id,
            timestamp_unix: now_unix,
            nonce,
            signature_b64: proof.signature_b64,
        };

        let record: RegisteredDeviceRecord = self
            .post_json("/devices/register", access_token, &body)
            .await?;
        let _ =
            identity_mgr.bind_server_registration(&record.device_uuid, &record.public_device_id)?;
        Ok(record)
    }

    /// Sends a raw `RegisterDeviceRequest` (used by security tests for expired/tampered PoPs).
    pub async fn register_device_raw(
        &self,
        access_token: &str,
        body: &RegisterDeviceRequest,
    ) -> Result<(u16, String), CoreError> {
        let url = format!("{}/devices/register", self.base_url);
        let resp = self
            .http
            .post(&url)
            .bearer_auth(access_token)
            .json(body)
            .send()
            .await
            .map_err(|e| CoreError::Internal(format!("HTTP register_device_raw failed: {e}")))?;
        let status = resp.status().as_u16();
        let text = resp.text().await.unwrap_or_default();
        Ok((status, text))
    }

    pub async fn rotate_device_key<S: SecureKeyStore>(
        &self,
        access_token: &str,
        device_uuid: &str,
        identity_mgr: &DeviceIdentityManager<S>,
    ) -> CoreResult<RegisteredDeviceRecord> {
        let now_unix = Utc::now().timestamp();
        let nonce = Uuid::new_v4().to_string();
        let (rotated, proof) = identity_mgr.rotate_key_with_pop(now_unix, &nonce)?;
        let body = RotateDeviceKeyRequest {
            new_public_key_b64: rotated.public_key_b64,
            new_key_id: rotated.key_id,
            timestamp_unix: now_unix,
            nonce,
            signature_b64: proof.signature_b64,
        };
        let path = format!("/devices/{device_uuid}/rotate-key");
        self.post_json(&path, access_token, &body).await
    }

    pub async fn revoke_device(&self, access_token: &str, device_uuid: &str) -> CoreResult<()> {
        let url = format!("{}/devices/{device_uuid}/revoke", self.base_url);
        let resp = self
            .http
            .post(&url)
            .bearer_auth(access_token)
            .send()
            .await
            .map_err(|e| CoreError::Internal(format!("HTTP revoke_device failed: {e}")))?;
        if !resp.status().is_success() {
            let status = resp.status().as_u16();
            let text = resp.text().await.unwrap_or_default();
            return Err(CoreError::PermissionDenied(format!(
                "Device revoke returned HTTP {status}: {text}"
            )));
        }
        Ok(())
    }

    pub async fn create_connection_request(
        &self,
        access_token: &str,
        requester_device_uuid: &str,
        target_public_device_id: &str,
        requested_capabilities: RequestedCapabilities,
    ) -> CoreResult<ConnectionRequestRecord> {
        let body = CreateConnectionRequestBody {
            requester_device_uuid: requester_device_uuid.to_string(),
            target_public_device_id: target_public_device_id.to_string(),
            requested_capabilities,
        };
        self.post_json("/sessions/request", access_token, &body)
            .await
    }

    pub async fn respond_connection_request(
        &self,
        access_token: &str,
        request_id: &str,
        approve: bool,
        granted_capabilities: Option<RequestedCapabilities>,
    ) -> CoreResult<RespondRequestResult> {
        let body = RespondConnectionRequestBody {
            decision: if approve { "approve" } else { "reject" }.to_string(),
            granted_capabilities,
        };
        let path = format!("/sessions/requests/{request_id}/respond");
        self.post_json(&path, access_token, &body).await
    }

    pub async fn fetch_turn_credentials(
        &self,
        access_token: &str,
        session_id: &str,
        device_uuid: Option<&str>,
    ) -> CoreResult<TurnCredentialsBundle> {
        let path = format!("/sessions/{session_id}/turn-credentials");
        let body = serde_json::json!({ "deviceUuid": device_uuid });
        self.post_json(&path, access_token, &body).await
    }

    pub async fn list_owned_devices(
        &self,
        access_token: &str,
    ) -> CoreResult<Vec<RegisteredDeviceRecord>> {
        #[derive(Deserialize)]
        struct ListResp {
            items: Vec<RegisteredDeviceRecord>,
        }
        let url = format!("{}/devices", self.base_url);
        let resp = self
            .http
            .get(&url)
            .bearer_auth(access_token)
            .send()
            .await
            .map_err(|e| CoreError::Internal(format!("HTTP GET /devices failed: {e}")))?;
        let status = resp.status();
        let text = resp.text().await.unwrap_or_default();
        if !status.is_success() {
            return Err(CoreError::PermissionDenied(format!(
                "GET /devices returned HTTP {}: {text}",
                status.as_u16()
            )));
        }
        let parsed: ListResp = serde_json::from_str(&text)
            .map_err(|e| CoreError::Internal(format!("Decode /devices failed: {e}")))?;
        Ok(parsed.items)
    }

    pub async fn terminate_session(
        &self,
        access_token: &str,
        session_id: &str,
        reason: &str,
    ) -> CoreResult<()> {
        let path = format!("/sessions/{session_id}/terminate");
        let body = serde_json::json!({ "reason": reason });
        let _: serde_json::Value = self.post_json(&path, access_token, &body).await?;
        Ok(())
    }

    async fn post_json<TReq, TResp>(
        &self,
        path: &str,
        access_token: &str,
        body: &TReq,
    ) -> CoreResult<TResp>
    where
        TReq: Serialize + ?Sized,
        TResp: for<'de> Deserialize<'de>,
    {
        let url = format!("{}{path}", self.base_url);
        let resp = self
            .http
            .post(&url)
            .bearer_auth(access_token)
            .json(body)
            .send()
            .await
            .map_err(|e| CoreError::Internal(format!("HTTP POST {path} failed: {e}")))?;

        let status = resp.status();
        let text = resp
            .text()
            .await
            .map_err(|e| CoreError::Internal(format!("Read HTTP body failed: {e}")))?;
        if !status.is_success() {
            return Err(match status.as_u16() {
                401 | 403 => CoreError::PermissionDenied(format!(
                    "POST {path} rejected (HTTP {}): {text}",
                    status.as_u16()
                )),
                _ => CoreError::Internal(format!(
                    "POST {path} failed (HTTP {}): {text}",
                    status.as_u16()
                )),
            });
        }
        serde_json::from_str(&text).map_err(|e| {
            CoreError::Internal(format!("Decode POST {path} response failed: {e}: {text}"))
        })
    }
}

//! Authenticated WebSocket signaling client connecting to NestJS `SignalingGateway`
//! (`/v1/ws`). Implements:
//! - `auth.challenge` -> Ed25519 `websocket_connect` PoP `auth.verify` -> `auth.ok`
//! - `presence.heartbeat` / `presence.heartbeat.ack`
//! - `server.draining` (`1012`) graceful reconnect with fresh challenge handshake
//! - `ADR-007` Ed25519-attested `signal.sdp.offer` / `signal.sdp.answer`
//! - `signal.ice.candidate`, `signal.ice.restart`, `session.terminate`

use chrono::Utc;
use futures::{SinkExt, StreamExt};
use remotex_core::{CoreError, CoreResult};
use remotex_crypto::{extract_sdp_dtls_fingerprint, SdpFingerprintAttestation, SecureKeyStore};
use remotex_device_identity::DeviceIdentityManager;
use serde::{Deserialize, Serialize};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Arc;
use std::time::Duration;
use tokio::sync::{mpsc, Mutex};
use tokio_tungstenite::{connect_async, tungstenite::Message};
use uuid::Uuid;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SignalingSessionRole {
    Host,
    Viewer,
}

impl SignalingSessionRole {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Host => "host",
            Self::Viewer => "viewer",
        }
    }
}

#[derive(Debug, Clone)]
pub struct SdpSignal {
    pub session_id: String,
    pub is_offer: bool,
    pub sdp: String,
    pub attestation: SdpFingerprintAttestation,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct IceCandidateSignal {
    pub session_id: String,
    pub candidate: String,
    pub sdp_mid: Option<String>,
    pub sdp_mline_index: Option<u16>,
}

#[derive(Debug, Clone)]
pub enum SignalingEvent {
    Authenticated {
        device_uuid: String,
        public_device_id: String,
        instance_id: String,
    },
    HeartbeatAck {
        instance_id: String,
    },
    ServerDraining {
        reconnect_after_ms: u64,
        draining_instance_id: String,
    },
    Reconnected {
        instance_id: String,
        reconnect_count: u64,
    },
    IncomingSdp(SdpSignal),
    IncomingIceCandidate(IceCandidateSignal),
    IceRestartRequested {
        session_id: String,
        reason: String,
    },
    SessionTerminated {
        session_id: String,
        reason: String,
    },
    IncomingConnectionRequest {
        request_id: String,
        requester_device_uuid: String,
        requester_public_device_id: String,
        requester_device_name: String,
        requested_capabilities: crate::control_api::SessionPermissions,
        expires_at: String,
    },
    SessionApproved {
        request_id: String,
        session_id: String,
        host_public_key_b64: String,
        granted_capabilities: crate::control_api::SessionPermissions,
        ice_servers: Vec<crate::control_api::TurnIceServer>,
        turn_expires_at_unix: i64,
    },
    SessionDeclined {
        request_id: String,
        reason: String,
    },
    Error {
        code: String,
        message: String,
    },
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawEnvelope {
    #[serde(rename = "type")]
    event_type: String,
    session_id: Option<String>,
    #[serde(default)]
    payload: serde_json::Value,
}

#[derive(Clone)]
pub struct SignalingClient {
    ws_url: String,
    device_uuid: String,
    outbound_tx: mpsc::Sender<String>,
    events_rx: Arc<Mutex<mpsc::Receiver<SignalingEvent>>>,
    shutdown: Arc<AtomicBool>,
    reconnect_count: Arc<AtomicU64>,
    heartbeat_acks: Arc<AtomicU64>,
    auto_reconnect: bool,
}

impl SignalingClient {
    /// Connects to `/v1/ws`, executes the initial Ed25519 `auth.challenge` / `auth.verify`
    /// handshake, and spawns a background reader/writer + drain-reconnect supervisor.
    pub async fn connect<S: SecureKeyStore + Clone + 'static>(
        ws_url: impl Into<String>,
        identity_mgr: Arc<DeviceIdentityManager<S>>,
        auto_reconnect: bool,
    ) -> CoreResult<Self> {
        crate::ensure_rustls_crypto_provider();
        let ws_url = ws_url.into();
        let summary = identity_mgr.load_or_create()?;
        if summary.status == remotex_device_identity::DeviceIdentityStatus::Revoked {
            return Err(CoreError::DeviceRevoked(
                "Revoked device cannot connect to signaling".to_string(),
            ));
        }

        let (outbound_tx, mut outbound_rx) = mpsc::channel::<String>(256);
        let (events_tx, events_rx) = mpsc::channel::<SignalingEvent>(256);
        let (init_tx, init_rx) = tokio::sync::oneshot::channel::<CoreResult<String>>();
        let shutdown = Arc::new(AtomicBool::new(false));
        let reconnect_count = Arc::new(AtomicU64::new(0));
        let heartbeat_acks = Arc::new(AtomicU64::new(0));

        let ws_url_task = ws_url.clone();
        let device_uuid = summary.device_uuid.clone();
        let device_uuid_task = device_uuid.clone();
        let shutdown_task = shutdown.clone();
        let reconnect_task = reconnect_count.clone();
        let ack_task = heartbeat_acks.clone();

        tokio::spawn(async move {
            let mut init_tx = Some(init_tx);
            let mut attempt: u64 = 0;

            loop {
                if shutdown_task.load(Ordering::Relaxed) {
                    break;
                }

                let conn_res =
                    connect_and_auth(&ws_url_task, &device_uuid_task, &identity_mgr).await;
                let (mut ws_stream, instance_id) = match conn_res {
                    Ok(pair) => pair,
                    Err(err) => {
                        if let Some(tx) = init_tx.take() {
                            let _ = tx.send(Err(err));
                            break;
                        }
                        if !auto_reconnect || shutdown_task.load(Ordering::Relaxed) {
                            let _ = events_tx
                                .send(SignalingEvent::Error {
                                    code: "WS_RECONNECT_FAILED".to_string(),
                                    message: err.to_string(),
                                })
                                .await;
                            break;
                        }
                        let backoff_ms = (200 * (1u64 << attempt.min(5))).min(5000);
                        attempt += 1;
                        tokio::time::sleep(Duration::from_millis(backoff_ms)).await;
                        continue;
                    }
                };

                attempt = 0;
                if let Some(tx) = init_tx.take() {
                    let _ = tx.send(Ok(instance_id.clone()));
                    let _ = events_tx
                        .send(SignalingEvent::Authenticated {
                            device_uuid: device_uuid_task.clone(),
                            public_device_id: summary.device_id.as_str().to_string(),
                            instance_id: instance_id.clone(),
                        })
                        .await;
                } else {
                    let rc = reconnect_task.fetch_add(1, Ordering::Relaxed) + 1;
                    let _ = events_tx
                        .send(SignalingEvent::Reconnected {
                            instance_id: instance_id.clone(),
                            reconnect_count: rc,
                        })
                        .await;
                }

                let mut drain_delay_ms = 200u64;
                loop {
                    tokio::select! {
                        out_opt = outbound_rx.recv() => {
                            let Some(json) = out_opt else {
                                shutdown_task.store(true, Ordering::Relaxed);
                                let _ = ws_stream.close(None).await;
                                return;
                            };
                            if ws_stream.send(Message::Text(json)).await.is_err() {
                                break;
                            }
                        }
                        in_opt = ws_stream.next() => {
                            let Some(Ok(msg)) = in_opt else {
                                break;
                            };
                            match msg {
                                Message::Text(text) => {
                                    if let Ok(env) = serde_json::from_str::<RawEnvelope>(&text) {
                                        if let Some(ev) = parse_envelope(env, &mut drain_delay_ms, &ack_task) {
                                            let is_drain = matches!(ev, SignalingEvent::ServerDraining { .. });
                                            let _ = events_tx.send(ev).await;
                                            if is_drain {
                                                // Proceed to reconnect after drain close
                                                let _ = ws_stream.close(None).await;
                                                break;
                                            }
                                        }
                                    }
                                }
                                Message::Close(_) => break,
                                Message::Ping(p) => {
                                    let _ = ws_stream.send(Message::Pong(p)).await;
                                }
                                _ => {}
                            }
                        }
                    }
                }

                if shutdown_task.load(Ordering::Relaxed) || !auto_reconnect {
                    break;
                }
                tokio::time::sleep(Duration::from_millis(drain_delay_ms)).await;
            }
        });

        let _instance_id = init_rx
            .await
            .map_err(|_| CoreError::Internal("Signaling init channel dropped".to_string()))??;

        Ok(Self {
            ws_url,
            device_uuid,
            outbound_tx,
            events_rx: Arc::new(Mutex::new(events_rx)),
            shutdown,
            reconnect_count,
            heartbeat_acks,
            auto_reconnect,
        })
    }

    pub fn ws_url(&self) -> &str {
        &self.ws_url
    }

    pub fn device_uuid(&self) -> &str {
        &self.device_uuid
    }

    pub fn auto_reconnect(&self) -> bool {
        self.auto_reconnect
    }

    pub fn reconnect_count(&self) -> u64 {
        self.reconnect_count.load(Ordering::Relaxed)
    }

    pub fn heartbeat_ack_count(&self) -> u64 {
        self.heartbeat_acks.load(Ordering::Relaxed)
    }

    pub async fn next_event(&self) -> Option<SignalingEvent> {
        self.events_rx.lock().await.recv().await
    }

    pub async fn next_event_timeout(&self, timeout: Duration) -> Option<SignalingEvent> {
        let mut rx = self.events_rx.lock().await;
        tokio::time::timeout(timeout, rx.recv())
            .await
            .ok()
            .flatten()
    }

    pub async fn send_heartbeat(&self, active_session_count: u32) -> CoreResult<()> {
        let msg = serde_json::json!({
            "type": "presence.heartbeat",
            "payload": { "activeSessionCount": active_session_count }
        });
        self.send_raw_json(msg.to_string()).await
    }

    /// Extracts `a=fingerprint:sha-256`, signs an `ADR-007` Ed25519 attestation,
    /// and transmits `signal.sdp.offer` or `signal.sdp.answer`.
    pub async fn send_attested_sdp<S: SecureKeyStore>(
        &self,
        session_id: &str,
        role: SignalingSessionRole,
        is_offer: bool,
        sdp: &str,
        identity_mgr: &DeviceIdentityManager<S>,
    ) -> CoreResult<SdpFingerprintAttestation> {
        let fp = extract_sdp_dtls_fingerprint(sdp)?;
        let sig_nonce = Uuid::new_v4().to_string();
        let att =
            identity_mgr.attest_sdp_fingerprint(session_id, role.as_str(), &fp, &sig_nonce)?;
        let msg = serde_json::json!({
            "type": if is_offer { "signal.sdp.offer" } else { "signal.sdp.answer" },
            "sessionId": session_id,
            "payload": {
                "sdp": sdp,
                "dtlsFingerprintSha256": att.dtls_fingerprint_sha256,
                "sigNonce": att.sig_nonce,
                "ed25519Sig": att.signature_b64,
            }
        });
        self.send_raw_json(msg.to_string()).await?;
        Ok(att)
    }

    pub async fn send_ice_candidate(&self, cand: &IceCandidateSignal) -> CoreResult<()> {
        let msg = serde_json::json!({
            "type": "signal.ice.candidate",
            "sessionId": cand.session_id,
            "payload": {
                "candidate": cand.candidate,
                "sdpMid": cand.sdp_mid,
                "sdpMLineIndex": cand.sdp_mline_index,
            }
        });
        self.send_raw_json(msg.to_string()).await
    }

    pub async fn send_ice_restart(&self, session_id: &str, reason: &str) -> CoreResult<()> {
        let msg = serde_json::json!({
            "type": "signal.ice.restart",
            "sessionId": session_id,
            "payload": { "reason": reason }
        });
        self.send_raw_json(msg.to_string()).await
    }

    pub async fn send_session_terminate(&self, session_id: &str, reason: &str) -> CoreResult<()> {
        let msg = serde_json::json!({
            "type": "session.terminate",
            "sessionId": session_id,
            "payload": { "reason": reason }
        });
        self.send_raw_json(msg.to_string()).await
    }

    pub fn close(&self) {
        self.shutdown.store(true, Ordering::Relaxed);
    }

    async fn send_raw_json(&self, json: String) -> CoreResult<()> {
        self.outbound_tx.send(json).await.map_err(|_| {
            CoreError::Internal("Signaling client outbound channel closed".to_string())
        })
    }
}

async fn connect_and_auth<S: SecureKeyStore>(
    ws_url: &str,
    device_uuid: &str,
    identity_mgr: &DeviceIdentityManager<S>,
) -> CoreResult<(
    tokio_tungstenite::WebSocketStream<tokio_tungstenite::MaybeTlsStream<tokio::net::TcpStream>>,
    String,
)> {
    let (mut ws_stream, _) = connect_async(ws_url)
        .await
        .map_err(|e| CoreError::Internal(format!("WebSocket connect failed: {e}")))?;

    let challenge_raw = tokio::time::timeout(Duration::from_secs(5), ws_stream.next())
        .await
        .map_err(|_| CoreError::Internal("Timed out waiting for auth.challenge".to_string()))?
        .ok_or_else(|| CoreError::Internal("WebSocket closed before auth.challenge".to_string()))?
        .map_err(|e| CoreError::Internal(format!("WebSocket read error: {e}")))?;

    let challenge_text = match challenge_raw {
        Message::Text(t) => t,
        other => {
            return Err(CoreError::Internal(format!(
                "Expected text auth.challenge frame, got {other:?}"
            )));
        }
    };
    let challenge_env: RawEnvelope = serde_json::from_str(&challenge_text)
        .map_err(|e| CoreError::Internal(format!("Invalid auth.challenge JSON: {e}")))?;
    if challenge_env.event_type != "auth.challenge" {
        return Err(CoreError::Internal(format!(
            "Expected auth.challenge, got {}",
            challenge_env.event_type
        )));
    }
    let nonce = challenge_env
        .payload
        .get("nonce")
        .and_then(|v| v.as_str())
        .ok_or_else(|| CoreError::Internal("auth.challenge missing nonce".to_string()))?
        .to_string();

    let now_unix = Utc::now().timestamp();
    let proof = identity_mgr.sign_pop_challenge("websocket_connect", now_unix, &nonce)?;
    let verify_msg = serde_json::json!({
        "type": "auth.verify",
        "payload": {
            "deviceUuid": device_uuid,
            "timestampUnix": now_unix,
            "nonce": nonce,
            "signatureB64": proof.signature_b64,
        }
    });
    ws_stream
        .send(Message::Text(verify_msg.to_string()))
        .await
        .map_err(|e| CoreError::Internal(format!("Failed sending auth.verify: {e}")))?;

    let reply_raw = tokio::time::timeout(Duration::from_secs(5), ws_stream.next())
        .await
        .map_err(|_| CoreError::Internal("Timed out waiting for auth.ok".to_string()))?
        .ok_or_else(|| {
            CoreError::PermissionDenied("Signaling socket closed during auth.verify".to_string())
        })?
        .map_err(|e| CoreError::Internal(format!("WebSocket auth read error: {e}")))?;

    let reply_text = match reply_raw {
        Message::Text(t) => t,
        Message::Close(frame) => {
            return Err(CoreError::PermissionDenied(format!(
                "Signaling auth rejected (close frame: {frame:?})"
            )));
        }
        other => {
            return Err(CoreError::Internal(format!(
                "Unexpected auth reply frame: {other:?}"
            )));
        }
    };
    let reply_env: RawEnvelope = serde_json::from_str(&reply_text)
        .map_err(|e| CoreError::Internal(format!("Invalid auth reply JSON: {e}")))?;
    if reply_env.event_type == "signal.error" {
        let code = reply_env
            .payload
            .get("code")
            .and_then(|v| v.as_str())
            .unwrap_or("AUTH_FAILED");
        let msg = reply_env
            .payload
            .get("message")
            .and_then(|v| v.as_str())
            .unwrap_or("Authentication rejected");
        return Err(CoreError::PermissionDenied(format!("{code}: {msg}")));
    }
    if reply_env.event_type != "auth.ok" {
        return Err(CoreError::PermissionDenied(format!(
            "Expected auth.ok, got {}",
            reply_env.event_type
        )));
    }
    let instance_id = reply_env
        .payload
        .get("instanceId")
        .and_then(|v| v.as_str())
        .unwrap_or("unknown")
        .to_string();
    Ok((ws_stream, instance_id))
}

fn parse_envelope(
    env: RawEnvelope,
    drain_delay_ms: &mut u64,
    ack_task: &AtomicU64,
) -> Option<SignalingEvent> {
    match env.event_type.as_str() {
        "presence.heartbeat.ack" => {
            ack_task.fetch_add(1, Ordering::Relaxed);
            let instance_id = env
                .payload
                .get("instanceId")
                .and_then(|v| v.as_str())
                .unwrap_or("unknown")
                .to_string();
            Some(SignalingEvent::HeartbeatAck { instance_id })
        }
        "server.draining" => {
            let ms = env
                .payload
                .get("reconnectAfterMs")
                .and_then(|v| v.as_u64())
                .unwrap_or(200);
            *drain_delay_ms = ms;
            let draining_instance_id = env
                .payload
                .get("drainingInstanceId")
                .and_then(|v| v.as_str())
                .unwrap_or("unknown")
                .to_string();
            Some(SignalingEvent::ServerDraining {
                reconnect_after_ms: ms,
                draining_instance_id,
            })
        }
        "signal.sdp.offer" | "signal.sdp.answer" => {
            let session_id = env.session_id?;
            let is_offer = env.event_type == "signal.sdp.offer";
            let sdp = env.payload.get("sdp")?.as_str()?.to_string();
            let dtls_fp = env
                .payload
                .get("dtlsFingerprintSha256")?
                .as_str()?
                .to_string();
            let sig_nonce = env.payload.get("sigNonce")?.as_str()?.to_string();
            let sig_b64 = env.payload.get("ed25519Sig")?.as_str()?.to_string();
            let sender_role = if is_offer { "viewer" } else { "host" };
            Some(SignalingEvent::IncomingSdp(SdpSignal {
                session_id: session_id.clone(),
                is_offer,
                sdp,
                attestation: SdpFingerprintAttestation {
                    session_id,
                    role: sender_role.to_string(),
                    dtls_fingerprint_sha256: dtls_fp,
                    sig_nonce,
                    signature_b64: sig_b64,
                },
            }))
        }
        "signal.ice.candidate" => {
            let session_id = env.session_id?;
            let candidate = env.payload.get("candidate")?.as_str()?.to_string();
            let sdp_mid = env
                .payload
                .get("sdpMid")
                .and_then(|v| v.as_str())
                .map(str::to_string);
            let sdp_mline_index = env
                .payload
                .get("sdpMLineIndex")
                .and_then(|v| v.as_u64())
                .map(|v| v as u16);
            Some(SignalingEvent::IncomingIceCandidate(IceCandidateSignal {
                session_id,
                candidate,
                sdp_mid,
                sdp_mline_index,
            }))
        }
        "signal.ice.restart" => Some(SignalingEvent::IceRestartRequested {
            session_id: env.session_id.unwrap_or_default(),
            reason: env
                .payload
                .get("reason")
                .and_then(|v| v.as_str())
                .unwrap_or("unspecified")
                .to_string(),
        }),
        "session.terminated" => Some(SignalingEvent::SessionTerminated {
            session_id: env.session_id.unwrap_or_default(),
            reason: env
                .payload
                .get("reason")
                .and_then(|v| v.as_str())
                .unwrap_or("terminated")
                .to_string(),
        }),
        "session.request.incoming" => {
            let caps: crate::control_api::SessionPermissions = env
                .payload
                .get("requestedCapabilities")
                .and_then(|v| serde_json::from_value(v.clone()).ok())
                .unwrap_or_else(crate::control_api::SessionPermissions::view_only);
            Some(SignalingEvent::IncomingConnectionRequest {
                request_id: env.payload.get("requestId")?.as_str()?.to_string(),
                requester_device_uuid: env
                    .payload
                    .get("requesterDeviceUuid")
                    .and_then(|v| v.as_str())
                    .unwrap_or_default()
                    .to_string(),
                requester_public_device_id: env
                    .payload
                    .get("requesterPublicDeviceId")
                    .and_then(|v| v.as_str())
                    .unwrap_or_default()
                    .to_string(),
                requester_device_name: env
                    .payload
                    .get("requesterDeviceName")
                    .and_then(|v| v.as_str())
                    .unwrap_or("Remote Device")
                    .to_string(),
                requested_capabilities: caps,
                expires_at: env
                    .payload
                    .get("expiresAt")
                    .and_then(|v| v.as_str())
                    .unwrap_or_default()
                    .to_string(),
            })
        }
        "session.approved" => {
            let caps: crate::control_api::SessionPermissions = env
                .payload
                .get("grantedCapabilities")
                .and_then(|v| serde_json::from_value(v.clone()).ok())
                .unwrap_or_else(crate::control_api::SessionPermissions::view_only);
            let ice_servers: Vec<crate::control_api::TurnIceServer> = env
                .payload
                .get("iceServers")
                .and_then(|v| serde_json::from_value(v.clone()).ok())
                .unwrap_or_default();
            Some(SignalingEvent::SessionApproved {
                request_id: env
                    .payload
                    .get("requestId")
                    .and_then(|v| v.as_str())
                    .unwrap_or_default()
                    .to_string(),
                session_id: env.session_id.or_else(|| {
                    env.payload
                        .get("sessionId")
                        .and_then(|v| v.as_str())
                        .map(str::to_string)
                })?,
                host_public_key_b64: env
                    .payload
                    .get("hostPublicKeyB64")
                    .and_then(|v| v.as_str())
                    .unwrap_or_default()
                    .to_string(),
                granted_capabilities: caps,
                ice_servers,
                turn_expires_at_unix: env
                    .payload
                    .get("turnExpiresAtUnix")
                    .and_then(|v| v.as_i64())
                    .unwrap_or(0),
            })
        }
        "session.declined" => Some(SignalingEvent::SessionDeclined {
            request_id: env
                .payload
                .get("requestId")
                .and_then(|v| v.as_str())
                .unwrap_or_default()
                .to_string(),
            reason: env
                .payload
                .get("reason")
                .and_then(|v| v.as_str())
                .unwrap_or("rejected_by_host")
                .to_string(),
        }),
        "signal.error" => Some(SignalingEvent::Error {
            code: env
                .payload
                .get("code")
                .and_then(|v| v.as_str())
                .unwrap_or("SIGNALING_ERROR")
                .to_string(),
            message: env
                .payload
                .get("message")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string(),
        }),
        _ => None,
    }
}

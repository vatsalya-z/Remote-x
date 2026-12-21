//! Full-stack native engine integration tests against:
//! - Real compiled NestJS control plane (`apps/api/dist/scripts/spawn-e2e-control-plane.js`)
//! - Real Coturn 4.x TURN server (`/opt/homebrew/bin/turnserver`)
//! - Real `webrtc-rs 0.12.0` DTLS/SRTP + H.264 RTP + 5 SCTP DataChannels
//! - Real Apple Silicon Hardware VideoToolbox H.264 Encoder -> Decoder (macOS)

use base64::{engine::general_purpose::STANDARD as B64_STD, Engine as _};
use bytes::Bytes;
use chrono::Utc;
use remotex_core::CoreError;
use remotex_crypto::InMemoryKeyStore;
use remotex_device_identity::{DeviceIdentityManager, DeviceIdentityStatus};
use remotex_input::{
    AuthorizedInputGate, InputController, InputPermissionStatus, KeyboardEvent, MouseButton,
    NormalizedPointerEvent, RemoteInputEvent, ScrollDelta,
};
use remotex_transport::control_api::{DeviceRegistrationMetadata, RequestedCapabilities};
use remotex_transport::qos::{BulkChunkFrame, ChannelKind};
use remotex_transport::webrtc_session::{
    reassemble_bulk_chunks, IceTransportPolicyMode, TransportSession, WebRtcSessionConfig,
    WebRtcTransportSession,
};
use remotex_transport::{
    ControlPlaneClient, RegisterDeviceRequest, SignalingClient, SignalingEvent,
    SignalingSessionRole,
};
use serde::Deserialize;
use sha2::{Digest, Sha256};
use std::io::{BufRead, BufReader};
use std::net::UdpSocket;
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use uuid::Uuid;

struct ProcessGuard(Child);

impl Drop for ProcessGuard {
    fn drop(&mut self) {
        let _ = self.0.kill();
        let _ = self.0.wait();
    }
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ReadyInfo {
    port: u16,
    api_base_url: String,
    ws_url: String,
}

fn free_udp_port() -> u16 {
    let sock = UdpSocket::bind("127.0.0.1:0").expect("bind ephemeral udp port");
    sock.local_addr().expect("local addr").port()
}

fn workspace_root() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .expect("crates dir")
        .parent()
        .expect("repo root")
        .to_path_buf()
}

fn spawn_control_plane(turn_secret: &str, turn_url: &str) -> (ProcessGuard, ReadyInfo) {
    let script = workspace_root().join("apps/api/dist/scripts/spawn-e2e-control-plane.js");
    assert!(
        script.exists(),
        "Run `CI=true pnpm --filter @remotex/api build` before running e2e_native_session ({})",
        script.display()
    );
    let mut child = Command::new("node")
        .arg(&script)
        .env("TURN_SHARED_SECRET", turn_secret)
        .env("TURN_URLS", turn_url)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .expect("spawn NestJS control plane");

    let stdout = child.stdout.take().expect("stdout");
    let mut line = String::new();
    BufReader::new(stdout)
        .read_line(&mut line)
        .expect("read ready line");
    let info: ReadyInfo = serde_json::from_str(line.trim())
        .unwrap_or_else(|e| panic!("bad ready json '{line}': {e}"));
    (ProcessGuard(child), info)
}

fn spawn_coturn(port: u16, secret: &str) -> Option<ProcessGuard> {
    let bin = PathBuf::from("/opt/homebrew/bin/turnserver");
    if !bin.exists() {
        return None;
    }
    let log_file = format!("/tmp/remotex-e2e-coturn-{port}.log");
    let pid_file = format!("/tmp/remotex-e2e-coturn-{port}.pid");
    let mut child = Command::new(bin)
        .args([
            "-n",
            "--no-tls",
            "--simple-log",
            "--no-stdout-log",
            "--log-file",
            &log_file,
            "--pidfile",
            &pid_file,
            "--realm=remotex.local",
            "--listening-ip=127.0.0.1",
            "--relay-ip=127.0.0.1",
            "--external-ip=127.0.0.1",
            "--listening-port",
            &port.to_string(),
            "--use-auth-secret",
            "--static-auth-secret",
            secret,
            "--allow-loopback-peers",
            "--min-port",
            "49200",
            "--max-port",
            "49400",
        ])
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .ok()?;
    std::thread::sleep(Duration::from_millis(300));
    if let Ok(Some(status)) = child.try_wait() {
        panic!("Coturn turnserver exited prematurely with {status}");
    }
    Some(ProcessGuard(child))
}

fn dev_meta(name: &str) -> DeviceRegistrationMetadata {
    DeviceRegistrationMetadata {
        device_name: name.to_string(),
        os: "macos".to_string(),
        os_version: "14.0".to_string(),
        arch: "arm64".to_string(),
        app_version: "0.1.0".to_string(),
        organization_id: None,
    }
}

#[derive(Clone, Default)]
struct RecordingInput {
    pointers: Arc<Mutex<Vec<NormalizedPointerEvent>>>,
    keys: Arc<Mutex<Vec<KeyboardEvent>>>,
    releases: Arc<Mutex<usize>>,
}

impl InputController for RecordingInput {
    fn permission_status(&self) -> InputPermissionStatus {
        InputPermissionStatus::Granted
    }
    fn inject_pointer(&self, event: NormalizedPointerEvent) -> remotex_core::CoreResult<()> {
        self.pointers.lock().expect("ptrs").push(event);
        Ok(())
    }
    fn inject_scroll(&self, _delta: ScrollDelta) -> remotex_core::CoreResult<()> {
        Ok(())
    }
    fn inject_keyboard(&self, event: KeyboardEvent) -> remotex_core::CoreResult<()> {
        self.keys.lock().expect("keys").push(event);
        Ok(())
    }
    fn release_all_modifiers(&self) -> remotex_core::CoreResult<()> {
        *self.releases.lock().expect("rel") += 1;
        Ok(())
    }
}

fn mutate_sdp_fp_one_char(sdp: &str) -> String {
    let mut out = String::with_capacity(sdp.len());
    let mut changed = false;
    for line in sdp.split_inclusive('\n') {
        if !changed && line.starts_with("a=fingerprint:sha-256 ") {
            let prefix = "a=fingerprint:sha-256 ";
            let rest = &line[prefix.len()..];
            let first = rest.chars().next().unwrap_or('0');
            let replacement = if first == '0' { '1' } else { '0' };
            out.push_str(prefix);
            out.push(replacement);
            out.push_str(&rest[first.len_utf8()..]);
            changed = true;
        } else {
            out.push_str(line);
        }
    }
    out
}

#[tokio::test]
async fn identity_security_rejects_expired_invalid_and_revoked_devices() {
    let turn_secret = "e2e-sec-secret";
    let (_api_guard, info) = spawn_control_plane(turn_secret, "turn:127.0.0.1:3478?transport=udp");
    let client = ControlPlaneClient::new(&info.api_base_url).expect("client");

    let store = InMemoryKeyStore::new();
    let mgr = Arc::new(DeviceIdentityManager::new(store));
    let id = mgr.load_or_create().expect("create id");

    // 1. Expired timestamp (now - 900s) rejected
    let expired_ts = Utc::now().timestamp() - 900;
    let expired_nonce = Uuid::new_v4().to_string();
    let expired_proof = mgr
        .sign_registration_pop(expired_ts, &expired_nonce)
        .expect("expired pop");
    let (status_exp, _) = client
        .register_device_raw(
            "host-access-token",
            &RegisterDeviceRequest {
                public_key_b64: id.public_key_b64.clone(),
                key_id: expired_proof.key_id,
                device_name: "Expired".to_string(),
                os: "macos".to_string(),
                os_version: "14".to_string(),
                arch: "arm64".to_string(),
                app_version: "0.1.0".to_string(),
                organization_id: None,
                timestamp_unix: expired_ts,
                nonce: expired_nonce,
                signature_b64: expired_proof.signature_b64,
            },
        )
        .await
        .expect("raw expired req");
    assert_eq!(status_exp, 401);

    // 2. Tampered signature (valid 64-byte base64 length, 1 bit flipped) rejected with 401
    let now_ts = Utc::now().timestamp();
    let good_nonce = Uuid::new_v4().to_string();
    let mut bad_proof = mgr.sign_registration_pop(now_ts, &good_nonce).expect("pop");
    let mut sig_bytes = B64_STD
        .decode(bad_proof.signature_b64.as_bytes())
        .expect("decode sig");
    sig_bytes[0] ^= 0x01;
    bad_proof.signature_b64 = B64_STD.encode(sig_bytes);
    let (status_bad, _) = client
        .register_device_raw(
            "host-access-token",
            &RegisterDeviceRequest {
                public_key_b64: id.public_key_b64.clone(),
                key_id: bad_proof.key_id,
                device_name: "Tampered".to_string(),
                os: "macos".to_string(),
                os_version: "14".to_string(),
                arch: "arm64".to_string(),
                app_version: "0.1.0".to_string(),
                organization_id: None,
                timestamp_unix: now_ts,
                nonce: good_nonce,
                signature_b64: bad_proof.signature_b64,
            },
        )
        .await
        .expect("raw tampered req");
    assert_eq!(status_bad, 401);

    // 3. Valid registration -> WS connects -> revoke on server -> WS auth rejected -> local revoke
    let reg = client
        .register_device("host-access-token", &mgr, dev_meta("RevokeTest"))
        .await
        .expect("valid register");
    let ws = SignalingClient::connect(&info.ws_url, Arc::clone(&mgr), false)
        .await
        .expect("ws auth ok");
    ws.close();

    client
        .revoke_device("host-access-token", &reg.device_uuid)
        .await
        .expect("server revoke");

    let ws_after_revoke = SignalingClient::connect(&info.ws_url, Arc::clone(&mgr), false).await;
    assert!(matches!(
        ws_after_revoke,
        Err(CoreError::PermissionDenied(_))
    ));

    let local_rev = mgr.revoke().expect("local revoke");
    assert_eq!(local_rev.status, DeviceIdentityStatus::Revoked);
    assert!(matches!(
        mgr.sign_pop_challenge("websocket_connect", Utc::now().timestamp(), "n"),
        Err(CoreError::DeviceRevoked(_))
    ));
}

#[tokio::test]
async fn signaling_heartbeat_and_server_draining_auto_reconnect() {
    let (_api_guard, info) =
        spawn_control_plane("e2e-drain-secret", "turn:127.0.0.1:3478?transport=udp");
    let client = ControlPlaneClient::new(&info.api_base_url).expect("client");
    let mgr = Arc::new(DeviceIdentityManager::new(InMemoryKeyStore::new()));
    let _reg = client
        .register_device("host-access-token", &mgr, dev_meta("DrainHost"))
        .await
        .expect("register");

    let ws = SignalingClient::connect(&info.ws_url, Arc::clone(&mgr), true)
        .await
        .expect("connect");

    // Heartbeat / ack
    ws.send_heartbeat(0).await.expect("send hb");
    let mut saw_ack = false;
    for _ in 0..4 {
        if let Some(ev) = ws.next_event_timeout(Duration::from_secs(2)).await {
            if matches!(ev, SignalingEvent::HeartbeatAck { .. }) {
                saw_ack = true;
                break;
            }
        }
    }
    assert!(saw_ack, "Expected presence.heartbeat.ack");

    // Trigger real NestJS SignalingGateway.drainConnections(120)
    let http = reqwest::Client::new();
    let resp = http
        .post(format!(
            "http://127.0.0.1:{}/api/v1/__test__/drain-ws",
            info.port
        ))
        .send()
        .await
        .expect("drain-ws");
    assert!(resp.status().is_success());

    let mut saw_draining = false;
    let mut saw_reconnected = false;
    for _ in 0..6 {
        if let Some(ev) = ws.next_event_timeout(Duration::from_secs(3)).await {
            match ev {
                SignalingEvent::ServerDraining { .. } => saw_draining = true,
                SignalingEvent::Reconnected { .. } => {
                    saw_reconnected = true;
                    break;
                }
                _ => {}
            }
        }
    }
    assert!(saw_draining, "Expected server.draining event");
    assert!(saw_reconnected, "Expected automatic reconnect after drain");
    assert!(ws.reconnect_count() >= 1);
    ws.close();
}

#[tokio::test]
async fn full_native_pipeline_coturn_turn_relay_vt_hardware_and_input_gate() {
    let turn_port = free_udp_port();
    let turn_secret = "remotex-e2e-coturn-secret";
    let turn_url = format!("turn:127.0.0.1:{turn_port}?transport=udp");
    let Some(_coturn_guard) = spawn_coturn(turn_port, turn_secret) else {
        eprintln!("SKIP: /opt/homebrew/bin/turnserver not installed on host");
        return;
    };
    let (_api_guard, info) = spawn_control_plane(turn_secret, &turn_url);
    let client = ControlPlaneClient::new(&info.api_base_url).expect("client");

    let host_mgr = Arc::new(DeviceIdentityManager::new(InMemoryKeyStore::new()));
    let viewer_mgr = Arc::new(DeviceIdentityManager::new(InMemoryKeyStore::new()));
    let host_reg = client
        .register_device("host-access-token", &host_mgr, dev_meta("E2E-Host"))
        .await
        .expect("host register");
    let viewer_reg = client
        .register_device("viewer-access-token", &viewer_mgr, dev_meta("E2E-Viewer"))
        .await
        .expect("viewer register");

    let host_ws = SignalingClient::connect(&info.ws_url, Arc::clone(&host_mgr), false)
        .await
        .expect("host ws");
    let viewer_ws = SignalingClient::connect(&info.ws_url, Arc::clone(&viewer_mgr), false)
        .await
        .expect("viewer ws");

    // 1. View-only session (control: false) to prove input denial + TURN relay + HW VideoToolbox
    let req_view = client
        .create_connection_request(
            "viewer-access-token",
            &viewer_reg.device_uuid,
            &host_reg.public_device_id,
            RequestedCapabilities::view_only(),
        )
        .await
        .expect("create view-only request");
    let approved_view = client
        .respond_connection_request(
            "host-access-token",
            &req_view.id,
            true,
            Some(RequestedCapabilities::view_only()),
        )
        .await
        .expect("approve view-only");
    let session = approved_view.session.expect("authorized session");

    let host_turn = client
        .fetch_turn_credentials(
            "host-access-token",
            &session.id,
            Some(&host_reg.device_uuid),
        )
        .await
        .expect("host turn creds");
    let viewer_turn = client
        .fetch_turn_credentials(
            "viewer-access-token",
            &session.id,
            Some(&viewer_reg.device_uuid),
        )
        .await
        .expect("viewer turn creds");

    let viewer_pc = Arc::new(
        WebRtcTransportSession::new(WebRtcSessionConfig {
            session_id: session.id.clone(),
            is_offerer: true,
            peer_public_key_b64: host_reg.public_key_b64.clone(),
            turn_credentials: viewer_turn,
            ice_policy: IceTransportPolicyMode::RelayOnly,
            permissions: RequestedCapabilities::view_only(),
            host_approved: true,
            target_fps: 30,
        })
        .await
        .expect("viewer pc"),
    );
    let host_pc = Arc::new(
        WebRtcTransportSession::new(WebRtcSessionConfig {
            session_id: session.id.clone(),
            is_offerer: false,
            peer_public_key_b64: viewer_reg.public_key_b64.clone(),
            turn_credentials: host_turn,
            ice_policy: IceTransportPolicyMode::RelayOnly,
            permissions: RequestedCapabilities::view_only(),
            host_approved: true,
            target_fps: 30,
        })
        .await
        .expect("host pc"),
    );

    // Relay-mode SDP exchange through REAL NestJS /v1/ws signaling gateway + ADR-007 attestation
    let offer_sdp = viewer_pc.create_offer_sdp().await.expect("offer");
    let offer_att = viewer_ws
        .send_attested_sdp(
            &session.id,
            SignalingSessionRole::Viewer,
            true,
            &offer_sdp,
            &viewer_mgr,
        )
        .await
        .expect("send offer");

    // Verify ADR-007 rejects a 1-character tampered SDP fingerprint BEFORE set_remote_description!
    let tampered = mutate_sdp_fp_one_char(&offer_sdp);
    assert!(matches!(
        host_pc
            .apply_remote_offer_and_create_answer(&tampered, &offer_att)
            .await,
        Err(CoreError::CryptoFailure(_))
    ));

    // Receive valid offer on host_ws
    let mut rx_offer = None;
    for _ in 0..8 {
        if let Some(SignalingEvent::IncomingSdp(s)) =
            host_ws.next_event_timeout(Duration::from_secs(2)).await
        {
            if s.is_offer {
                rx_offer = Some(s);
                break;
            }
        }
    }
    let rx_offer = rx_offer.expect("host received attested offer");
    let answer_sdp = host_pc
        .apply_remote_offer_and_create_answer(&rx_offer.sdp, &rx_offer.attestation)
        .await
        .expect("host answer");
    host_ws
        .send_attested_sdp(
            &session.id,
            SignalingSessionRole::Host,
            false,
            &answer_sdp,
            &host_mgr,
        )
        .await
        .expect("send answer");

    let mut rx_answer = None;
    for _ in 0..8 {
        if let Some(SignalingEvent::IncomingSdp(s)) =
            viewer_ws.next_event_timeout(Duration::from_secs(2)).await
        {
            if !s.is_offer {
                rx_answer = Some(s);
                break;
            }
        }
    }
    let rx_answer = rx_answer.expect("viewer received attested answer");
    viewer_pc
        .apply_remote_answer(&rx_answer.sdp, &rx_answer.attestation)
        .await
        .expect("viewer apply answer");

    // Pump ICE candidates bidirectionally
    let v_ice_tx = Arc::clone(&viewer_pc);
    let h_ice_rx = Arc::clone(&host_pc);
    let ice_a = tokio::spawn(async move {
        while let Some(c) = v_ice_tx
            .next_local_ice_candidate(Duration::from_secs(4))
            .await
        {
            let _ = h_ice_rx
                .add_ice_candidate(&c.candidate, c.sdp_mid, c.sdp_mline_index)
                .await;
        }
    });
    let h_ice_tx = Arc::clone(&host_pc);
    let v_ice_rx = Arc::clone(&viewer_pc);
    let ice_b = tokio::spawn(async move {
        while let Some(c) = h_ice_tx
            .next_local_ice_candidate(Duration::from_secs(4))
            .await
        {
            let _ = v_ice_rx
                .add_ice_candidate(&c.candidate, c.sdp_mid, c.sdp_mline_index)
                .await;
        }
    });

    viewer_pc
        .wait_connected(Duration::from_secs(12))
        .await
        .expect("viewer TURN connected");
    host_pc
        .wait_connected(Duration::from_secs(12))
        .await
        .expect("host TURN connected");
    viewer_pc
        .wait_all_channels_open(Duration::from_secs(10))
        .await
        .expect("viewer 5 DCs");
    host_pc
        .wait_all_channels_open(Duration::from_secs(10))
        .await
        .expect("host 5 DCs");
    ice_a.abort();
    ice_b.abort();

    let v_stats = viewer_pc.stats().await;
    assert_eq!(v_stats.data_channels_open, 5);
    assert_eq!(
        v_stats.local_candidate_type.as_deref(),
        Some("relay"),
        "Forced RelayOnly mode must negotiate Coturn TURN relay candidate"
    );
    assert_eq!(v_stats.visual_sas, host_pc.stats().await.visual_sas);

    // 2. Permission-gated input test: blocked when control == false
    let unauthorized_key = serde_json::to_vec(&RemoteInputEvent::Keyboard(KeyboardEvent {
        code: "KeyA".to_string(),
        pressed: true,
        ctrl: false,
        alt: false,
        shift: false,
        meta: false,
    }))
    .unwrap();
    viewer_pc
        .send_channel_message(ChannelKind::InputReliable, Bytes::from(unauthorized_key))
        .await
        .expect("send input");
    tokio::time::sleep(Duration::from_millis(120)).await;
    assert!(
        host_pc.stats().await.unauthorized_input_drops >= 1,
        "Host must drop input on view-only session"
    );

    // 3. 256 KiB chunked file transfer + concurrent telemetry check
    let file_payload: Vec<u8> = (0..(256 * 1024)).map(|i| (i * 31 % 251) as u8).collect();
    let expected_hash = Sha256::digest(&file_payload);
    let expected_chunks = BulkChunkFrame::split_payload(99, &file_payload).len();
    viewer_pc
        .send_bulk_file(99, &file_payload)
        .await
        .expect("send 256 KiB file");
    viewer_pc
        .send_channel_message(ChannelKind::Telemetry, Bytes::from_static(b"PING:1"))
        .await
        .expect("send telemetry");

    let mut chunks = Vec::new();
    let mut saw_telemetry = false;
    let recv_deadline = tokio::time::Instant::now() + Duration::from_secs(10);
    while tokio::time::Instant::now() < recv_deadline {
        if let Some(msg) = host_pc
            .recv_channel_message(Duration::from_millis(200))
            .await
        {
            match msg.channel {
                ChannelKind::FileTransfer => {
                    if let Some(c) = BulkChunkFrame::decode(&msg.payload) {
                        chunks.push(c);
                    }
                }
                ChannelKind::Telemetry => {
                    saw_telemetry = true;
                }
                _ => {}
            }
            if chunks.len() == expected_chunks && saw_telemetry {
                break;
            }
        }
    }
    assert!(saw_telemetry, "Telemetry must arrive cleanly");
    let reassembled = reassemble_bulk_chunks(&chunks).expect("reassemble 256 KiB");
    assert_eq!(Sha256::digest(&reassembled), expected_hash);

    // 4. Real Apple Silicon Hardware VideoToolbox H.264 1080p -> WebRTC TURN Relay -> HW Decode
    #[cfg(target_os = "macos")]
    {
        use remotex_capture::{CapturedFrame, ColorSpace, PixelFormat};
        use remotex_native_macos::{MacOsVideoToolboxDecoder, MacOsVideoToolboxEncoder};
        use remotex_video::{
            EncodedPacket, EncoderConfig, H264PacketFormat, VideoDecoder, VideoEncoder,
        };

        let width = 1920u32;
        let height = 1080u32;
        let mut enc = MacOsVideoToolboxEncoder::new(&EncoderConfig::new_1080p(30, 2_500_000))
            .expect("hw vt encoder");
        let mut dec = MacOsVideoToolboxDecoder::new().expect("hw vt decoder");
        assert!(enc.backend_info().hardware_accelerated);

        let host_tx = Arc::clone(&host_pc);
        let viewer_rx = Arc::clone(&viewer_pc);
        let rx_task = tokio::spawn(async move {
            let mut decoded = 0usize;
            let mut dec_lat_sum = 0u64;
            let deadline = tokio::time::Instant::now() + Duration::from_secs(10);
            while tokio::time::Instant::now() < deadline {
                let Some((au, _)) = viewer_rx
                    .recv_video_access_unit(Duration::from_millis(400))
                    .await
                else {
                    if decoded >= 25 {
                        break;
                    }
                    continue;
                };
                let pkt = EncodedPacket {
                    data: au,
                    format: H264PacketFormat::AnnexB,
                    is_keyframe: false,
                    timestamp_us: 0,
                    sequence: 0,
                    sps: None,
                    pps: None,
                    encode_latency_us: 0,
                    hardware_accelerated: false,
                };
                if let Ok(Some(frame)) = dec.decode(&pkt) {
                    assert_eq!(frame.width, width);
                    assert_eq!(frame.height, height);
                    decoded += 1;
                    dec_lat_sum += frame.decode_latency_us;
                }
            }
            (
                decoded,
                dec_lat_sum,
                dec.backend_info().hardware_accelerated,
            )
        });

        let y_size = (width * height) as usize;
        let mut nv12 = vec![128u8; y_size + y_size / 2];
        let mut enc_lat_sum = 0u64;
        for idx in 0..30u64 {
            let bar = ((idx * 32) as usize) % (height as usize);
            nv12[..y_size].fill(28);
            for r in bar..(bar + 20).min(height as usize) {
                let start = r * width as usize;
                nv12[start..start + width as usize].fill(215);
            }
            let frame = CapturedFrame {
                display_id: 0,
                width,
                height,
                pixel_format: PixelFormat::Nv12,
                color_space: ColorSpace::Bt709,
                stride_y_or_bgra: width as usize,
                stride_uv: width as usize,
                data: nv12.clone(),
                timestamp_us: idx * 33_333,
                sequence: idx,
                rotation_degrees: 0,
                capture_latency_us: 0,
            };
            if let Some(pkt) = enc.encode(&frame).expect("encode") {
                enc_lat_sum += pkt.encode_latency_us;
                host_tx.send_video_packet(&pkt).await.expect("rtp send");
            }
            tokio::time::sleep(Duration::from_millis(20)).await;
        }

        let (decoded_count, dec_lat_sum, dec_hw) = rx_task.await.expect("rx task");
        let avg_enc_ms = (enc_lat_sum as f64 / 30.0) / 1000.0;
        let avg_dec_ms = if decoded_count > 0 {
            (dec_lat_sum as f64 / decoded_count as f64) / 1000.0
        } else {
            0.0
        };
        println!(
            "E2E_TURN_HW_VT_METRICS decoded={decoded_count}/30 enc_hw={} dec_hw={dec_hw} avg_enc_ms={avg_enc_ms:.2} avg_dec_ms={avg_dec_ms:.2} local_cand={:?} sas={:?}",
            enc.backend_info().hardware_accelerated,
            v_stats.local_candidate_type,
            v_stats.visual_sas
        );
        assert!(
            decoded_count >= 20,
            "Expected >=20 HW decoded 1080p frames over TURN, got {decoded_count}"
        );
        assert!(dec_hw, "Expected Apple Silicon HW H.264 decoder");
    }

    // 5. Authorized remote input + emergency stop stuck-key auto-release
    host_pc.set_control_permission(true).await;
    let rec = RecordingInput::default();
    let mut gate = AuthorizedInputGate::new(rec.clone());
    gate.authorize_session(true, true);

    for ev in [
        RemoteInputEvent::Keyboard(KeyboardEvent {
            code: "ShiftLeft".to_string(),
            pressed: true,
            ctrl: false,
            alt: false,
            shift: true,
            meta: false,
        }),
        RemoteInputEvent::Pointer(NormalizedPointerEvent {
            display_id: 0,
            nx: 0.4,
            ny: 0.6,
            button: Some(MouseButton::Left),
            pressed: Some(true),
        }),
    ] {
        let json = serde_json::to_vec(&ev).unwrap();
        viewer_pc
            .send_channel_message(ChannelKind::InputReliable, Bytes::from(json))
            .await
            .expect("send authorized input");
    }

    let mut delivered = 0usize;
    for _ in 0..6 {
        if let Ok(true) = remotex_transport::NativeSessionPipeline::pump_one_input_event(
            &host_pc,
            &mut gate,
            Duration::from_millis(500),
        )
        .await
        {
            delivered += 1;
            if delivered == 2 {
                break;
            }
        }
    }
    assert_eq!(delivered, 2);
    assert_eq!(gate.held_key_count(), 1);
    assert_eq!(gate.held_button_count(), 1);

    gate.trigger_emergency_stop().expect("emergency stop");
    assert_eq!(gate.held_key_count(), 0);
    assert_eq!(gate.held_button_count(), 0);
    assert_eq!(*rec.releases.lock().unwrap(), 1);

    // 6. ICE restart offer check
    let restart_sdp = viewer_pc
        .restart_ice_offer_sdp()
        .await
        .expect("ice restart");
    assert!(restart_sdp.contains("a=ice-ufrag:"));
    assert_eq!(viewer_pc.stats().await.ice_restarts, 1);

    let _ = viewer_pc.close().await;
    let _ = host_pc.close().await;
    viewer_ws.close();
    host_ws.close();
}

#[tokio::test]
async fn direct_p2p_session_negotiates_host_candidate_and_all_five_datachannels() {
    let (_api_guard, info) = spawn_control_plane(
        "remotex-e2e-p2p-secret",
        "turn:127.0.0.1:3478?transport=udp",
    );
    let client = ControlPlaneClient::new(&info.api_base_url).expect("client");

    let host_mgr = Arc::new(DeviceIdentityManager::new(InMemoryKeyStore::new()));
    let viewer_mgr = Arc::new(DeviceIdentityManager::new(InMemoryKeyStore::new()));
    let host_reg = client
        .register_device("host-access-token", &host_mgr, dev_meta("P2P-Host"))
        .await
        .expect("host register");
    let viewer_reg = client
        .register_device("viewer-access-token", &viewer_mgr, dev_meta("P2P-Viewer"))
        .await
        .expect("viewer register");

    let host_ws = SignalingClient::connect(&info.ws_url, Arc::clone(&host_mgr), false)
        .await
        .expect("host ws");
    let viewer_ws = SignalingClient::connect(&info.ws_url, Arc::clone(&viewer_mgr), false)
        .await
        .expect("viewer ws");

    let req = client
        .create_connection_request(
            "viewer-access-token",
            &viewer_reg.device_uuid,
            &host_reg.public_device_id,
            RequestedCapabilities::view_only(),
        )
        .await
        .expect("create request");
    let approved = client
        .respond_connection_request(
            "host-access-token",
            &req.id,
            true,
            Some(RequestedCapabilities::view_only()),
        )
        .await
        .expect("approve");
    let session = approved.session.expect("session");

    let empty_ice = remotex_transport::TurnCredentialsBundle {
        ice_servers: Vec::new(),
        expires_at_unix: 0,
        ttl_seconds: 0,
    };

    let viewer_pc = Arc::new(
        WebRtcTransportSession::new(WebRtcSessionConfig {
            session_id: session.id.clone(),
            is_offerer: true,
            peer_public_key_b64: host_reg.public_key_b64.clone(),
            turn_credentials: empty_ice.clone(),
            ice_policy: IceTransportPolicyMode::All,
            permissions: RequestedCapabilities::view_only(),
            host_approved: true,
            target_fps: 30,
        })
        .await
        .expect("viewer p2p pc"),
    );
    let host_pc = Arc::new(
        WebRtcTransportSession::new(WebRtcSessionConfig {
            session_id: session.id.clone(),
            is_offerer: false,
            peer_public_key_b64: viewer_reg.public_key_b64.clone(),
            turn_credentials: empty_ice,
            ice_policy: IceTransportPolicyMode::All,
            permissions: RequestedCapabilities::view_only(),
            host_approved: true,
            target_fps: 30,
        })
        .await
        .expect("host p2p pc"),
    );

    let offer_sdp = viewer_pc.create_offer_sdp().await.expect("offer");
    viewer_ws
        .send_attested_sdp(
            &session.id,
            SignalingSessionRole::Viewer,
            true,
            &offer_sdp,
            &viewer_mgr,
        )
        .await
        .expect("send offer");

    let mut rx_offer = None;
    for _ in 0..8 {
        if let Some(SignalingEvent::IncomingSdp(s)) =
            host_ws.next_event_timeout(Duration::from_secs(2)).await
        {
            if s.is_offer {
                rx_offer = Some(s);
                break;
            }
        }
    }
    let rx_offer = rx_offer.expect("host got offer");
    let answer_sdp = host_pc
        .apply_remote_offer_and_create_answer(&rx_offer.sdp, &rx_offer.attestation)
        .await
        .expect("answer");
    host_ws
        .send_attested_sdp(
            &session.id,
            SignalingSessionRole::Host,
            false,
            &answer_sdp,
            &host_mgr,
        )
        .await
        .expect("send answer");

    let mut rx_answer = None;
    for _ in 0..8 {
        if let Some(SignalingEvent::IncomingSdp(s)) =
            viewer_ws.next_event_timeout(Duration::from_secs(2)).await
        {
            if !s.is_offer {
                rx_answer = Some(s);
                break;
            }
        }
    }
    let rx_answer = rx_answer.expect("viewer got answer");
    viewer_pc
        .apply_remote_answer(&rx_answer.sdp, &rx_answer.attestation)
        .await
        .expect("apply answer");

    let v_ice_tx = Arc::clone(&viewer_pc);
    let h_ice_rx = Arc::clone(&host_pc);
    let ice_a = tokio::spawn(async move {
        while let Some(c) = v_ice_tx
            .next_local_ice_candidate(Duration::from_secs(4))
            .await
        {
            let _ = h_ice_rx
                .add_ice_candidate(&c.candidate, c.sdp_mid, c.sdp_mline_index)
                .await;
        }
    });
    let h_ice_tx = Arc::clone(&host_pc);
    let v_ice_rx = Arc::clone(&viewer_pc);
    let ice_b = tokio::spawn(async move {
        while let Some(c) = h_ice_tx
            .next_local_ice_candidate(Duration::from_secs(4))
            .await
        {
            let _ = v_ice_rx
                .add_ice_candidate(&c.candidate, c.sdp_mid, c.sdp_mline_index)
                .await;
        }
    });

    viewer_pc
        .wait_connected(Duration::from_secs(10))
        .await
        .expect("p2p viewer connected");
    host_pc
        .wait_connected(Duration::from_secs(10))
        .await
        .expect("p2p host connected");
    viewer_pc
        .wait_all_channels_open(Duration::from_secs(10))
        .await
        .expect("p2p viewer 5 DCs");
    host_pc
        .wait_all_channels_open(Duration::from_secs(10))
        .await
        .expect("p2p host 5 DCs");
    ice_a.abort();
    ice_b.abort();

    let v_stats = viewer_pc.stats().await;
    let h_stats = host_pc.stats().await;
    println!(
        "E2E_P2P_METRICS local_cand={:?} remote_cand={:?} dcs={}/5 sas={:?}",
        v_stats.local_candidate_type,
        v_stats.remote_candidate_type,
        v_stats.data_channels_open,
        v_stats.visual_sas
    );
    assert_eq!(v_stats.data_channels_open, 5);
    assert_eq!(v_stats.visual_sas, h_stats.visual_sas);
    assert!(
        matches!(
            v_stats.local_candidate_type.as_deref(),
            Some("host") | Some("prflx")
        ),
        "Expected direct P2P host/prflx candidate, got {:?}",
        v_stats.local_candidate_type
    );

    let _ = viewer_pc.close().await;
    let _ = host_pc.close().await;
    viewer_ws.close();
    host_ws.close();
}

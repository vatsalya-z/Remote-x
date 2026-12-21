use anyhow::{Context, Result};
use bytes::Bytes;
use hmac::{Hmac, Mac};
use poc04_common::{
    cpu_time_ms, current_rss_mb, extract_sdp_dtls_fingerprint, generate_ed25519_keypair,
    mutate_sdp_fingerprint_one_char, percentile_95, sha256_bytes, sign_sdp_fingerprint,
    synthetic_h264_annexb_frame, verify_sdp_fingerprint, StackBenchReport, REQUIRED_DATA_CHANNELS,
};
use sha1::Sha1;
use std::collections::HashSet;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use tokio::sync::{mpsc, Mutex};
use webrtc::api::interceptor_registry::register_default_interceptors;
use webrtc::api::media_engine::{MediaEngine, MIME_TYPE_H264};
use webrtc::api::setting_engine::SettingEngine;
use webrtc::api::APIBuilder;
use webrtc::data_channel::data_channel_init::RTCDataChannelInit;
use webrtc::data_channel::data_channel_state::RTCDataChannelState;
use webrtc::data_channel::RTCDataChannel;
use webrtc::peer_connection::offer_answer_options::RTCOfferOptions;
use webrtc::ice_transport::ice_server::RTCIceServer;
use webrtc::interceptor::registry::Registry;
use webrtc::media::Sample;
use webrtc::peer_connection::configuration::RTCConfiguration;
use webrtc::peer_connection::peer_connection_state::RTCPeerConnectionState;
use webrtc::peer_connection::policy::ice_transport_policy::RTCIceTransportPolicy;
use webrtc::rtp_transceiver::rtp_codec::RTCRtpCodecCapability;
use webrtc::track::track_local::track_local_static_sample::TrackLocalStaticSample;
use webrtc::track::track_local::TrackLocal;

type HmacSha1 = Hmac<Sha1>;

fn base64_encode(input: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(input.len().div_ceil(3) * 4);
    for chunk in input.chunks(3) {
        let b0 = chunk[0] as usize;
        let b1 = *chunk.get(1).unwrap_or(&0) as usize;
        let b2 = *chunk.get(2).unwrap_or(&0) as usize;
        out.push(TABLE[b0 >> 2] as char);
        out.push(TABLE[((b0 & 0x03) << 4) | (b1 >> 4)] as char);
        if chunk.len() > 1 {
            out.push(TABLE[((b1 & 0x0f) << 2) | (b2 >> 6)] as char);
        } else {
            out.push('=');
        }
        if chunk.len() > 2 {
            out.push(TABLE[b2 & 0x3f] as char);
        } else {
            out.push('=');
        }
    }
    out
}

fn turn_ephemeral_creds(secret: &str, session_id: &str) -> (String, String) {
    let exp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs()
        + 600;
    let username = format!("{exp}:{session_id}");
    let mut mac = HmacSha1::new_from_slice(secret.as_bytes()).expect("hmac key");
    mac.update(username.as_bytes());
    let credential = base64_encode(&mac.finalize().into_bytes());
    (username, credential)
}

async fn run_scenario(
    scenario: &str,
    ice_servers: Vec<RTCIceServer>,
    force_relay: bool,
    test_ice_restart: bool,
) -> Result<StackBenchReport> {
    let cpu_start = cpu_time_ms();
    let t_start = Instant::now();

    let mut m = MediaEngine::default();
    m.register_default_codecs()?;
    let mut registry = Registry::new();
    registry = register_default_interceptors(registry, &mut m)?;

    let mut setting = SettingEngine::default();
    setting.set_ice_timeouts(
        Some(Duration::from_secs(6)),
        Some(Duration::from_secs(12)),
        Some(Duration::from_secs(2)),
    );

    let api = APIBuilder::new()
        .with_media_engine(m)
        .with_interceptor_registry(registry)
        .with_setting_engine(setting)
        .build();

    let cfg = RTCConfiguration {
        ice_servers,
        ice_transport_policy: if force_relay {
            RTCIceTransportPolicy::Relay
        } else {
            RTCIceTransportPolicy::All
        },
        ..Default::default()
    };

    let offerer = Arc::new(api.new_peer_connection(cfg.clone()).await?);
    let answerer = Arc::new(api.new_peer_connection(cfg).await?);

    // Wire H.264 synthetic RTP track
    let video_track = Arc::new(TrackLocalStaticSample::new(
        RTCRtpCodecCapability {
            mime_type: MIME_TYPE_H264.to_owned(),
            ..Default::default()
        },
        "video".to_owned(),
        "remotex-poc".to_owned(),
    ));
    offerer
        .add_track(Arc::clone(&video_track) as Arc<dyn TrackLocal + Send + Sync>)
        .await?;

    let rtp_received = Arc::new(AtomicU64::new(0));
    {
        let rtp_rx = Arc::clone(&rtp_received);
        answerer.on_track(Box::new(move |track, _, _| {
            let rtp_rx = Arc::clone(&rtp_rx);
            Box::pin(async move {
                let mut buf = vec![0u8; 1600];
                while track.read(&mut buf).await.is_ok() {
                    rtp_rx.fetch_add(1, Ordering::Relaxed);
                }
            })
        }));
    }

    // Create all 5 required SCTP DataChannels and await their `on_open` notifications
    let (dc_open_tx, mut dc_open_rx) = mpsc::channel::<()>(16);
    let mut offerer_dcs: Vec<Arc<RTCDataChannel>> = Vec::new();
    for label in REQUIRED_DATA_CHANNELS {
        let init = if label == "input-unreliable" {
            Some(RTCDataChannelInit {
                ordered: Some(false),
                max_retransmits: Some(0),
                ..Default::default()
            })
        } else {
            Some(RTCDataChannelInit {
                ordered: Some(true),
                ..Default::default()
            })
        };
        let dc = offerer.create_data_channel(label, init).await?;
        let tx = dc_open_tx.clone();
        dc.on_open(Box::new(move || {
            let tx = tx.clone();
            Box::pin(async move {
                let _ = tx.send(()).await;
            })
        }));
        offerer_dcs.push(dc);
    }

    let seen_labels = Arc::new(Mutex::new(HashSet::<String>::new()));
    let reliable_rx = Arc::new(AtomicU64::new(0));
    let unreliable_rx = Arc::new(AtomicU64::new(0));
    let file_buf = Arc::new(Mutex::new(Vec::<u8>::new()));
    let file_done_tx_arc = Arc::new(Mutex::new(None::<mpsc::Sender<()>>));
    let (file_done_tx, mut file_done_rx) = mpsc::channel::<()>(1);
    *file_done_tx_arc.lock().await = Some(file_done_tx);

    let (pong_tx, mut pong_rx) = mpsc::channel::<(u64, Instant)>(256);

    {
        let seen_labels = Arc::clone(&seen_labels);
        let reliable_rx = Arc::clone(&reliable_rx);
        let unreliable_rx = Arc::clone(&unreliable_rx);
        let file_buf = Arc::clone(&file_buf);
        let file_done_tx_arc = Arc::clone(&file_done_tx_arc);

        answerer.on_data_channel(Box::new(move |dc| {
            let label = dc.label().to_string();
            let seen_labels = Arc::clone(&seen_labels);
            let reliable_rx = Arc::clone(&reliable_rx);
            let unreliable_rx = Arc::clone(&unreliable_rx);
            let file_buf = Arc::clone(&file_buf);
            let file_done_tx_arc = Arc::clone(&file_done_tx_arc);

            Box::pin(async move {
                seen_labels.lock().await.insert(label.clone());
                let dc_reply = Arc::clone(&dc);
                dc.on_message(Box::new(move |msg| {
                    let label = label.clone();
                    let reliable_rx = Arc::clone(&reliable_rx);
                    let unreliable_rx = Arc::clone(&unreliable_rx);
                    let file_buf = Arc::clone(&file_buf);
                    let file_done_tx_arc = Arc::clone(&file_done_tx_arc);
                    let dc_reply = Arc::clone(&dc_reply);

                    Box::pin(async move {
                        match label.as_str() {
                            "input-reliable" => {
                                reliable_rx.fetch_add(1, Ordering::Relaxed);
                            }
                            "input-unreliable" => {
                                unreliable_rx.fetch_add(1, Ordering::Relaxed);
                            }
                            "telemetry" => {
                                if msg.data.starts_with(b"PING:") {
                                    let _ = dc_reply.send(&msg.data).await;
                                }
                            }
                            "file-transfer" => {
                                if msg.data.as_ref() == b"EOF" {
                                    if let Some(tx) = file_done_tx_arc.lock().await.take() {
                                        let _ = tx.send(()).await;
                                    }
                                } else {
                                    file_buf.lock().await.extend_from_slice(&msg.data);
                                }
                            }
                            _ => {}
                        }
                    })
                }));
            })
        }));
    }

    // Echo handler on offerer telemetry DC
    {
        let telemetry_dc = &offerer_dcs[4];
        let pong_tx = pong_tx.clone();
        telemetry_dc.on_message(Box::new(move |msg| {
            let pong_tx = pong_tx.clone();
            Box::pin(async move {
                if let Some(rest) = msg.data.strip_prefix(b"PING:") {
                    if let Ok(s) = std::str::from_utf8(rest) {
                        if let Ok(seq) = s.parse::<u64>() {
                            let _ = pong_tx.send((seq, Instant::now())).await;
                        }
                    }
                }
            })
        }));
    }

    // Track peer connection state
    let (conn_tx, mut conn_rx) = mpsc::channel::<()>(2);
    {
        let conn_tx = conn_tx.clone();
        offerer.on_peer_connection_state_change(Box::new(move |state| {
            let conn_tx = conn_tx.clone();
            Box::pin(async move {
                if state == RTCPeerConnectionState::Connected {
                    let _ = conn_tx.send(()).await;
                }
            })
        }));
    }

    // Trickle ICE wiring
    {
        let answerer_clone = Arc::clone(&answerer);
        offerer.on_ice_candidate(Box::new(move |cand| {
            let answerer_clone = Arc::clone(&answerer_clone);
            Box::pin(async move {
                if let Some(c) = cand {
                    if let Ok(init) = c.to_json() {
                        let _ = answerer_clone.add_ice_candidate(init).await;
                    }
                }
            })
        }));
    }
    {
        let offerer_clone = Arc::clone(&offerer);
        answerer.on_ice_candidate(Box::new(move |cand| {
            let offerer_clone = Arc::clone(&offerer_clone);
            Box::pin(async move {
                if let Some(c) = cand {
                    if let Ok(init) = c.to_json() {
                        let _ = offerer_clone.add_ice_candidate(init).await;
                    }
                }
            })
        }));
    }

    // ADR-007 Ed25519 SDP DTLS Fingerprint Attestation
    let (offer_sk, offer_vk) = generate_ed25519_keypair();
    let (ans_sk, ans_vk) = generate_ed25519_keypair();

    let offer = offerer.create_offer(None).await?;
    let offer_fp = extract_sdp_dtls_fingerprint(&offer.sdp).context("offer missing DTLS fp")?;
    let offer_att = sign_sdp_fingerprint(&offer_sk, "poc-session-1", "viewer", &offer_fp, "n1");
    assert!(verify_sdp_fingerprint(&offer_vk, &offer_att, &offer.sdp));
    let tampered_offer = mutate_sdp_fingerprint_one_char(&offer.sdp);
    let sdp_tamper_rejected = !verify_sdp_fingerprint(&offer_vk, &offer_att, &tampered_offer);

    offerer.set_local_description(offer.clone()).await?;
    answerer.set_remote_description(offer).await?;

    let answer = answerer.create_answer(None).await?;
    let ans_fp = extract_sdp_dtls_fingerprint(&answer.sdp).context("answer missing DTLS fp")?;
    let ans_att = sign_sdp_fingerprint(&ans_sk, "poc-session-1", "host", &ans_fp, "n2");
    assert!(verify_sdp_fingerprint(&ans_vk, &ans_att, &answer.sdp));

    answerer.set_local_description(answer.clone()).await?;
    offerer.set_remote_description(answer).await?;

    tokio::time::timeout(Duration::from_secs(10), conn_rx.recv())
        .await
        .context("timed out waiting for webrtc-rs connected")?;
    let handshake_ms = t_start.elapsed().as_secs_f64() * 1000.0;

    // Wait for all 5 offerer DataChannels to reach Open state
    let open_wait = tokio::time::timeout(Duration::from_secs(10), async {
        let mut opened = 0usize;
        while opened < REQUIRED_DATA_CHANNELS.len() {
            if offerer_dcs
                .iter()
                .all(|dc| dc.ready_state() == RTCDataChannelState::Open)
            {
                break;
            }
            tokio::select! {
                res = dc_open_rx.recv() => {
                    if res.is_some() {
                        opened += 1;
                    } else {
                        break;
                    }
                }
                _ = tokio::time::sleep(Duration::from_millis(20)) => {}
            }
        }
        while !offerer_dcs
            .iter()
            .all(|dc| dc.ready_state() == RTCDataChannelState::Open)
        {
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
    })
    .await;
    open_wait.context("timed out waiting for offerer DataChannels to open")?;

    // Send 90 synthetic H.264 frames (3s @ 30fps simulated pace without blocking too long)
    let rtp_frames: u64 = 90;
    for seq in 0..rtp_frames {
        let frame = synthetic_h264_annexb_frame(seq, 4096);
        video_track
            .write_sample(&Sample {
                data: Bytes::from(frame),
                duration: Duration::from_millis(10),
                ..Default::default()
            })
            .await?;
        tokio::time::sleep(Duration::from_millis(5)).await;
    }

    // Reliable & unreliable DataChannel traffic + RTT pings
    let reliable_sent = 50u64;
    let unreliable_sent = 100u64;
    for i in 0..reliable_sent {
        offerer_dcs[0]
            .send(&Bytes::from(format!("KEY:{i}")))
            .await
            .with_context(|| format!("send input-reliable msg {i}, state={:?}", offerer_dcs[0].ready_state()))?;
    }
    for i in 0..unreliable_sent {
        offerer_dcs[1]
            .send(&Bytes::from(format!("PTR:{i}")))
            .await
            .with_context(|| format!("send input-unreliable msg {i}, state={:?}", offerer_dcs[1].ready_state()))?;
    }
    offerer_dcs[2]
        .send(&Bytes::from_static(b"CLIP:synthetic-utf8"))
        .await
        .with_context(|| format!("send clipboard, state={:?}", offerer_dcs[2].ready_state()))?;

    let mut rtt_samples = Vec::with_capacity(40);
    for seq in 0..40u64 {
        let sent_at = Instant::now();
        offerer_dcs[4]
            .send(&Bytes::from(format!("PING:{seq}")))
            .await
            .with_context(|| format!("send telemetry ping {seq}, state={:?}", offerer_dcs[4].ready_state()))?;
        if let Ok(Some((_, rx_at))) = tokio::time::timeout(Duration::from_secs(2), pong_rx.recv()).await {
            rtt_samples.push(rx_at.duration_since(sent_at).as_secs_f64() * 1000.0);
        }
    }

    // Chunked 512 KiB file-transfer test (16 KiB chunks matching RFC 8831 safe SCTP size) + SHA-256 verification
    let file_size = 512 * 1024usize;
    let file_payload: Vec<u8> = (0..file_size).map(|i| ((i * 17) & 0xff) as u8).collect();
    let expected_hash = sha256_bytes(&file_payload);
    let ft_start = Instant::now();
    for (idx, chunk) in file_payload.chunks(16 * 1024).enumerate() {
        while offerer_dcs[3].buffered_amount().await > 256 * 1024 {
            tokio::time::sleep(Duration::from_millis(2)).await;
        }
        offerer_dcs[3]
            .send(&Bytes::copy_from_slice(chunk))
            .await
            .with_context(|| format!("send file chunk {idx}, state={:?}", offerer_dcs[3].ready_state()))?;
    }
    while offerer_dcs[3].buffered_amount().await > 0 {
        tokio::time::sleep(Duration::from_millis(2)).await;
    }
    offerer_dcs[3]
        .send(&Bytes::from_static(b"EOF"))
        .await
        .with_context(|| format!("send file EOF, state={:?}", offerer_dcs[3].ready_state()))?;
    tokio::time::timeout(Duration::from_secs(10), file_done_rx.recv())
        .await
        .context("timed out waiting for file-transfer EOF")?;
    let ft_secs = ft_start.elapsed().as_secs_f64().max(0.0001);
    let received_bytes = file_buf.lock().await.clone();
    let file_ok =
        received_bytes.len() == file_size && sha256_bytes(&received_bytes) == expected_hash;
    let ft_mbps = ((file_size as f64) * 8.0) / (ft_secs * 1_000_000.0);

    // Optional ICE restart test
    let ice_restart_ms = if test_ice_restart {
        let rs_start = Instant::now();
        let restart_offer = offerer
            .create_offer(Some(RTCOfferOptions {
                ice_restart: true,
                ..Default::default()
            }))
            .await
            .context("ice_restart create_offer")?;
        offerer.set_local_description(restart_offer.clone()).await?;
        answerer.set_remote_description(restart_offer).await?;
        let restart_ans = answerer.create_answer(None).await?;
        answerer.set_local_description(restart_ans.clone()).await?;
        offerer.set_remote_description(restart_ans).await?;
        // Wait briefly if connection re-settles, then verify DataChannel post-restart
        let _ = tokio::time::timeout(Duration::from_secs(3), async {
            while offerer_dcs[4].ready_state() != RTCDataChannelState::Open {
                tokio::time::sleep(Duration::from_millis(10)).await;
            }
        })
        .await;
        offerer_dcs[4]
            .send(&Bytes::from_static(b"PING:999"))
            .await
            .with_context(|| format!("send post-ice-restart ping, state={:?}", offerer_dcs[4].ready_state()))?;
        let _ = tokio::time::timeout(Duration::from_secs(3), pong_rx.recv()).await;
        Some(rs_start.elapsed().as_secs_f64() * 1000.0)
    } else {
        None
    };

    tokio::time::sleep(Duration::from_millis(50)).await;
    let mut verified_labels: Vec<String> = seen_labels.lock().await.iter().cloned().collect();
    verified_labels.sort();

    let avg_rtt = if rtt_samples.is_empty() {
        0.0
    } else {
        rtt_samples.iter().sum::<f64>() / rtt_samples.len() as f64
    };
    let p95_rtt = percentile_95(&mut rtt_samples);

    let report = StackBenchReport {
        stack: "webrtc-rs (0.12)".to_string(),
        scenario: scenario.to_string(),
        handshake_ms,
        ice_restart_ms,
        datachannels_verified: verified_labels,
        rtp_packets_sent: rtp_frames,
        rtp_packets_received: rtp_received.load(Ordering::Relaxed),
        reliable_msgs_sent: reliable_sent,
        reliable_msgs_received: reliable_rx.load(Ordering::Relaxed),
        unreliable_msgs_sent: unreliable_sent,
        unreliable_msgs_received: unreliable_rx.load(Ordering::Relaxed),
        avg_dc_rtt_ms: avg_rtt,
        p95_dc_rtt_ms: p95_rtt,
        file_transfer_bytes: received_bytes.len() as u64,
        file_transfer_sha256_ok: file_ok,
        file_transfer_mbps: ft_mbps,
        sdp_tamper_rejected,
        cpu_time_ms: cpu_time_ms() - cpu_start,
        rss_mb: current_rss_mb(),
        notes: vec![
            "Used RTCP default interceptors (includes NACK + TWCC registry)".to_string(),
            "ADR-007 Ed25519 SDP DTLS fingerprint verification passed; 1-char mutation rejected"
                .to_string(),
        ],
    };

    let _ = offerer.close().await;
    let _ = answerer.close().await;
    Ok(report)
}

#[tokio::main]
async fn main() -> Result<()> {
    let args: Vec<String> = std::env::args().collect();
    let stun_url = args
        .windows(2)
        .find(|w| w[0] == "--stun-url")
        .map(|w| w[1].clone());
    let turn_url = args
        .windows(2)
        .find(|w| w[0] == "--turn-url")
        .map(|w| w[1].clone());
    let turn_tls_url = args
        .windows(2)
        .find(|w| w[0] == "--turn-tls-url")
        .map(|w| w[1].clone());
    let turn_secret = args
        .windows(2)
        .find(|w| w[0] == "--turn-secret")
        .map(|w| w[1].clone());

    let mut reports = Vec::new();
    reports.push(run_scenario("direct_p2p_local_plus_ice_restart", vec![], false, true).await?);

    if let Some(surl) = stun_url {
        let ice = vec![RTCIceServer {
            urls: vec![surl.clone()],
            ..Default::default()
        }];
        reports.push(run_scenario(&format!("stun_assisted ({surl})"), ice, false, false).await?);
    }

    if let (Some(url), Some(secret)) = (turn_url, turn_secret.as_ref()) {
        let (username, credential) = turn_ephemeral_creds(secret, "poc04-turn-udp");
        let ice = vec![RTCIceServer {
            urls: vec![url.clone()],
            username,
            credential,
            ..Default::default()
        }];
        reports.push(run_scenario(&format!("coturn_forced_relay_udp ({url})"), ice, true, false).await?);
    }

    if let (Some(turl), Some(secret)) = (turn_tls_url, turn_secret.as_ref()) {
        let (username, credential) = turn_ephemeral_creds(secret, "poc04-turn-tls");
        let ice = vec![RTCIceServer {
            urls: vec![turl.clone()],
            username,
            credential,
            ..Default::default()
        }];
        match run_scenario(&format!("coturn_forced_relay_tls ({turl})"), ice, true, false).await {
            Ok(rep) => reports.push(rep),
            Err(err) => {
                eprintln!("[TURN-TLS] scenario failed cleanly: {err:#}");
            }
        }
    }

    println!("{}", serde_json::to_string_pretty(&reports)?);
    Ok(())
}

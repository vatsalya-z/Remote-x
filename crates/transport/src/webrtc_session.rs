//! Production `webrtc-rs` (`0.12.0`) transport implementation adhering to ADR-006
//! and ADR-007:
//! - Ephemeral STUN/TURN configuration (`All` or forced `Relay` policy)
//! - H.264 RTP video track (`TrackLocalStaticSample` + RFC 6184 depacketizer)
//! - All 5 mandatory DataChannels (`input-reliable`, `input-unreliable`, `clipboard`,
//!   `file-transfer`, `telemetry`)
//! - 16 KiB chunking + `buffered_amount()` backpressure via `PriorityChannelScheduler`
//! - Mandatory Ed25519 SDP DTLS fingerprint verification before `set_remote_description`
//! - Permission-gated input filtering (`unauthorized_input_drops`)
//! - ICE restart & recovery

use crate::control_api::{SessionPermissions, TurnCredentialsBundle};
use crate::qos::{
    BulkChunkFrame, ChannelKind, PriorityChannelScheduler, BULK_HIGH_WATERMARK_BYTES,
    MAX_SCTP_CHUNK_BYTES,
};
use crate::rtp_h264::H264RtpDepacketizer;
use async_trait::async_trait;
use bytes::Bytes;
use remotex_core::{CoreError, CoreResult};
use remotex_crypto::{
    compute_visual_sas, extract_sdp_dtls_fingerprint, verify_sdp_fingerprint,
    SdpFingerprintAttestation,
};
use remotex_device_identity::decode_public_key_b64;
use remotex_video::{EncodedPacket, H264PacketFormat};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};
use tokio::sync::{mpsc, Mutex, RwLock};
use webrtc::api::interceptor_registry::register_default_interceptors;
use webrtc::api::media_engine::{MediaEngine, MIME_TYPE_H264};
use webrtc::api::setting_engine::SettingEngine;
use webrtc::api::APIBuilder;
use webrtc::data_channel::data_channel_init::RTCDataChannelInit;
use webrtc::data_channel::RTCDataChannel;
use webrtc::ice_transport::ice_candidate::RTCIceCandidateInit;
use webrtc::ice_transport::ice_server::RTCIceServer;
use webrtc::interceptor::registry::Registry;
use webrtc::media::Sample;
use webrtc::peer_connection::configuration::RTCConfiguration;
use webrtc::peer_connection::offer_answer_options::RTCOfferOptions;
use webrtc::peer_connection::peer_connection_state::RTCPeerConnectionState;
use webrtc::peer_connection::policy::ice_transport_policy::RTCIceTransportPolicy;
use webrtc::peer_connection::sdp::session_description::RTCSessionDescription;
use webrtc::peer_connection::RTCPeerConnection;
use webrtc::rtp::packet::Packet as RtpPacket;
use webrtc::rtp_transceiver::rtp_codec::RTCRtpCodecCapability;
use webrtc::rtp_transceiver::rtp_transceiver_direction::RTCRtpTransceiverDirection;
use webrtc::rtp_transceiver::RTCRtpTransceiverInit;
use webrtc::track::track_local::track_local_static_sample::TrackLocalStaticSample;
use webrtc::track::track_local::TrackLocal;

pub struct DataChannelLabels;

impl DataChannelLabels {
    pub const ALL: [&'static str; 5] = [
        "input-reliable",
        "input-unreliable",
        "clipboard",
        "file-transfer",
        "telemetry",
    ];
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum IceTransportPolicyMode {
    #[default]
    All,
    RelayOnly,
}

#[derive(Debug, Clone)]
pub struct WebRtcSessionConfig {
    pub session_id: String,
    pub is_offerer: bool,
    pub peer_public_key_b64: String,
    pub turn_credentials: TurnCredentialsBundle,
    pub ice_policy: IceTransportPolicyMode,
    pub permissions: SessionPermissions,
    pub host_approved: bool,
    pub target_fps: u32,
}

#[derive(Debug, Clone)]
pub struct IncomingChannelMessage {
    pub channel: ChannelKind,
    pub payload: Bytes,
    pub received_at: Instant,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct TransportStats {
    pub connected: bool,
    pub local_candidate_type: Option<String>,
    pub remote_candidate_type: Option<String>,
    pub local_candidate_addr: Option<String>,
    pub remote_candidate_addr: Option<String>,
    pub rtt_ms: Option<f64>,
    pub jitter_ms: f64,
    pub rtp_packets_lost: u64,
    pub video_packets_sent: u64,
    pub video_bytes_sent: u64,
    pub video_bytes_received: u64,
    pub video_access_units_received: u64,
    pub rtp_packets_received: u64,
    pub data_channels_open: usize,
    pub unauthorized_input_drops: u64,
    pub ice_restarts: u64,
    pub visual_sas: Option<String>,
}

#[async_trait]
pub trait TransportSession: Send + Sync {
    async fn create_offer_sdp(&self) -> CoreResult<String>;
    async fn apply_remote_offer_and_create_answer(
        &self,
        offer_sdp: &str,
        attestation: &SdpFingerprintAttestation,
    ) -> CoreResult<String>;
    async fn apply_remote_answer(
        &self,
        answer_sdp: &str,
        attestation: &SdpFingerprintAttestation,
    ) -> CoreResult<()>;
    async fn add_ice_candidate(
        &self,
        candidate: &str,
        sdp_mid: Option<String>,
        mline_idx: Option<u16>,
    ) -> CoreResult<()>;
    async fn send_video_packet(&self, packet: &EncodedPacket) -> CoreResult<()>;
    async fn send_channel_message(&self, channel: ChannelKind, payload: Bytes) -> CoreResult<()>;
    async fn send_bulk_file(&self, transfer_id: u32, data: &[u8]) -> CoreResult<()>;
    async fn restart_ice_offer_sdp(&self) -> CoreResult<String>;
    async fn stats(&self) -> TransportStats;
    async fn close(&self) -> CoreResult<()>;
}

type VideoAuRx = Arc<Mutex<mpsc::Receiver<(Vec<u8>, Instant)>>>;

pub struct WebRtcTransportSession {
    session_id: String,
    is_offerer: bool,
    peer_public_key: [u8; 32],
    pc: Arc<RTCPeerConnection>,
    video_track: Arc<TrackLocalStaticSample>,
    channels: Arc<RwLock<HashMap<ChannelKind, Arc<RTCDataChannel>>>>,
    scheduler: Arc<Mutex<PriorityChannelScheduler>>,
    permissions: Arc<RwLock<SessionPermissions>>,
    host_approved: Arc<AtomicBool>,
    target_fps: u32,

    connected_flag: Arc<AtomicBool>,
    connected_notify: Arc<tokio::sync::Notify>,
    dcs_open_notify: Arc<tokio::sync::Notify>,
    ice_candidate_rx: Arc<Mutex<mpsc::Receiver<RTCIceCandidateInit>>>,
    video_au_rx: VideoAuRx,
    channel_msg_rx: Arc<Mutex<mpsc::Receiver<IncomingChannelMessage>>>,
    local_fp: Arc<RwLock<Option<String>>>,
    remote_fp: Arc<RwLock<Option<String>>>,
    local_cand_type: Arc<RwLock<Option<String>>>,
    remote_cand_type: Arc<RwLock<Option<String>>>,
    local_cand_addr: Arc<RwLock<Option<String>>>,
    remote_cand_addr: Arc<RwLock<Option<String>>>,
    last_rtt_ms: Arc<RwLock<Option<f64>>>,
    jitter_ms_bits: Arc<AtomicU64>,
    rtp_packets_lost: Arc<AtomicU64>,
    au_dropped_count: Arc<AtomicU64>,
    last_reported_loss: Arc<AtomicU64>,
    video_bytes_sent: Arc<AtomicU64>,
    video_bytes_received: Arc<AtomicU64>,
    keyframe_requested: Arc<AtomicBool>,

    video_packets_sent: Arc<AtomicU64>,
    video_aus_received: Arc<AtomicU64>,
    rtp_packets_received: Arc<AtomicU64>,
    unauthorized_input_drops: Arc<AtomicU64>,
    ice_restarts: Arc<AtomicU64>,
}

impl WebRtcTransportSession {
    pub async fn new(cfg: WebRtcSessionConfig) -> CoreResult<Self> {
        crate::ensure_rustls_crypto_provider();

        let peer_public_key = decode_public_key_b64(&cfg.peer_public_key_b64)?;

        let mut media_engine = MediaEngine::default();
        media_engine
            .register_default_codecs()
            .map_err(|e| CoreError::Internal(format!("MediaEngine codec init failed: {e}")))?;
        let mut registry = Registry::new();
        registry = register_default_interceptors(registry, &mut media_engine)
            .map_err(|e| CoreError::Internal(format!("Interceptor init failed: {e}")))?;

        let mut setting = SettingEngine::default();
        setting.set_ice_timeouts(
            Some(Duration::from_secs(6)),
            Some(Duration::from_secs(12)),
            Some(Duration::from_secs(2)),
        );

        let api = APIBuilder::new()
            .with_media_engine(media_engine)
            .with_interceptor_registry(registry)
            .with_setting_engine(setting)
            .build();

        let ice_servers = cfg
            .turn_credentials
            .ice_servers
            .into_iter()
            .map(|srv| RTCIceServer {
                urls: srv.urls,
                username: srv.username.unwrap_or_default(),
                credential: srv.credential.unwrap_or_default(),
            })
            .collect();

        let rtc_cfg = RTCConfiguration {
            ice_servers,
            ice_transport_policy: match cfg.ice_policy {
                IceTransportPolicyMode::All => RTCIceTransportPolicy::All,
                IceTransportPolicyMode::RelayOnly => RTCIceTransportPolicy::Relay,
            },
            ..Default::default()
        };

        let pc = Arc::new(
            api.new_peer_connection(rtc_cfg)
                .await
                .map_err(|e| CoreError::Internal(format!("new_peer_connection failed: {e}")))?,
        );

        let video_track = Arc::new(TrackLocalStaticSample::new(
            RTCRtpCodecCapability {
                mime_type: MIME_TYPE_H264.to_owned(),
                ..Default::default()
            },
            "video".to_owned(),
            "remotex-media".to_owned(),
        ));

        if cfg.is_offerer {
            // Viewer offerer can receive video (or host can send/recv)
            let _ = pc
                .add_transceiver_from_kind(
                    webrtc::rtp_transceiver::rtp_codec::RTPCodecType::Video,
                    Some(RTCRtpTransceiverInit {
                        direction: RTCRtpTransceiverDirection::Sendrecv,
                        send_encodings: Vec::new(),
                    }),
                )
                .await
                .map_err(|e| CoreError::Internal(format!("add_transceiver failed: {e}")))?;
        }
        pc.add_track(Arc::clone(&video_track) as Arc<dyn TrackLocal + Send + Sync>)
            .await
            .map_err(|e| CoreError::Internal(format!("add_track failed: {e}")))?;

        let channels = Arc::new(RwLock::new(HashMap::new()));
        let scheduler = Arc::new(Mutex::new(PriorityChannelScheduler::new()));
        let permissions = Arc::new(RwLock::new(cfg.permissions));
        let host_approved = Arc::new(AtomicBool::new(cfg.host_approved));
        let connected_flag = Arc::new(AtomicBool::new(false));
        let connected_notify = Arc::new(tokio::sync::Notify::new());
        let dcs_open_notify = Arc::new(tokio::sync::Notify::new());

        let (ice_tx, ice_rx) = mpsc::channel(128);
        let (video_au_tx, video_au_rx) = mpsc::channel(16);
        let (channel_msg_tx, channel_msg_rx) = mpsc::channel(512);

        let video_packets_sent = Arc::new(AtomicU64::new(0));
        let video_aus_received = Arc::new(AtomicU64::new(0));
        let rtp_packets_received = Arc::new(AtomicU64::new(0));
        let unauthorized_input_drops = Arc::new(AtomicU64::new(0));
        let local_cand_type = Arc::new(RwLock::new(None));
        let remote_cand_type = Arc::new(RwLock::new(None));
        let local_cand_addr = Arc::new(RwLock::new(None));
        let remote_cand_addr = Arc::new(RwLock::new(None));
        let last_rtt_ms = Arc::new(RwLock::new(None));
        let jitter_ms_bits = Arc::new(AtomicU64::new(0.0f64.to_bits()));
        let rtp_packets_lost = Arc::new(AtomicU64::new(0));
        let au_dropped_count = Arc::new(AtomicU64::new(0));
        let last_reported_loss = Arc::new(AtomicU64::new(0));
        let video_bytes_sent = Arc::new(AtomicU64::new(0));
        let video_bytes_received = Arc::new(AtomicU64::new(0));
        let keyframe_requested = Arc::new(AtomicBool::new(false));

        // Peer connection state monitor
        {
            let flag = Arc::clone(&connected_flag);
            let notify = Arc::clone(&connected_notify);
            let pc_stats = Arc::clone(&pc);
            let lc = Arc::clone(&local_cand_type);
            let rc = Arc::clone(&remote_cand_type);
            let laddr = Arc::clone(&local_cand_addr);
            let raddr = Arc::clone(&remote_cand_addr);
            let rtt_slot = Arc::clone(&last_rtt_ms);
            pc.on_peer_connection_state_change(Box::new(move |state| {
                let flag = Arc::clone(&flag);
                let notify = Arc::clone(&notify);
                let pc_stats = Arc::clone(&pc_stats);
                let lc = Arc::clone(&lc);
                let rc = Arc::clone(&rc);
                let laddr = Arc::clone(&laddr);
                let raddr = Arc::clone(&raddr);
                let rtt_slot = Arc::clone(&rtt_slot);
                Box::pin(async move {
                    if state == RTCPeerConnectionState::Connected {
                        flag.store(true, Ordering::Relaxed);
                        notify.notify_waiters();
                        let stats = pc_stats.get_stats().await;
                        for (_, report) in stats.reports {
                            if let webrtc::stats::StatsReportType::CandidatePair(pair) = report {
                                if pair.nominated {
                                    let l_id = pair.local_candidate_id;
                                    let r_id = pair.remote_candidate_id;
                                    if pair.current_round_trip_time > 0.0 {
                                        *rtt_slot.write().await =
                                            Some(pair.current_round_trip_time * 1000.0);
                                    }
                                    let stats2 = pc_stats.get_stats().await;
                                    if let Some(webrtc::stats::StatsReportType::LocalCandidate(c)) =
                                        stats2.reports.get(&l_id)
                                    {
                                        *lc.write().await = Some(c.candidate_type.to_string());
                                        *laddr.write().await = Some(format!("{}:{}", c.ip, c.port));
                                    }
                                    if let Some(webrtc::stats::StatsReportType::RemoteCandidate(
                                        c,
                                    )) = stats2.reports.get(&r_id)
                                    {
                                        *rc.write().await = Some(c.candidate_type.to_string());
                                        *raddr.write().await = Some(format!("{}:{}", c.ip, c.port));
                                    }
                                    break;
                                }
                            }
                        }
                    } else if matches!(
                        state,
                        RTCPeerConnectionState::Disconnected
                            | RTCPeerConnectionState::Failed
                            | RTCPeerConnectionState::Closed
                    ) {
                        flag.store(false, Ordering::Relaxed);
                    }
                })
            }));
        }

        // Trickle ICE candidate forwarding
        {
            pc.on_ice_candidate(Box::new(move |cand| {
                let ice_tx = ice_tx.clone();
                Box::pin(async move {
                    if let Some(c) = cand {
                        if let Ok(init) = c.to_json() {
                            let _ = ice_tx.send(init).await;
                        }
                    }
                })
            }));
        }

        // Incoming H.264 RTP track -> RFC 6184 depacketizer -> Annex-B access unit queue
        // Also tracks RFC 3550 interarrival jitter and sequence-number packet loss.
        {
            let au_tx = video_au_tx.clone();
            let au_cnt = Arc::clone(&video_aus_received);
            let rtp_cnt = Arc::clone(&rtp_packets_received);
            let lost_cnt = Arc::clone(&rtp_packets_lost);
            let au_drop_cnt = Arc::clone(&au_dropped_count);
            let rx_bytes = Arc::clone(&video_bytes_received);
            let jitter_bits = Arc::clone(&jitter_ms_bits);
            pc.on_track(Box::new(move |track, _, _| {
                let au_tx = au_tx.clone();
                let au_cnt = Arc::clone(&au_cnt);
                let rtp_cnt = Arc::clone(&rtp_cnt);
                let lost_cnt = Arc::clone(&lost_cnt);
                let au_drop_cnt = Arc::clone(&au_drop_cnt);
                let rx_bytes = Arc::clone(&rx_bytes);
                let jitter_bits = Arc::clone(&jitter_bits);
                Box::pin(async move {
                    let mut depkt = H264RtpDepacketizer::new();
                    let mut buf = vec![0u8; 2048];
                    let mut last_seq: Option<u16> = None;
                    let mut prev_transit_90k: Option<f64> = None;
                    let mut jitter_90k = 0.0f64;
                    let epoch = Instant::now();
                    while let Ok((rtp_pkt, _)) = track.read(&mut buf).await {
                        rtp_cnt.fetch_add(1, Ordering::Relaxed);
                        rx_bytes.fetch_add(rtp_pkt.payload.len() as u64, Ordering::Relaxed);

                        let seq = rtp_pkt.header.sequence_number;
                        if let Some(prev) = last_seq {
                            let diff = seq.wrapping_sub(prev);
                            if diff > 1 && diff < 1000 {
                                lost_cnt.fetch_add(u64::from(diff - 1), Ordering::Relaxed);
                            }
                        }
                        last_seq = Some(seq);

                        let arrival_90k = epoch.elapsed().as_secs_f64() * 90_000.0;
                        let transit = arrival_90k - f64::from(rtp_pkt.header.timestamp);
                        if let Some(prev_t) = prev_transit_90k {
                            let d = (transit - prev_t).abs();
                            jitter_90k += (d - jitter_90k) / 16.0;
                            jitter_bits.store((jitter_90k / 90.0).to_bits(), Ordering::Relaxed);
                        }
                        prev_transit_90k = Some(transit);

                        let pkt: RtpPacket = rtp_pkt;
                        let au_opt = depkt.push_packet(&pkt);
                        let dropped_bad = depkt.take_corrupted_dropped();
                        if dropped_bad > 0 {
                            au_drop_cnt.fetch_add(dropped_bad, Ordering::Relaxed);
                        }
                        if let Some(au) = au_opt {
                            au_cnt.fetch_add(1, Ordering::Relaxed);
                            if au_tx.try_send((au, Instant::now())).is_err() {
                                au_drop_cnt.fetch_add(1, Ordering::Relaxed);
                            }
                        }
                    }
                })
            }));
        }

        // Helper to bind message handlers with strict session permission gating on input channels
        let bind_channel_handlers = {
            let channels = Arc::clone(&channels);
            let dcs_open_notify = Arc::clone(&dcs_open_notify);
            let permissions = Arc::clone(&permissions);
            let host_approved = Arc::clone(&host_approved);
            let unauthorized_input_drops = Arc::clone(&unauthorized_input_drops);
            let last_rtt_ms = Arc::clone(&last_rtt_ms);
            let keyframe_requested = Arc::clone(&keyframe_requested);
            let msg_tx = channel_msg_tx.clone();

            move |kind: ChannelKind, dc: Arc<RTCDataChannel>| {
                let channels_open = Arc::clone(&channels);
                let notify = Arc::clone(&dcs_open_notify);
                let dc_store = Arc::clone(&dc);
                dc.on_open(Box::new(move || {
                    let channels_open = Arc::clone(&channels_open);
                    let notify = Arc::clone(&notify);
                    let dc_store = Arc::clone(&dc_store);
                    Box::pin(async move {
                        channels_open.write().await.insert(kind, dc_store);
                        notify.notify_waiters();
                    })
                }));

                let perms = Arc::clone(&permissions);
                let approved = Arc::clone(&host_approved);
                let drops = Arc::clone(&unauthorized_input_drops);
                let msg_tx = msg_tx.clone();
                let rtt_slot = Arc::clone(&last_rtt_ms);
                let kf_flag = Arc::clone(&keyframe_requested);
                let dc_reply = Arc::clone(&dc);
                dc.on_message(Box::new(move |msg| {
                    let perms = Arc::clone(&perms);
                    let approved = Arc::clone(&approved);
                    let drops = Arc::clone(&drops);
                    let msg_tx = msg_tx.clone();
                    let rtt_slot = Arc::clone(&rtt_slot);
                    let kf_flag = Arc::clone(&kf_flag);
                    let dc_reply = Arc::clone(&dc_reply);
                    Box::pin(async move {
                        if matches!(
                            kind,
                            ChannelKind::InputReliable | ChannelKind::InputUnreliable
                        ) {
                            let control_ok = perms.read().await.control;
                            if !approved.load(Ordering::Relaxed) || !control_ok {
                                drops.fetch_add(1, Ordering::Relaxed);
                                return;
                            }
                        } else if kind == ChannelKind::Clipboard {
                            let clip_ok = perms.read().await.clipboard;
                            if !approved.load(Ordering::Relaxed) || !clip_ok {
                                drops.fetch_add(1, Ordering::Relaxed);
                                return;
                            }
                        } else if kind == ChannelKind::FileTransfer {
                            let ft_ok = perms.read().await.file_transfer;
                            if !approved.load(Ordering::Relaxed) || !ft_ok {
                                drops.fetch_add(1, Ordering::Relaxed);
                                return;
                            }
                        } else if kind == ChannelKind::Telemetry {
                            if let Some(ts_bytes) = msg.data.strip_prefix(b"PING:") {
                                let mut pong = Vec::with_capacity(5 + ts_bytes.len());
                                pong.extend_from_slice(b"PONG:");
                                pong.extend_from_slice(ts_bytes);
                                let _ = dc_reply.send(&Bytes::from(pong)).await;
                            } else if let Some(ts_bytes) = msg.data.strip_prefix(b"PONG:") {
                                if let Ok(s) = std::str::from_utf8(ts_bytes) {
                                    if let Ok(sent_us) = s.parse::<u128>() {
                                        let now_us = std::time::SystemTime::now()
                                            .duration_since(std::time::UNIX_EPOCH)
                                            .unwrap_or_default()
                                            .as_micros();
                                        if now_us >= sent_us {
                                            *rtt_slot.write().await =
                                                Some((now_us - sent_us) as f64 / 1000.0);
                                        }
                                    }
                                }
                            } else if msg.data.as_ref() == b"PLI:KEYFRAME" {
                                kf_flag.store(true, Ordering::Relaxed);
                            }
                        }
                        let _ = msg_tx
                            .send(IncomingChannelMessage {
                                channel: kind,
                                payload: msg.data,
                                received_at: Instant::now(),
                            })
                            .await;
                    })
                }));
            }
        };

        if cfg.is_offerer {
            for kind in [
                ChannelKind::InputReliable,
                ChannelKind::InputUnreliable,
                ChannelKind::Clipboard,
                ChannelKind::FileTransfer,
                ChannelKind::Telemetry,
            ] {
                let init = match kind {
                    ChannelKind::InputUnreliable | ChannelKind::Telemetry => {
                        Some(RTCDataChannelInit {
                            ordered: Some(false),
                            max_retransmits: Some(0),
                            ..Default::default()
                        })
                    }
                    _ => Some(RTCDataChannelInit {
                        ordered: Some(true),
                        ..Default::default()
                    }),
                };
                let dc = pc
                    .create_data_channel(kind.label(), init)
                    .await
                    .map_err(|e| {
                        CoreError::Internal(format!(
                            "create_data_channel({}) failed: {e}",
                            kind.label()
                        ))
                    })?;
                bind_channel_handlers(kind, dc);
            }
        } else {
            let bind = bind_channel_handlers;
            pc.on_data_channel(Box::new(move |dc| {
                let bind = bind.clone();
                let label = dc.label().to_string();
                let kind = match label.as_str() {
                    "input-reliable" => Some(ChannelKind::InputReliable),
                    "input-unreliable" => Some(ChannelKind::InputUnreliable),
                    "clipboard" => Some(ChannelKind::Clipboard),
                    "file-transfer" => Some(ChannelKind::FileTransfer),
                    "telemetry" => Some(ChannelKind::Telemetry),
                    _ => None,
                };
                Box::pin(async move {
                    if let Some(k) = kind {
                        bind(k, dc);
                    }
                })
            }));
        }

        Ok(Self {
            session_id: cfg.session_id,
            is_offerer: cfg.is_offerer,
            peer_public_key,
            pc,
            video_track,
            channels,
            scheduler,
            permissions,
            host_approved,
            target_fps: cfg.target_fps.max(1),
            connected_flag,
            connected_notify,
            dcs_open_notify,
            ice_candidate_rx: Arc::new(Mutex::new(ice_rx)),
            video_au_rx: Arc::new(Mutex::new(video_au_rx)),
            channel_msg_rx: Arc::new(Mutex::new(channel_msg_rx)),
            local_fp: Arc::new(RwLock::new(None)),
            remote_fp: Arc::new(RwLock::new(None)),
            local_cand_type,
            remote_cand_type,
            local_cand_addr,
            remote_cand_addr,
            last_rtt_ms,
            jitter_ms_bits,
            rtp_packets_lost,
            au_dropped_count,
            last_reported_loss,
            video_bytes_sent,
            video_bytes_received,
            keyframe_requested,
            video_packets_sent,
            video_aus_received,
            rtp_packets_received,
            unauthorized_input_drops,
            ice_restarts: Arc::new(AtomicU64::new(0)),
        })
    }

    pub async fn set_host_approved(&self, approved: bool) {
        self.host_approved.store(approved, Ordering::Relaxed);
    }

    pub async fn set_control_permission(&self, allowed: bool) {
        self.permissions.write().await.control = allowed;
    }

    pub async fn set_clipboard_permission(&self, allowed: bool) {
        self.permissions.write().await.clipboard = allowed;
    }

    pub async fn set_file_transfer_permission(&self, allowed: bool) {
        self.permissions.write().await.file_transfer = allowed;
    }

    pub async fn wait_connected(&self, timeout: Duration) -> CoreResult<()> {
        if self.connected_flag.load(Ordering::Relaxed) {
            return Ok(());
        }
        tokio::time::timeout(timeout, self.connected_notify.notified())
            .await
            .map_err(|_| {
                CoreError::Internal("Timed out waiting for WebRTC Connected state".to_string())
            })
    }

    pub async fn wait_all_channels_open(&self, timeout: Duration) -> CoreResult<()> {
        let deadline = tokio::time::Instant::now() + timeout;
        loop {
            if self.channels.read().await.len() == DataChannelLabels::ALL.len() {
                return Ok(());
            }
            let rem = deadline.saturating_duration_since(tokio::time::Instant::now());
            if rem.is_zero() {
                let open = self.channels.read().await.len();
                return Err(CoreError::Internal(format!(
                    "Timed out waiting for 5 DataChannels ({open}/5 opened)"
                )));
            }
            let _ = tokio::time::timeout(rem, self.dcs_open_notify.notified()).await;
        }
    }

    pub async fn next_local_ice_candidate(&self, timeout: Duration) -> Option<RTCIceCandidateInit> {
        let mut rx = self.ice_candidate_rx.lock().await;
        tokio::time::timeout(timeout, rx.recv())
            .await
            .ok()
            .flatten()
    }

    pub async fn recv_video_access_unit(&self, timeout: Duration) -> Option<(Vec<u8>, Instant)> {
        let mut rx = self.video_au_rx.lock().await;
        tokio::time::timeout(timeout, rx.recv())
            .await
            .ok()
            .flatten()
    }

    pub fn try_recv_video_access_unit(&self) -> Option<(Vec<u8>, Instant)> {
        self.video_au_rx
            .try_lock()
            .ok()
            .and_then(|mut rx| rx.try_recv().ok())
    }

    pub fn take_video_loss_delta(&self) -> u64 {
        let total = self.rtp_packets_lost.load(Ordering::Relaxed)
            + self.au_dropped_count.load(Ordering::Relaxed);
        let prev = self.last_reported_loss.swap(total, Ordering::Relaxed);
        total.saturating_sub(prev)
    }

    pub fn take_video_loss_detected(&self) -> bool {
        self.take_video_loss_delta() > 0
    }

    pub async fn is_relayed(&self) -> bool {
        matches!(self.local_cand_type.read().await.as_deref(), Some("relay"))
            || matches!(self.remote_cand_type.read().await.as_deref(), Some("relay"))
    }

    pub async fn recv_channel_message(&self, timeout: Duration) -> Option<IncomingChannelMessage> {
        let mut rx = self.channel_msg_rx.lock().await;
        tokio::time::timeout(timeout, rx.recv())
            .await
            .ok()
            .flatten()
    }

    /// Flushes queued outbound messages via `PriorityChannelScheduler`, strictly pausing
    /// bulk `file-transfer` chunks whenever `buffered_amount() > BULK_HIGH_WATERMARK_BYTES`.
    async fn flush_scheduler(&self) -> CoreResult<()> {
        loop {
            let bulk_buffered = match self.channels.read().await.get(&ChannelKind::FileTransfer) {
                Some(dc) => dc.buffered_amount().await,
                None => 0,
            };
            let next = { self.scheduler.lock().await.next_eligible(bulk_buffered) };
            let Some(msg) = next else {
                if self.scheduler.lock().await.pending_count() == 0 {
                    break;
                }
                tokio::time::sleep(Duration::from_millis(2)).await;
                continue;
            };
            let dc = self
                .channels
                .read()
                .await
                .get(&msg.channel)
                .cloned()
                .ok_or_else(|| {
                    CoreError::Internal(format!("DataChannel {} is not open", msg.channel.label()))
                })?;
            if msg.payload.len() > MAX_SCTP_CHUNK_BYTES {
                return Err(CoreError::InvalidInput(
                    "Outbound SCTP chunk exceeds 16 KiB safety cap".to_string(),
                ));
            }
            if msg.channel == ChannelKind::FileTransfer
                && dc.buffered_amount().await > BULK_HIGH_WATERMARK_BYTES
            {
                tokio::time::sleep(Duration::from_millis(2)).await;
            }
            dc.send(&msg.payload).await.map_err(|e| {
                CoreError::Internal(format!(
                    "DataChannel {} send failed: {e}",
                    msg.channel.label()
                ))
            })?;
        }
        Ok(())
    }

    fn verify_remote_sdp(&self, sdp: &str, att: &SdpFingerprintAttestation) -> CoreResult<String> {
        verify_sdp_fingerprint(&self.peer_public_key, att, sdp)?;
        extract_sdp_dtls_fingerprint(sdp)
    }

    pub fn take_keyframe_requested(&self) -> bool {
        self.keyframe_requested.swap(false, Ordering::Relaxed)
    }

    pub async fn send_telemetry_ping(&self) -> CoreResult<()> {
        let now_us = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap_or_default()
            .as_micros();
        let payload = Bytes::from(format!("PING:{now_us}"));
        self.send_channel_message(ChannelKind::Telemetry, payload)
            .await
    }

    pub async fn send_keyframe_request(&self) -> CoreResult<()> {
        self.send_channel_message(ChannelKind::Telemetry, Bytes::from_static(b"PLI:KEYFRAME"))
            .await
    }

    pub async fn refresh_candidate_pair_stats(&self) {
        let stats = self.pc.get_stats().await;
        for report in stats.reports.values() {
            if let webrtc::stats::StatsReportType::CandidatePair(pair) = report {
                if pair.nominated {
                    if pair.current_round_trip_time > 0.0 {
                        *self.last_rtt_ms.write().await =
                            Some(pair.current_round_trip_time * 1000.0);
                    }
                    if let Some(webrtc::stats::StatsReportType::LocalCandidate(c)) =
                        stats.reports.get(&pair.local_candidate_id)
                    {
                        *self.local_cand_type.write().await = Some(c.candidate_type.to_string());
                        *self.local_cand_addr.write().await = Some(format!("{}:{}", c.ip, c.port));
                    }
                    if let Some(webrtc::stats::StatsReportType::RemoteCandidate(c)) =
                        stats.reports.get(&pair.remote_candidate_id)
                    {
                        *self.remote_cand_type.write().await = Some(c.candidate_type.to_string());
                        *self.remote_cand_addr.write().await = Some(format!("{}:{}", c.ip, c.port));
                    }
                    break;
                }
            }
        }
    }

    pub async fn local_candidate_type(&self) -> Option<String> {
        self.local_cand_type.read().await.clone()
    }
}

#[async_trait]
impl TransportSession for WebRtcTransportSession {
    async fn create_offer_sdp(&self) -> CoreResult<String> {
        let offer = self
            .pc
            .create_offer(None)
            .await
            .map_err(|e| CoreError::Internal(format!("create_offer failed: {e}")))?;
        let fp = extract_sdp_dtls_fingerprint(&offer.sdp)?;
        *self.local_fp.write().await = Some(fp);
        self.pc
            .set_local_description(offer.clone())
            .await
            .map_err(|e| {
                CoreError::Internal(format!("set_local_description(offer) failed: {e}"))
            })?;
        Ok(offer.sdp)
    }

    async fn apply_remote_offer_and_create_answer(
        &self,
        offer_sdp: &str,
        attestation: &SdpFingerprintAttestation,
    ) -> CoreResult<String> {
        // ADR-007: MUST verify Ed25519 signature over SDP fingerprint BEFORE set_remote_description!
        let rfp = self.verify_remote_sdp(offer_sdp, attestation)?;
        *self.remote_fp.write().await = Some(rfp);

        let desc = RTCSessionDescription::offer(offer_sdp.to_string())
            .map_err(|e| CoreError::InvalidInput(format!("Malformed offer SDP: {e}")))?;
        self.pc.set_remote_description(desc).await.map_err(|e| {
            CoreError::Internal(format!("set_remote_description(offer) failed: {e}"))
        })?;

        let answer = self
            .pc
            .create_answer(None)
            .await
            .map_err(|e| CoreError::Internal(format!("create_answer failed: {e}")))?;
        let lfp = extract_sdp_dtls_fingerprint(&answer.sdp)?;
        *self.local_fp.write().await = Some(lfp);
        self.pc
            .set_local_description(answer.clone())
            .await
            .map_err(|e| {
                CoreError::Internal(format!("set_local_description(answer) failed: {e}"))
            })?;
        Ok(answer.sdp)
    }

    async fn apply_remote_answer(
        &self,
        answer_sdp: &str,
        attestation: &SdpFingerprintAttestation,
    ) -> CoreResult<()> {
        // ADR-007: MUST verify Ed25519 signature over SDP fingerprint BEFORE set_remote_description!
        let rfp = self.verify_remote_sdp(answer_sdp, attestation)?;
        *self.remote_fp.write().await = Some(rfp);

        let desc = RTCSessionDescription::answer(answer_sdp.to_string())
            .map_err(|e| CoreError::InvalidInput(format!("Malformed answer SDP: {e}")))?;
        self.pc
            .set_remote_description(desc)
            .await
            .map_err(|e| CoreError::Internal(format!("set_remote_description(answer) failed: {e}")))
    }

    async fn add_ice_candidate(
        &self,
        candidate: &str,
        sdp_mid: Option<String>,
        mline_idx: Option<u16>,
    ) -> CoreResult<()> {
        let init = RTCIceCandidateInit {
            candidate: candidate.to_string(),
            sdp_mid,
            sdp_mline_index: mline_idx,
            username_fragment: None,
        };
        self.pc
            .add_ice_candidate(init)
            .await
            .map_err(|e| CoreError::Internal(format!("add_ice_candidate failed: {e}")))
    }

    async fn send_video_packet(&self, packet: &EncodedPacket) -> CoreResult<()> {
        if packet.format != H264PacketFormat::AnnexB {
            return Err(CoreError::InvalidInput(
                "WebRtcTransportSession expects Annex-B H.264 packets".to_string(),
            ));
        }
        let sample = Sample {
            data: Bytes::copy_from_slice(&packet.data),
            duration: Duration::from_secs_f64(1.0 / f64::from(self.target_fps)),
            ..Default::default()
        };
        self.video_track
            .write_sample(&sample)
            .await
            .map_err(|e| CoreError::Internal(format!("write_sample(H.264) failed: {e}")))?;
        self.video_packets_sent.fetch_add(1, Ordering::Relaxed);
        self.video_bytes_sent
            .fetch_add(packet.data.len() as u64, Ordering::Relaxed);
        Ok(())
    }

    async fn send_channel_message(&self, channel: ChannelKind, payload: Bytes) -> CoreResult<()> {
        self.scheduler.lock().await.enqueue(channel, payload);
        self.flush_scheduler().await
    }

    async fn send_bulk_file(&self, transfer_id: u32, data: &[u8]) -> CoreResult<()> {
        self.scheduler
            .lock()
            .await
            .enqueue_bulk_file(transfer_id, data);
        self.flush_scheduler().await
    }

    async fn restart_ice_offer_sdp(&self) -> CoreResult<String> {
        let opts = RTCOfferOptions {
            ice_restart: true,
            ..Default::default()
        };
        let offer =
            self.pc.create_offer(Some(opts)).await.map_err(|e| {
                CoreError::Internal(format!("ICE restart create_offer failed: {e}"))
            })?;
        let fp = extract_sdp_dtls_fingerprint(&offer.sdp)?;
        *self.local_fp.write().await = Some(fp);
        self.pc
            .set_local_description(offer.clone())
            .await
            .map_err(|e| {
                CoreError::Internal(format!("ICE restart set_local_description failed: {e}"))
            })?;
        self.ice_restarts.fetch_add(1, Ordering::Relaxed);
        Ok(offer.sdp)
    }

    async fn stats(&self) -> TransportStats {
        let lfp = self.local_fp.read().await.clone();
        let rfp = self.remote_fp.read().await.clone();
        let visual_sas = match (lfp.as_deref(), rfp.as_deref()) {
            (Some(local), Some(remote)) => {
                let (viewer_fp, host_fp) = if self.is_offerer {
                    (local, remote)
                } else {
                    (remote, local)
                };
                Some(compute_visual_sas(&self.session_id, viewer_fp, host_fp))
            }
            _ => None,
        };
        self.refresh_candidate_pair_stats().await;
        TransportStats {
            connected: self.connected_flag.load(Ordering::Relaxed),
            local_candidate_type: self.local_cand_type.read().await.clone(),
            remote_candidate_type: self.remote_cand_type.read().await.clone(),
            local_candidate_addr: self.local_cand_addr.read().await.clone(),
            remote_candidate_addr: self.remote_cand_addr.read().await.clone(),
            rtt_ms: *self.last_rtt_ms.read().await,
            jitter_ms: f64::from_bits(self.jitter_ms_bits.load(Ordering::Relaxed)),
            rtp_packets_lost: self.rtp_packets_lost.load(Ordering::Relaxed),
            video_packets_sent: self.video_packets_sent.load(Ordering::Relaxed),
            video_bytes_sent: self.video_bytes_sent.load(Ordering::Relaxed),
            video_bytes_received: self.video_bytes_received.load(Ordering::Relaxed),
            video_access_units_received: self.video_aus_received.load(Ordering::Relaxed),
            rtp_packets_received: self.rtp_packets_received.load(Ordering::Relaxed),
            data_channels_open: self.channels.read().await.len(),
            unauthorized_input_drops: self.unauthorized_input_drops.load(Ordering::Relaxed),
            ice_restarts: self.ice_restarts.load(Ordering::Relaxed),
            visual_sas,
        }
    }

    async fn close(&self) -> CoreResult<()> {
        self.host_approved.store(false, Ordering::Relaxed);
        self.connected_flag.store(false, Ordering::Relaxed);
        self.pc
            .close()
            .await
            .map_err(|e| CoreError::Internal(format!("PeerConnection close failed: {e}")))
    }
}

/// Reassembles ordered `BulkChunkFrame` chunks into a complete payload.
pub fn reassemble_bulk_chunks(chunks: &[BulkChunkFrame]) -> Option<Vec<u8>> {
    if chunks.is_empty() {
        return None;
    }
    let expected = chunks[0].total_chunks as usize;
    if chunks.len() != expected {
        return None;
    }
    let mut ordered = chunks.to_vec();
    ordered.sort_by_key(|c| c.chunk_index);
    let mut out = Vec::new();
    for (idx, c) in ordered.iter().enumerate() {
        if c.chunk_index as usize != idx {
            return None;
        }
        out.extend_from_slice(&c.payload);
    }
    Some(out)
}

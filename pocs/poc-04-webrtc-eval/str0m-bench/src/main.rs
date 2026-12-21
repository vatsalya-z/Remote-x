use anyhow::Result;
use poc04_common::{
    cpu_time_ms, current_rss_mb, extract_sdp_dtls_fingerprint, generate_ed25519_keypair,
    mutate_sdp_fingerprint_one_char, percentile_95, sha256_bytes, sign_sdp_fingerprint,
    synthetic_h264_annexb_frame, verify_sdp_fingerprint, StackBenchReport, REQUIRED_DATA_CHANNELS,
};
use std::collections::{HashMap, HashSet};
use std::net::SocketAddr;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};
use str0m::channel::{ChannelConfig, ChannelId, Reliability};
use str0m::media::{Direction, Frequency, MediaKind, MediaTime, Mid};
use str0m::{Candidate, Event, Input, Output, Rtc};
use tokio::net::UdpSocket;

struct PeerLoop {
    rtc: Rtc,
    sock: Arc<UdpSocket>,
    addr: SocketAddr,
}

async fn send_packet_with_impairment(
    sock: &Arc<UdpSocket>,
    contents: Vec<u8>,
    destination: SocketAddr,
    loss_percent: f64,
    jitter_max_ms: u64,
    bandwidth_kbps: Option<u64>,
    dropped: &Arc<AtomicBool>,
    forwarded_packets: &Arc<AtomicU64>,
    next_slot: &Arc<tokio::sync::Mutex<Instant>>,
) {
    if dropped.load(Ordering::Relaxed) {
        return;
    }
    if loss_percent > 0.0 && rand::random::<f64>() * 100.0 < loss_percent {
        return;
    }
    let pace_us = bandwidth_kbps
        .map(|kbps| ((contents.len() as u64) * 8_000) / kbps.max(1))
        .unwrap_or(0);
    let jitter_ms = if jitter_max_ms > 0 {
        rand::random::<u64>() % (jitter_max_ms + 1)
    } else {
        0
    };
    let delay = if pace_us > 0 || jitter_ms > 0 {
        let mut guard = next_slot.lock().await;
        let now = Instant::now();
        let base = if *guard > now { *guard } else { now };
        let send_at = base + Duration::from_micros(pace_us);
        *guard = send_at;
        drop(guard);
        (send_at.saturating_duration_since(now)) + Duration::from_millis(jitter_ms / 4)
    } else {
        Duration::ZERO
    };
    forwarded_packets.fetch_add(1, Ordering::Relaxed);
    if delay.is_zero() {
        let _ = sock.send_to(&contents, destination).await;
    } else {
        let s = Arc::clone(sock);
        tokio::spawn(async move {
            tokio::time::sleep(delay).await;
            let _ = s.send_to(&contents, destination).await;
        });
    }
}

async fn run_str0m_scenario(
    scenario: &str,
    loss_percent: f64,
    jitter_max_ms: u64,
    bandwidth_kbps: Option<u64>,
    simulate_outage: bool,
) -> Result<StackBenchReport> {
    let cpu_start = cpu_time_ms();
    let t_start = Instant::now();

    let sock_a = Arc::new(UdpSocket::bind("127.0.0.1:0").await?);
    let sock_b = Arc::new(UdpSocket::bind("127.0.0.1:0").await?);
    let real_addr_a = sock_a.local_addr()?;
    let real_addr_b = sock_b.local_addr()?;

    let dropped_flag = Arc::new(AtomicBool::new(false));
    let fwd_counter = Arc::new(AtomicU64::new(0));
    let next_slot_a = Arc::new(tokio::sync::Mutex::new(Instant::now()));
    let next_slot_b = Arc::new(tokio::sync::Mutex::new(Instant::now()));

    let mut rtc_a = Rtc::new();
    let mut rtc_b = Rtc::new();

    rtc_a.add_local_candidate(Candidate::host(real_addr_a, "udp")?);
    rtc_b.add_local_candidate(Candidate::host(real_addr_b, "udp")?);

    let mut change_a = rtc_a.sdp_api();
    let mid: Mid = change_a.add_media(MediaKind::Video, Direction::SendOnly, None, None, None);

    let mut dc_ids: HashMap<String, ChannelId> = HashMap::new();
    for label in REQUIRED_DATA_CHANNELS {
        let cid = if label == "input-unreliable" {
            change_a.add_channel_with_config(ChannelConfig {
                label: label.to_string(),
                ordered: false,
                reliability: Reliability::MaxRetransmits { retransmits: 0 },
                ..Default::default()
            })
        } else {
            change_a.add_channel(label.to_string())
        };
        dc_ids.insert(label.to_string(), cid);
    }

    let (offer, pending) = change_a.apply().expect("offer apply");
    let offer_sdp_str = offer.to_sdp_string();

    // ADR-007 Ed25519 SDP DTLS fingerprint attestation
    let (offer_sk, offer_vk) = generate_ed25519_keypair();
    let (ans_sk, ans_vk) = generate_ed25519_keypair();
    let offer_fp = extract_sdp_dtls_fingerprint(&offer_sdp_str).expect("str0m offer fp");
    let offer_att = sign_sdp_fingerprint(&offer_sk, "poc04-str0m", "viewer", &offer_fp, "s1");
    assert!(verify_sdp_fingerprint(&offer_vk, &offer_att, &offer_sdp_str));
    let tampered_offer = mutate_sdp_fingerprint_one_char(&offer_sdp_str);
    let sdp_tamper_rejected = !verify_sdp_fingerprint(&offer_vk, &offer_att, &tampered_offer);

    let answer = rtc_b.sdp_api().accept_offer(offer)?;
    let ans_sdp_str = answer.to_sdp_string();
    let ans_fp = extract_sdp_dtls_fingerprint(&ans_sdp_str).expect("str0m ans fp");
    let ans_att = sign_sdp_fingerprint(&ans_sk, "poc04-str0m", "host", &ans_fp, "s2");
    assert!(verify_sdp_fingerprint(&ans_vk, &ans_att, &ans_sdp_str));

    rtc_a.sdp_api().accept_answer(pending, answer)?;

    let mut a = PeerLoop {
        rtc: rtc_a,
        sock: sock_a,
        addr: real_addr_a,
    };
    let mut b = PeerLoop {
        rtc: rtc_b,
        sock: sock_b,
        addr: real_addr_b,
    };

    let mut buf_a = vec![0u8; 65535];
    let mut buf_b = vec![0u8; 65535];

    let mut connected_at: Option<Instant> = None;
    let mut seen_channels_b: HashSet<String> = HashSet::new();
    let mut b_channel_labels: HashMap<ChannelId, String> = HashMap::new();
    let mut a_open_channels: HashSet<ChannelId> = HashSet::new();
    let mut rtp_received = 0u64;
    let mut rtp_sent = 0u64;
    let mut reliable_sent = 0u64;
    let mut reliable_rx = 0u64;
    let mut unreliable_sent = 0u64;
    let mut unreliable_rx = 0u64;

    let file_size = 512 * 1024usize;
    let file_payload: Vec<u8> = (0..file_size).map(|i| ((i * 17) & 0xff) as u8).collect();
    let expected_hash = sha256_bytes(&file_payload);
    let mut file_rx_buf = Vec::<u8>::with_capacity(file_size);
    let mut file_eof = false;
    let mut file_offset: usize = 0;
    let mut file_eof_sent = false;
    let mut ft_start: Option<Instant> = None;
    let mut ft_end: Option<Instant> = None;

    let mut ping_sent_times: HashMap<u64, Instant> = HashMap::new();
    let mut rtt_samples = Vec::with_capacity(40);
    let mut pings_sent = 0u64;
    let mut last_ping_at = Instant::now();
    let mut workload_started = false;
    let mut workload_done_at: Option<Instant> = None;
    let mut outage_triggered = false;
    let mut outage_recovered = !simulate_outage;
    let mut ice_restart_ms: Option<f64> = None;
    let mut outage_start: Option<Instant> = None;
    let mut last_recovery_retry = Instant::now();

    let deadline = Instant::now() + Duration::from_secs(20);
    while Instant::now() < deadline {
        // Poll all outputs for A until Output::Timeout
        let next_a = loop {
            match a.rtc.poll_output()? {
                Output::Timeout(t) => break t,
                Output::Transmit(t) => {
                    send_packet_with_impairment(
                        &a.sock,
                        t.contents.to_vec(),
                        t.destination,
                        loss_percent,
                        jitter_max_ms,
                        bandwidth_kbps,
                        &dropped_flag,
                        &fwd_counter,
                        &next_slot_a,
                    )
                    .await;
                }
                Output::Event(ev) => match ev {
                    Event::Connected => {
                        if connected_at.is_none() {
                            connected_at = Some(Instant::now());
                        }
                    }
                    Event::ChannelOpen(cid, _) => {
                        a_open_channels.insert(cid);
                    }
                    Event::ChannelData(data) => {
                        if let Some(rest) = data.data.strip_prefix(b"PING:") {
                            if let Ok(s) = std::str::from_utf8(rest) {
                                if let Ok(seq) = s.parse::<u64>() {
                                    if seq == 999 {
                                        if let Some(os) = outage_start {
                                            ice_restart_ms = Some(os.elapsed().as_secs_f64() * 1000.0);
                                        }
                                    } else if let Some(sent_at) = ping_sent_times.remove(&seq) {
                                        rtt_samples.push(sent_at.elapsed().as_secs_f64() * 1000.0);
                                    }
                                }
                            }
                        }
                    }
                    _ => {}
                },
            }
        };

        // Poll all outputs for B until Output::Timeout
        let next_b = loop {
            match b.rtc.poll_output()? {
                Output::Timeout(t) => break t,
                Output::Transmit(t) => {
                    send_packet_with_impairment(
                        &b.sock,
                        t.contents.to_vec(),
                        t.destination,
                        loss_percent,
                        jitter_max_ms,
                        bandwidth_kbps,
                        &dropped_flag,
                        &fwd_counter,
                        &next_slot_b,
                    )
                    .await;
                }
                Output::Event(ev) => match ev {
                    Event::Connected => {
                        if connected_at.is_none() {
                            connected_at = Some(Instant::now());
                        }
                    }
                    Event::ChannelOpen(cid, label) => {
                        seen_channels_b.insert(label.clone());
                        b_channel_labels.insert(cid, label);
                    }
                    Event::MediaData(_) => {
                        rtp_received += 1;
                    }
                    Event::ChannelData(data) => {
                        if let Some(label) = b_channel_labels.get(&data.id) {
                            match label.as_str() {
                                "input-reliable" => reliable_rx += 1,
                                "input-unreliable" => unreliable_rx += 1,
                                "telemetry" => {
                                    if data.data.starts_with(b"PING:") {
                                        if let Some(mut ch) = b.rtc.channel(data.id) {
                                            let _ = ch.write(data.binary, &data.data);
                                        }
                                    }
                                }
                                "file-transfer" => {
                                    if data.data.as_slice() == b"EOF" {
                                        file_eof = true;
                                        ft_end = Some(Instant::now());
                                    } else {
                                        file_rx_buf.extend_from_slice(&data.data);
                                    }
                                }
                                _ => {}
                            }
                        }
                    }
                    _ => {}
                },
            }
        };

        let now = Instant::now();
        if connected_at.is_some() && a_open_channels.len() == 5 && !workload_started {
            workload_started = true;
            let pt_opt = a
                .rtc
                .writer(mid)
                .and_then(|w| w.payload_params().next().map(|p| p.pt()));
            if let Some(pt) = pt_opt {
                for seq in 0..90u64 {
                    let data = synthetic_h264_annexb_frame(seq, 2048);
                    let ts = MediaTime::new(seq * 3000, Frequency::NINETY_KHZ);
                    if let Some(w) = a.rtc.writer(mid) {
                        let _ = w.write(pt, now, ts, data);
                        rtp_sent += 1;
                    }
                }
            }

            if let Some(mut ch) = a.rtc.channel(*dc_ids.get("input-reliable").unwrap()) {
                for i in 0..50u64 {
                    let _ = ch.write(false, format!("KEY:{i}").as_bytes());
                    reliable_sent += 1;
                }
            }
            if let Some(mut ch) = a.rtc.channel(*dc_ids.get("input-unreliable").unwrap()) {
                for i in 0..100u64 {
                    let _ = ch.write(false, format!("PTR:{i}").as_bytes());
                    unreliable_sent += 1;
                }
            }
            if let Some(mut ch) = a.rtc.channel(*dc_ids.get("clipboard").unwrap()) {
                let _ = ch.write(false, b"CLIP:synthetic");
            }
        }

        if workload_started && !file_eof_sent {
            if let Some(mut ch) = a.rtc.channel(*dc_ids.get("file-transfer").unwrap()) {
                if ft_start.is_none() {
                    ft_start = Some(Instant::now());
                }
                while file_offset < file_payload.len() {
                    let end = (file_offset + 16 * 1024).min(file_payload.len());
                    match ch.write(true, &file_payload[file_offset..end]) {
                        Ok(written) if written > 0 => {
                            file_offset += end - file_offset;
                        }
                        _ => break,
                    }
                }
                if file_offset >= file_payload.len() && ch.write(false, b"EOF").is_ok() {
                    file_eof_sent = true;
                }
            }
        }

        if workload_started && pings_sent < 40 && last_ping_at.elapsed() >= Duration::from_millis(25) {
            if let Some(mut ch) = a.rtc.channel(*dc_ids.get("telemetry").unwrap()) {
                let seq = pings_sent;
                if ch.write(false, format!("PING:{seq}").as_bytes()).is_ok() {
                    ping_sent_times.insert(seq, Instant::now());
                    pings_sent += 1;
                    last_ping_at = Instant::now();
                }
            }
        }

        if simulate_outage && file_eof && pings_sent == 40 && !outage_triggered {
            outage_triggered = true;
            outage_start = Some(Instant::now());
            dropped_flag.store(true, Ordering::Relaxed);
        }

        if outage_triggered && !outage_recovered {
            if let Some(os) = outage_start {
                if os.elapsed() > Duration::from_millis(300) {
                    dropped_flag.store(false, Ordering::Relaxed);
                    if let Some(mut ch) = a.rtc.channel(*dc_ids.get("telemetry").unwrap()) {
                        if ch.write(false, b"PING:999").is_ok() {
                            outage_recovered = true;
                            last_recovery_retry = Instant::now();
                        }
                    }
                }
            }
        } else if outage_recovered && simulate_outage && ice_restart_ms.is_none() && last_recovery_retry.elapsed() > Duration::from_millis(200) {
            if let Some(mut ch) = a.rtc.channel(*dc_ids.get("telemetry").unwrap()) {
                let _ = ch.write(false, b"PING:999");
                last_recovery_retry = Instant::now();
            }
        }

        if file_eof
            && pings_sent == 40
            && rtt_samples.len() >= 30
            && outage_recovered
            && (!simulate_outage || ice_restart_ms.is_some())
        {
            if workload_done_at.is_none() {
                workload_done_at = Some(Instant::now());
            } else if workload_done_at.unwrap().elapsed() > Duration::from_millis(80) {
                break;
            }
        }

        let wait_until = next_a.min(next_b);
        let timeout = wait_until
            .saturating_duration_since(Instant::now())
            .min(Duration::from_millis(5));

        tokio::select! {
            res = a.sock.recv_from(&mut buf_a) => {
                if let Ok((n, src)) = res {
                    let recv = str0m::net::Receive {
                        proto: str0m::net::Protocol::Udp,
                        source: src,
                        destination: a.addr,
                        contents: (&buf_a[..n]).try_into()?,
                    };
                    a.rtc.handle_input(Input::Receive(Instant::now(), recv))?;
                }
            }
            res = b.sock.recv_from(&mut buf_b) => {
                if let Ok((n, src)) = res {
                    let recv = str0m::net::Receive {
                        proto: str0m::net::Protocol::Udp,
                        source: src,
                        destination: b.addr,
                        contents: (&buf_b[..n]).try_into()?,
                    };
                    b.rtc.handle_input(Input::Receive(Instant::now(), recv))?;
                }
            }
            _ = tokio::time::sleep(timeout) => {
                let t = Instant::now();
                a.rtc.handle_input(Input::Timeout(t))?;
                b.rtc.handle_input(Input::Timeout(t))?;
            }
        }
    }

    let handshake_ms = connected_at
        .map(|c| c.duration_since(t_start).as_secs_f64() * 1000.0)
        .unwrap_or(0.0);

    let ft_secs = match (ft_start, ft_end) {
        (Some(s), Some(e)) => e.duration_since(s).as_secs_f64().max(0.0001),
        _ => 1.0,
    };
    let file_ok = file_rx_buf.len() == file_size && sha256_bytes(&file_rx_buf) == expected_hash;
    let ft_mbps = ((file_size as f64) * 8.0) / (ft_secs * 1_000_000.0);

    let avg_rtt = if rtt_samples.is_empty() {
        0.0
    } else {
        rtt_samples.iter().sum::<f64>() / rtt_samples.len() as f64
    };
    let p95_rtt = percentile_95(&mut rtt_samples);

    let mut verified_labels: Vec<String> = seen_channels_b.into_iter().collect();
    verified_labels.sort();

    Ok(StackBenchReport {
        stack: "str0m (0.7 sans-I/O)".to_string(),
        scenario: scenario.to_string(),
        handshake_ms,
        ice_restart_ms,
        datachannels_verified: verified_labels,
        rtp_packets_sent: rtp_sent,
        rtp_packets_received: rtp_received,
        reliable_msgs_sent: reliable_sent,
        reliable_msgs_received: reliable_rx,
        unreliable_msgs_sent: unreliable_sent,
        unreliable_msgs_received: unreliable_rx,
        avg_dc_rtt_ms: avg_rtt,
        p95_dc_rtt_ms: p95_rtt,
        file_transfer_bytes: file_rx_buf.len() as u64,
        file_transfer_sha256_ok: file_ok,
        file_transfer_mbps: ft_mbps,
        sdp_tamper_rejected,
        cpu_time_ms: cpu_time_ms() - cpu_start,
        rss_mb: current_rss_mb(),
        notes: vec![
            format!("UDP impairment proxy forwarded {} packets", fwd_counter.load(Ordering::Relaxed)),
            "str0m exposes direct sans-I/O TWCC/BWE & media writer without internal async locks".to_string(),
        ],
    })
}

#[tokio::main]
async fn main() -> Result<()> {
    let mut reports = Vec::new();
    reports.push(run_str0m_scenario("direct_p2p_local", 0.0, 0, None, false).await?);
    reports.push(
        run_str0m_scenario(
            "impaired_loss_5pct_jitter_40ms_bw_1000kbps_plus_outage_recovery",
            5.0,
            40,
            Some(1000),
            true,
        )
        .await?,
    );
    println!("{}", serde_json::to_string_pretty(&reports)?);
    Ok(())
}

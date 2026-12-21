use ed25519_dalek::{Signature, Signer, SigningKey, Verifier, VerifyingKey};
use rand::rngs::OsRng;
use rand::Rng;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::net::SocketAddr;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};
use tokio::net::UdpSocket;

pub const REQUIRED_DATA_CHANNELS: [&str; 5] = [
    "input-reliable",
    "input-unreliable",
    "clipboard",
    "file-transfer",
    "telemetry",
];

#[derive(Debug, Clone, Serialize)]
pub struct StackBenchReport {
    pub stack: String,
    pub scenario: String,
    pub handshake_ms: f64,
    pub ice_restart_ms: Option<f64>,
    pub datachannels_verified: Vec<String>,
    pub rtp_packets_sent: u64,
    pub rtp_packets_received: u64,
    pub reliable_msgs_sent: u64,
    pub reliable_msgs_received: u64,
    pub unreliable_msgs_sent: u64,
    pub unreliable_msgs_received: u64,
    pub avg_dc_rtt_ms: f64,
    pub p95_dc_rtt_ms: f64,
    pub file_transfer_bytes: u64,
    pub file_transfer_sha256_ok: bool,
    pub file_transfer_mbps: f64,
    pub sdp_tamper_rejected: bool,
    pub cpu_time_ms: f64,
    pub rss_mb: f64,
    pub notes: Vec<String>,
}

/// Generates synthetic Annex-B H.264 IDR/P-frame test payloads (zero real desktop content).
pub fn synthetic_h264_annexb_frame(seq: u64, bytes_target: usize) -> Vec<u8> {
    let mut out = Vec::with_capacity(bytes_target + 64);
    if seq % 30 == 0 {
        // Minimal synthetic SPS (NAL type 7) & PPS (NAL type 8) + IDR (NAL type 5)
        out.extend_from_slice(&[0, 0, 0, 1, 0x67, 0x42, 0xE0, 0x1E, 0xDA, 0x01, 0x40, 0x16, 0xEC, 0x04, 0x40]);
        out.extend_from_slice(&[0, 0, 0, 1, 0x68, 0xCE, 0x3C, 0x80]);
        out.extend_from_slice(&[0, 0, 0, 1, 0x65, 0x88, 0x84]);
    } else {
        // Non-IDR P-slice (NAL type 1)
        out.extend_from_slice(&[0, 0, 0, 1, 0x41, 0x9A]);
    }
    let seq_bytes = seq.to_le_bytes();
    out.extend_from_slice(&seq_bytes);
    while out.len() < bytes_target {
        out.push(((seq as u8).wrapping_mul(31)).wrapping_add((out.len() & 0xff) as u8));
    }
    out
}

/// Extracts `a=fingerprint:sha-256 ...` from SDP for ADR-007 Ed25519 attestation.
pub fn extract_sdp_dtls_fingerprint(sdp: &str) -> Option<String> {
    for line in sdp.lines() {
        let trimmed = line.trim();
        if let Some(rest) = trimmed.strip_prefix("a=fingerprint:") {
            return Some(rest.to_string());
        }
    }
    None
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SignedSdpAttestation {
    pub session_id: String,
    pub role: String,
    pub dtls_fingerprint: String,
    pub nonce: String,
    pub signature_hex: String,
}

pub fn generate_ed25519_keypair() -> (SigningKey, VerifyingKey) {
    let sk = SigningKey::generate(&mut OsRng);
    let vk = sk.verifying_key();
    (sk, vk)
}

pub fn sign_sdp_fingerprint(
    signing_key: &SigningKey,
    session_id: &str,
    role: &str,
    dtls_fingerprint: &str,
    nonce: &str,
) -> SignedSdpAttestation {
    let msg = format!("REMOTEX-SDP-V1|{session_id}|{role}|{dtls_fingerprint}|{nonce}");
    let sig: Signature = signing_key.sign(msg.as_bytes());
    SignedSdpAttestation {
        session_id: session_id.to_string(),
        role: role.to_string(),
        dtls_fingerprint: dtls_fingerprint.to_string(),
        nonce: nonce.to_string(),
        signature_hex: hex_encode(&sig.to_bytes()),
    }
}

pub fn verify_sdp_fingerprint(
    verifying_key: &VerifyingKey,
    attestation: &SignedSdpAttestation,
    observed_sdp: &str,
) -> bool {
    let Some(observed_fp) = extract_sdp_dtls_fingerprint(observed_sdp) else {
        return false;
    };
    if observed_fp != attestation.dtls_fingerprint {
        return false;
    }
    let Some(sig_bytes) = hex_decode(&attestation.signature_hex) else {
        return false;
    };
    let Ok(sig_arr): Result<[u8; 64], _> = sig_bytes.try_into() else {
        return false;
    };
    let sig = Signature::from_bytes(&sig_arr);
    let msg = format!(
        "REMOTEX-SDP-V1|{}|{}|{}|{}",
        attestation.session_id, attestation.role, attestation.dtls_fingerprint, attestation.nonce
    );
    verifying_key.verify(msg.as_bytes(), &sig).is_ok()
}

pub fn mutate_sdp_fingerprint_one_char(sdp: &str) -> String {
    let mut out = String::with_capacity(sdp.len());
    let mut mutated = false;
    for line in sdp.lines() {
        if !mutated && line.starts_with("a=fingerprint:") {
            let mut chars: Vec<char> = line.chars().collect();
            if let Some(last) = chars.last_mut() {
                *last = if *last == 'A' { 'B' } else { 'A' };
            }
            out.push_str(&chars.into_iter().collect::<String>());
            out.push_str("\r\n");
            mutated = true;
        } else {
            out.push_str(line);
            out.push_str("\r\n");
        }
    }
    out
}

pub fn sha256_bytes(data: &[u8]) -> [u8; 32] {
    let mut h = Sha256::new();
    h.update(data);
    h.finalize().into()
}

pub fn cpu_time_ms() -> f64 {
    unsafe {
        let mut ru: libc::rusage = std::mem::zeroed();
        if libc::getrusage(libc::RUSAGE_SELF, &mut ru) == 0 {
            let u = (ru.ru_utime.tv_sec as f64) * 1000.0 + (ru.ru_utime.tv_usec as f64) / 1000.0;
            let s = (ru.ru_stime.tv_sec as f64) * 1000.0 + (ru.ru_stime.tv_usec as f64) / 1000.0;
            return u + s;
        }
    }
    0.0
}

#[cfg(target_os = "macos")]
pub fn current_rss_mb() -> f64 {
    unsafe {
        let mut info: libc::mach_task_basic_info_data_t = std::mem::zeroed();
        let mut count = libc::MACH_TASK_BASIC_INFO_COUNT;
        #[allow(deprecated)]
        let task = libc::mach_task_self();
        let kr = libc::task_info(
            task,
            libc::MACH_TASK_BASIC_INFO,
            (&mut info as *mut libc::mach_task_basic_info_data_t) as libc::task_info_t,
            &mut count,
        );
        if kr == libc::KERN_SUCCESS {
            return (info.resident_size as f64) / (1024.0 * 1024.0);
        }
    }
    0.0
}

#[cfg(not(target_os = "macos"))]
pub fn current_rss_mb() -> f64 {
    0.0
}

pub fn percentile_95(samples: &mut [f64]) -> f64 {
    if samples.is_empty() {
        return 0.0;
    }
    samples.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
    let idx = ((samples.len() - 1) as f64 * 0.95) as usize;
    samples[idx]
}

/// Deterministic UDP impairment proxy (packet loss, jitter, bandwidth cap, hard outage).
pub struct UdpImpairmentConfig {
    pub loss_percent: f64,
    pub jitter_max_ms: u64,
    pub bandwidth_kbps: Option<u64>,
    pub dropped: Arc<AtomicBool>,
    pub forwarded_packets: Arc<AtomicU64>,
}

pub async fn spawn_udp_impairment_bridge(
    listen_a: SocketAddr,
    target_b: SocketAddr,
    cfg: UdpImpairmentConfig,
) -> std::io::Result<SocketAddr> {
    let sock_a = Arc::new(UdpSocket::bind(listen_a).await?);
    let sock_b = Arc::new(UdpSocket::bind("127.0.0.1:0").await?);
    let bound_a = sock_a.local_addr()?;

    let peer_a: Arc<tokio::sync::RwLock<Option<SocketAddr>>> =
        Arc::new(tokio::sync::RwLock::new(None));

    // A -> B
    {
        let sock_a_r = Arc::clone(&sock_a);
        let sock_b_w = Arc::clone(&sock_b);
        let peer_a_w = Arc::clone(&peer_a);
        let dropped = Arc::clone(&cfg.dropped);
        let fwd = Arc::clone(&cfg.forwarded_packets);
        let loss = cfg.loss_percent;
        let jitter = cfg.jitter_max_ms;
        let bw = cfg.bandwidth_kbps;

        tokio::spawn(async move {
            let mut buf = vec![0u8; 65535];
            let mut last_send = Instant::now();
            while let Ok((n, src)) = sock_a_r.recv_from(&mut buf).await {
                {
                    let mut g = peer_a_w.write().await;
                    *g = Some(src);
                }
                if dropped.load(Ordering::Relaxed) {
                    continue;
                }
                if loss > 0.0 && rand::thread_rng().gen_range(0.0..100.0) < loss {
                    continue;
                }
                if let Some(kbps) = bw {
                    let bits = (n as u64) * 8;
                    let delay_us = (bits * 1000) / kbps.max(1);
                    let elapsed = last_send.elapsed();
                    let req = Duration::from_micros(delay_us);
                    if req > elapsed {
                        tokio::time::sleep(req - elapsed).await;
                    }
                    last_send = Instant::now();
                }
                if jitter > 0 {
                    let j = rand::thread_rng().gen_range(0..=jitter);
                    if j > 0 {
                        tokio::time::sleep(Duration::from_millis(j)).await;
                    }
                }
                let _ = sock_b_w.send_to(&buf[..n], target_b).await;
                fwd.fetch_add(1, Ordering::Relaxed);
            }
        });
    }

    // B -> A
    {
        let sock_a_w = Arc::clone(&sock_a);
        let sock_b_r = Arc::clone(&sock_b);
        let peer_a_r = Arc::clone(&peer_a);
        let dropped = Arc::clone(&cfg.dropped);
        let fwd = Arc::clone(&cfg.forwarded_packets);
        let loss = cfg.loss_percent;
        let jitter = cfg.jitter_max_ms;

        tokio::spawn(async move {
            let mut buf = vec![0u8; 65535];
            while let Ok((n, _src)) = sock_b_r.recv_from(&mut buf).await {
                if dropped.load(Ordering::Relaxed) {
                    continue;
                }
                if loss > 0.0 && rand::thread_rng().gen_range(0.0..100.0) < loss {
                    continue;
                }
                if jitter > 0 {
                    let j = rand::thread_rng().gen_range(0..=jitter);
                    if j > 0 {
                        tokio::time::sleep(Duration::from_millis(j)).await;
                    }
                }
                if let Some(dest) = *peer_a_r.read().await {
                    let _ = sock_a_w.send_to(&buf[..n], dest).await;
                    fwd.fetch_add(1, Ordering::Relaxed);
                }
            }
        });
    }

    Ok(bound_a)
}

fn hex_encode(bytes: &[u8]) -> String {
    const HEX: &[u8; 16] = b"0123456789abcdef";
    let mut s = String::with_capacity(bytes.len() * 2);
    for &b in bytes {
        s.push(HEX[(b >> 4) as usize] as char);
        s.push(HEX[(b & 0xf) as usize] as char);
    }
    s
}

fn hex_decode(s: &str) -> Option<Vec<u8>> {
    if s.len() % 2 != 0 {
        return None;
    }
    let mut out = Vec::with_capacity(s.len() / 2);
    let bytes = s.as_bytes();
    for i in (0..bytes.len()).step_by(2) {
        let hi = (bytes[i] as char).to_digit(16)? as u8;
        let lo = (bytes[i + 1] as char).to_digit(16)? as u8;
        out.push((hi << 4) | lo);
    }
    Some(out)
}

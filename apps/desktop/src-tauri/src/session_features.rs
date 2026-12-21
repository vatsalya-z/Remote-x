//! Safe Rust helpers for permission-gated Clipboard Sync and File Transfer
//! over WebRTC DataChannels (`clipboard` and `file-transfer`).

use remotex_core::{CoreError, CoreResult};
use remotex_transport::qos::BulkChunkFrame;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::path::{Path, PathBuf};

/// Hard safety limit for clipboard UTF-8 text (64 KiB).
pub const MAX_CLIPBOARD_BYTES: usize = 64 * 1024;
/// Hard safety limit per transferred file over LAN DataChannel (25 MiB).
pub const MAX_FILE_TRANSFER_BYTES: usize = 25 * 1024 * 1024;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ClipboardSyncMessage {
    pub text: String,
    pub sha256: String,
    pub timestamp_unix_ms: i64,
}

impl ClipboardSyncMessage {
    pub fn from_text(text: String) -> CoreResult<Self> {
        if text.len() > MAX_CLIPBOARD_BYTES {
            return Err(CoreError::InvalidInput(format!(
                "Clipboard text exceeds {MAX_CLIPBOARD_BYTES} bytes limit"
            )));
        }
        let sha256 = sha256_hex(text.as_bytes());
        Ok(Self {
            text,
            sha256,
            timestamp_unix_ms: chrono::Utc::now().timestamp_millis(),
        })
    }

    pub fn verify(&self) -> bool {
        self.text.len() <= MAX_CLIPBOARD_BYTES && sha256_hex(self.text.as_bytes()) == self.sha256
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct FileTransferHeader {
    pub file_name: String,
    pub size_bytes: u64,
    pub sha256: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ReceivedFileDto {
    pub file_name: String,
    pub saved_path: String,
    pub size_bytes: u64,
    pub sha256_verified: bool,
    pub received_at: String,
}

pub fn sha256_hex(bytes: &[u8]) -> String {
    let digest = Sha256::digest(bytes);
    let mut out = String::with_capacity(64);
    for b in digest {
        use std::fmt::Write;
        let _ = write!(&mut out, "{b:02x}");
    }
    out
}

/// Strips directory traversal, slashes, control chars, and reserves safe basename characters.
pub fn sanitize_transfer_filename(raw: &str) -> String {
    let normalized = raw.replace('\\', "/");
    let base = normalized.rsplit('/').next().unwrap_or("received-file");
    let mut clean = String::with_capacity(base.len().min(128));
    for ch in base.chars() {
        if ch.is_ascii_control()
            || matches!(ch, '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|')
        {
            clean.push('_');
        } else {
            clean.push(ch);
        }
        if clean.len() >= 120 {
            break;
        }
    }
    let trimmed = clean.trim().trim_matches('.');
    if trimmed.is_empty() {
        "received-file.bin".to_string()
    } else {
        trimmed.to_string()
    }
}

/// Serializes `[4-byte BE header_len][JSON FileTransferHeader][raw file bytes]`.
pub fn encode_file_envelope(file_name: &str, data: &[u8]) -> CoreResult<Vec<u8>> {
    if data.len() > MAX_FILE_TRANSFER_BYTES {
        return Err(CoreError::InvalidInput(format!(
            "File exceeds {MAX_FILE_TRANSFER_BYTES} byte transfer limit"
        )));
    }
    let header = FileTransferHeader {
        file_name: sanitize_transfer_filename(file_name),
        size_bytes: data.len() as u64,
        sha256: sha256_hex(data),
    };
    let header_json = serde_json::to_vec(&header)
        .map_err(|e| CoreError::Internal(format!("Serialize file header failed: {e}")))?;
    let mut out = Vec::with_capacity(4 + header_json.len() + data.len());
    out.extend_from_slice(&(header_json.len() as u32).to_be_bytes());
    out.extend_from_slice(&header_json);
    out.extend_from_slice(data);
    Ok(out)
}

/// Parses and SHA-256 verifies a complete file envelope payload.
pub fn decode_and_verify_file_envelope(
    payload: &[u8],
) -> CoreResult<(FileTransferHeader, Vec<u8>)> {
    if payload.len() < 4 {
        return Err(CoreError::InvalidInput("File envelope truncated".into()));
    }
    let header_len = u32::from_be_bytes(
        payload[0..4]
            .try_into()
            .map_err(|_| CoreError::InvalidInput("Invalid header length".into()))?,
    ) as usize;
    if header_len == 0 || header_len > 16 * 1024 || 4 + header_len > payload.len() {
        return Err(CoreError::InvalidInput(
            "Invalid file envelope header".into(),
        ));
    }
    let mut header: FileTransferHeader = serde_json::from_slice(&payload[4..4 + header_len])
        .map_err(|e| CoreError::InvalidInput(format!("Malformed file header JSON: {e}")))?;
    header.file_name = sanitize_transfer_filename(&header.file_name);
    let data = payload[4 + header_len..].to_vec();
    if data.len() > MAX_FILE_TRANSFER_BYTES || data.len() as u64 != header.size_bytes {
        return Err(CoreError::InvalidInput(
            "File payload size mismatch or exceeds safety cap".into(),
        ));
    }
    if sha256_hex(&data) != header.sha256 {
        return Err(CoreError::InvalidInput(
            "File SHA-256 integrity verification failed".into(),
        ));
    }
    Ok((header, data))
}

/// Returns a non-overwriting destination path inside `dir`.
pub fn unique_destination_path(dir: &Path, sanitized_name: &str) -> PathBuf {
    let candidate = dir.join(sanitized_name);
    if !candidate.exists() {
        return candidate;
    }
    let path = Path::new(sanitized_name);
    let stem = path
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("received-file");
    let ext = path.extension().and_then(|e| e.to_str());
    for idx in 1..1000u32 {
        let name = match ext {
            Some(ext) if !ext.is_empty() => format!("{stem}-{idx}.{ext}"),
            _ => format!("{stem}-{idx}"),
        };
        let next = dir.join(name);
        if !next.exists() {
            return next;
        }
    }
    dir.join(format!("{stem}-{}", uuid::Uuid::new_v4()))
}

/// Default safe save folder (`~/Downloads/RemoteX Received`).
pub fn received_files_dir() -> PathBuf {
    if let Ok(home) = std::env::var("HOME") {
        PathBuf::from(home)
            .join("Downloads")
            .join("RemoteX Received")
    } else if let Ok(profile) = std::env::var("USERPROFILE") {
        PathBuf::from(profile)
            .join("Downloads")
            .join("RemoteX Received")
    } else {
        std::env::temp_dir().join("RemoteX Received")
    }
}

/// Bounded in-memory reassembler for chunked `BulkChunkFrame` transfers.
#[derive(Default)]
pub struct BulkTransferReassembler {
    in_flight: HashMap<u32, (u32, Vec<Option<bytes::Bytes>>)>,
}

impl BulkTransferReassembler {
    pub fn push_chunk(&mut self, frame: BulkChunkFrame) -> CoreResult<Option<Vec<u8>>> {
        if frame.total_chunks == 0 || frame.chunk_index >= frame.total_chunks {
            return Err(CoreError::InvalidInput("Invalid chunk indices".into()));
        }
        let max_chunks = (MAX_FILE_TRANSFER_BYTES + 16 * 1024).div_ceil(16 * 1024 - 12) as u32 + 2;
        if frame.total_chunks > max_chunks {
            return Err(CoreError::InvalidInput(
                "Incoming file exceeds maximum allowed chunk count".into(),
            ));
        }
        // Keep at most 4 concurrent transfers in memory (8 GB RAM safe).
        if !self.in_flight.contains_key(&frame.transfer_id) && self.in_flight.len() >= 4 {
            return Err(CoreError::InvalidInput(
                "Too many concurrent incoming file transfers".into(),
            ));
        }
        let entry = self
            .in_flight
            .entry(frame.transfer_id)
            .or_insert_with(|| (frame.total_chunks, vec![None; frame.total_chunks as usize]));
        if entry.0 != frame.total_chunks {
            self.in_flight.remove(&frame.transfer_id);
            return Err(CoreError::InvalidInput("Inconsistent total_chunks".into()));
        }
        entry.1[frame.chunk_index as usize] = Some(frame.payload);
        if entry.1.iter().all(Option::is_some) {
            let (_, chunks) = self.in_flight.remove(&frame.transfer_id).expect("present");
            let total_len: usize = chunks
                .iter()
                .filter_map(|c| c.as_ref().map(|b| b.len()))
                .sum();
            let mut out = Vec::with_capacity(total_len);
            for chunk in chunks.into_iter().flatten() {
                out.extend_from_slice(&chunk);
            }
            return Ok(Some(out));
        }
        Ok(None)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sanitizes_traversal_and_unsafe_filenames() {
        assert_eq!(sanitize_transfer_filename("../../etc/passwd"), "passwd");
        assert_eq!(
            sanitize_transfer_filename("C:\\temp\\a:b*?.txt"),
            "a_b__.txt"
        );
        assert_eq!(sanitize_transfer_filename("..."), "received-file.bin");
    }

    #[test]
    fn file_envelope_and_bulk_reassembly_roundtrip_with_sha256_check() {
        let data = vec![0x42u8; 40_000];
        let env = encode_file_envelope("../notes.txt", &data).expect("encode");
        let frames = BulkChunkFrame::split_payload(7, &env);
        assert!(frames.len() >= 3);

        let mut reasm = BulkTransferReassembler::default();
        let mut completed = None;
        for f in frames {
            if let Some(full) = reasm.push_chunk(f).expect("chunk ok") {
                completed = Some(full);
            }
        }
        let full = completed.expect("complete transfer");
        let (header, decoded) = decode_and_verify_file_envelope(&full).expect("verify ok");
        assert_eq!(header.file_name, "notes.txt");
        assert_eq!(decoded, data);

        // Tamper 1 byte -> SHA-256 rejection
        let mut bad = full;
        let last = bad.len() - 1;
        bad[last] ^= 0x01;
        assert!(decode_and_verify_file_envelope(&bad).is_err());
    }

    #[test]
    fn clipboard_message_validates_hash_and_size_cap() {
        let msg = ClipboardSyncMessage::from_text("hello RemoteX".into()).expect("ok");
        assert!(msg.verify());

        let mut tampered = msg;
        tampered.text.push('!');
        assert!(!tampered.verify());

        let oversized = "x".repeat(MAX_CLIPBOARD_BYTES + 1);
        assert!(ClipboardSyncMessage::from_text(oversized).is_err());
    }
}

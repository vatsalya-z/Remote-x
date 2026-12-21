//! Strict 3-tier QoS DataChannel scheduler with 16 KiB SCTP chunking and
//! `buffered_amount()` backpressure (remediating the 64 KiB burst failure observed in PoC #4).

use bytes::Bytes;
use serde::{Deserialize, Serialize};
use std::collections::VecDeque;

/// Maximum SCTP DataChannel payload per send (`16 KiB`) per PoC #4 empirical finding.
pub const MAX_SCTP_CHUNK_BYTES: usize = 16 * 1024;
/// Bulk (`file-transfer`) pauses when channel `buffered_amount()` exceeds 64 KiB.
pub const BULK_HIGH_WATERMARK_BYTES: usize = 64 * 1024;
/// Hard ceiling across SCTP buffered queue.
pub const SCTP_HARD_CAP_BYTES: usize = 256 * 1024;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum ChannelKind {
    InputReliable,
    InputUnreliable,
    Telemetry,
    Clipboard,
    FileTransfer,
}

impl ChannelKind {
    pub fn label(&self) -> &'static str {
        match self {
            Self::InputReliable => "input-reliable",
            Self::InputUnreliable => "input-unreliable",
            Self::Telemetry => "telemetry",
            Self::Clipboard => "clipboard",
            Self::FileTransfer => "file-transfer",
        }
    }

    /// Lower number = higher priority (`0` = realtime input/telemetry, `1` = clipboard, `2` = bulk).
    pub fn priority_tier(&self) -> u8 {
        match self {
            Self::InputReliable | Self::InputUnreliable | Self::Telemetry => 0,
            Self::Clipboard => 1,
            Self::FileTransfer => 2,
        }
    }
}

/// Wire framing for chunked bulk messages sent over `file-transfer`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct BulkChunkFrame {
    pub transfer_id: u32,
    pub chunk_index: u32,
    pub total_chunks: u32,
    pub payload: Bytes,
}

impl BulkChunkFrame {
    pub const HEADER_LEN: usize = 12;

    pub fn encode(&self) -> Bytes {
        let mut out = Vec::with_capacity(Self::HEADER_LEN + self.payload.len());
        out.extend_from_slice(&self.transfer_id.to_be_bytes());
        out.extend_from_slice(&self.chunk_index.to_be_bytes());
        out.extend_from_slice(&self.total_chunks.to_be_bytes());
        out.extend_from_slice(&self.payload);
        Bytes::from(out)
    }

    pub fn decode(raw: &[u8]) -> Option<Self> {
        if raw.len() < Self::HEADER_LEN {
            return None;
        }
        let transfer_id = u32::from_be_bytes(raw[0..4].try_into().ok()?);
        let chunk_index = u32::from_be_bytes(raw[4..8].try_into().ok()?);
        let total_chunks = u32::from_be_bytes(raw[8..12].try_into().ok()?);
        let payload = Bytes::copy_from_slice(&raw[12..]);
        Some(Self {
            transfer_id,
            chunk_index,
            total_chunks,
            payload,
        })
    }

    /// Splits an arbitrary binary payload into `MAX_SCTP_CHUNK_BYTES`-safe framed chunks.
    pub fn split_payload(transfer_id: u32, data: &[u8]) -> Vec<Self> {
        let max_data = MAX_SCTP_CHUNK_BYTES - Self::HEADER_LEN;
        if data.is_empty() {
            return vec![Self {
                transfer_id,
                chunk_index: 0,
                total_chunks: 1,
                payload: Bytes::new(),
            }];
        }
        let total = data.len().div_ceil(max_data) as u32;
        data.chunks(max_data)
            .enumerate()
            .map(|(idx, slice)| Self {
                transfer_id,
                chunk_index: idx as u32,
                total_chunks: total,
                payload: Bytes::copy_from_slice(slice),
            })
            .collect()
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct QueuedOutboundMessage {
    pub channel: ChannelKind,
    pub payload: Bytes,
}

/// Priority scheduler guaranteeing realtime input/telemetry preempts bulk file transfers.
#[derive(Debug, Default)]
pub struct PriorityChannelScheduler {
    tier0: VecDeque<QueuedOutboundMessage>,
    tier1: VecDeque<QueuedOutboundMessage>,
    tier2: VecDeque<QueuedOutboundMessage>,
}

impl PriorityChannelScheduler {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn enqueue(&mut self, channel: ChannelKind, payload: Bytes) {
        let msg = QueuedOutboundMessage { channel, payload };
        match channel.priority_tier() {
            0 => self.tier0.push_back(msg),
            1 => self.tier1.push_back(msg),
            _ => self.tier2.push_back(msg),
        }
    }

    pub fn enqueue_bulk_file(&mut self, transfer_id: u32, data: &[u8]) {
        for chunk in BulkChunkFrame::split_payload(transfer_id, data) {
            self.enqueue(ChannelKind::FileTransfer, chunk.encode());
        }
    }

    /// Pops the highest-priority eligible message respecting `buffered_amount` backpressure.
    pub fn next_eligible(&mut self, bulk_buffered_amount: usize) -> Option<QueuedOutboundMessage> {
        if let Some(m) = self.tier0.pop_front() {
            return Some(m);
        }
        if bulk_buffered_amount <= SCTP_HARD_CAP_BYTES {
            if let Some(m) = self.tier1.pop_front() {
                return Some(m);
            }
        }
        if bulk_buffered_amount <= BULK_HIGH_WATERMARK_BYTES {
            if let Some(m) = self.tier2.pop_front() {
                return Some(m);
            }
        }
        None
    }

    pub fn pending_count(&self) -> usize {
        self.tier0.len() + self.tier1.len() + self.tier2.len()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn input_preempts_bulk_transfer_and_chunks_respect_16kib_cap() {
        let mut sched = PriorityChannelScheduler::new();
        let big = vec![0x5Au8; 256 * 1024];
        sched.enqueue_bulk_file(7, &big);
        assert!(sched.pending_count() >= 16);

        // Enqueue high-priority input while bulk buffer is congested (>64 KiB)
        sched.enqueue(ChannelKind::InputReliable, Bytes::from_static(b"keydown"));

        let first = sched
            .next_eligible(BULK_HIGH_WATERMARK_BYTES + 1024)
            .expect("tier0 must preempt");
        assert_eq!(first.channel, ChannelKind::InputReliable);

        // Bulk pauses under backpressure
        assert!(sched
            .next_eligible(BULK_HIGH_WATERMARK_BYTES + 1024)
            .is_none());

        // Bulk resumes once buffer drains; every chunk fits within MAX_SCTP_CHUNK_BYTES
        let chunk = sched.next_eligible(1024).expect("bulk resumes");
        assert_eq!(chunk.channel, ChannelKind::FileTransfer);
        assert!(chunk.payload.len() <= MAX_SCTP_CHUNK_BYTES);
        let decoded = BulkChunkFrame::decode(&chunk.payload).expect("decode chunk");
        assert_eq!(decoded.transfer_id, 7);
        assert_eq!(decoded.chunk_index, 0);
    }
}

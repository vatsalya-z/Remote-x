//! Pure-Rust RFC 6184 H.264 RTP depacketizer assembling Single NALU, STAP-A, and FU-A
//! packets into complete Annex-B access units (`00 00 00 01` start codes).

use webrtc::rtp::packet::Packet as RtpPacket;

const START_CODE: [u8; 4] = [0, 0, 0, 1];

#[derive(Debug, Default)]
pub struct H264RtpDepacketizer {
    current_au: Vec<u8>,
    fu_buffer: Vec<u8>,
    fu_in_progress: bool,
    last_timestamp: Option<u32>,
    last_seq: Option<u16>,
    au_corrupted: bool,
    corrupted_aus_dropped: u64,
}

impl H264RtpDepacketizer {
    pub fn new() -> Self {
        Self::default()
    }

    /// Returns and resets the number of corrupted access units discarded due to RTP loss.
    pub fn take_corrupted_dropped(&mut self) -> u64 {
        let count = self.corrupted_aus_dropped;
        self.corrupted_aus_dropped = 0;
        count
    }

    /// Feeds one incoming RTP packet; returns `Some(annexb_access_unit)` whenever a complete,
    /// uncorrupted frame finishes (RTP marker bit set or timestamp advances).
    pub fn push_packet(&mut self, pkt: &RtpPacket) -> Option<Vec<u8>> {
        let payload = pkt.payload.as_ref();
        if payload.is_empty() {
            return None;
        }

        let seq = pkt.header.sequence_number;
        let seq_gap = if let Some(prev_seq) = self.last_seq {
            let diff = seq.wrapping_sub(prev_seq);
            diff > 1 && diff < 1000
        } else {
            false
        };
        self.last_seq = Some(seq);

        let ts = pkt.header.timestamp;
        let mut completed: Option<Vec<u8>> = None;
        if let Some(prev_ts) = self.last_timestamp {
            if ts != prev_ts {
                if !self.current_au.is_empty() {
                    if self.au_corrupted {
                        self.current_au.clear();
                        self.corrupted_aus_dropped = self.corrupted_aus_dropped.saturating_add(1);
                    } else {
                        completed = Some(std::mem::take(&mut self.current_au));
                    }
                }
                self.au_corrupted = false;
                self.fu_buffer.clear();
                self.fu_in_progress = false;
            } else if seq_gap {
                self.au_corrupted = true;
                self.fu_buffer.clear();
                self.fu_in_progress = false;
            }
        }
        self.last_timestamp = Some(ts);

        let nal_type = payload[0] & 0x1F;
        match nal_type {
            // Single NAL unit packet (types 1..=23)
            1..=23 => {
                self.current_au.extend_from_slice(&START_CODE);
                self.current_au.extend_from_slice(payload);
            }
            // STAP-A aggregation packet (type 24)
            24 => {
                let mut offset = 1usize;
                while offset + 2 <= payload.len() {
                    let size = u16::from_be_bytes([payload[offset], payload[offset + 1]]) as usize;
                    offset += 2;
                    if size == 0 || offset + size > payload.len() {
                        break;
                    }
                    self.current_au.extend_from_slice(&START_CODE);
                    self.current_au
                        .extend_from_slice(&payload[offset..offset + size]);
                    offset += size;
                }
            }
            // FU-A fragmentation unit (type 28)
            28 => {
                if payload.len() < 2 {
                    return completed;
                }
                let fu_indicator = payload[0];
                let fu_header = payload[1];
                let start_bit = (fu_header & 0x80) != 0;
                let end_bit = (fu_header & 0x40) != 0;
                let reconstructed_hdr = (fu_indicator & 0xE0) | (fu_header & 0x1F);

                if start_bit {
                    self.fu_buffer.clear();
                    self.fu_buffer.push(reconstructed_hdr);
                    self.fu_buffer.extend_from_slice(&payload[2..]);
                    self.fu_in_progress = true;
                } else if self.fu_in_progress {
                    self.fu_buffer.extend_from_slice(&payload[2..]);
                } else {
                    self.au_corrupted = true;
                }

                if end_bit && self.fu_in_progress {
                    self.current_au.extend_from_slice(&START_CODE);
                    self.current_au.extend_from_slice(&self.fu_buffer);
                    self.fu_buffer.clear();
                    self.fu_in_progress = false;
                }
            }
            _ => {}
        }

        if pkt.header.marker {
            if self.au_corrupted {
                self.current_au.clear();
                self.fu_buffer.clear();
                self.fu_in_progress = false;
                self.au_corrupted = false;
                self.corrupted_aus_dropped = self.corrupted_aus_dropped.saturating_add(1);
                return completed;
            }
            if !self.current_au.is_empty() {
                return Some(std::mem::take(&mut self.current_au));
            }
        }
        completed
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use bytes::Bytes;
    use remotex_video::parse_annexb_nalus;
    use webrtc::rtp::header::Header;

    #[test]
    fn reassembles_stap_a_and_fua_into_valid_annexb() {
        let mut depkt = H264RtpDepacketizer::new();

        // STAP-A carrying SPS + PPS
        let sps = [0x67u8, 0x4D, 0x00, 0x2A];
        let pps = [0x68u8, 0xEE, 0x3C, 0x80];
        let mut stap = vec![24u8];
        stap.extend_from_slice(&(sps.len() as u16).to_be_bytes());
        stap.extend_from_slice(&sps);
        stap.extend_from_slice(&(pps.len() as u16).to_be_bytes());
        stap.extend_from_slice(&pps);
        assert!(depkt
            .push_packet(&RtpPacket {
                header: Header {
                    sequence_number: 1,
                    timestamp: 9000,
                    marker: false,
                    ..Default::default()
                },
                payload: Bytes::from(stap),
            })
            .is_none());

        // FU-A fragmenting an IDR slice (type 5, NRI=3 => indicator 0x7C)
        let fua_start = vec![0x7C, 0x85, 0x11, 0x22];
        let fua_end = vec![0x7C, 0x45, 0x33, 0x44];
        assert!(depkt
            .push_packet(&RtpPacket {
                header: Header {
                    sequence_number: 2,
                    timestamp: 9000,
                    marker: false,
                    ..Default::default()
                },
                payload: Bytes::from(fua_start),
            })
            .is_none());

        let au = depkt
            .push_packet(&RtpPacket {
                header: Header {
                    sequence_number: 3,
                    timestamp: 9000,
                    marker: true,
                    ..Default::default()
                },
                payload: Bytes::from(fua_end),
            })
            .expect("completed AU");

        let nalus = parse_annexb_nalus(&au);
        assert_eq!(nalus.len(), 3);
        assert_eq!(nalus[0], &sps);
        assert_eq!(nalus[1], &pps);
        assert_eq!(nalus[2], &[0x65, 0x11, 0x22, 0x33, 0x44]);
    }

    #[test]
    fn drops_corrupted_fua_when_rtp_sequence_gap_occurs() {
        let mut depkt = H264RtpDepacketizer::new();

        // Start FU-A packet seq=10
        assert!(depkt
            .push_packet(&RtpPacket {
                header: Header {
                    sequence_number: 10,
                    timestamp: 18000,
                    marker: false,
                    ..Default::default()
                },
                payload: Bytes::from(vec![0x7C, 0x85, 0xAA, 0xBB]),
            })
            .is_none());

        // Middle packet seq=11 dropped -> end packet arrives with seq=12
        assert!(depkt
            .push_packet(&RtpPacket {
                header: Header {
                    sequence_number: 12,
                    timestamp: 18000,
                    marker: true,
                    ..Default::default()
                },
                payload: Bytes::from(vec![0x7C, 0x45, 0xCC, 0xDD]),
            })
            .is_none());
        assert!(depkt.take_corrupted_dropped() >= 1);

        // Next complete frame (seq=13, single NALU) reassembles cleanly
        let clean = depkt
            .push_packet(&RtpPacket {
                header: Header {
                    sequence_number: 13,
                    timestamp: 21000,
                    marker: true,
                    ..Default::default()
                },
                payload: Bytes::from(vec![0x65, 0x01, 0x02]),
            })
            .expect("clean next AU");
        assert_eq!(parse_annexb_nalus(&clean), vec![&[0x65, 0x01, 0x02][..]]);
    }
}

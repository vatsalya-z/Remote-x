//! Cross-platform H.264 video codec contracts, pure-Rust color conversion,
//! AVCC/Annex-B NALU formatting, congestion frame pacing, and licensing policy.

use remotex_capture::{CapturedFrame, PixelFormat};
use remotex_core::{CoreError, CoreResult};
use serde::{Deserialize, Serialize};

/// Commercial licensing policy note per ADR-008.
/// Never bundle GPL-licensed x264 inside proprietary RemoteX builds.
pub const OPENH264_FALLBACK_POLICY: &str =
    "Cisco OpenH264 (BSD-2-Clause) is the approved software H.264 fallback when hardware encoders/decoders (VideoToolbox / Media Foundation / VA-API / NVENC) are unavailable. GPL x264 is prohibited in commercial proprietary builds.";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum H264PacketFormat {
    /// Start-code delimited (`00 00 00 01` or `00 00 01`). Required by RTP/WebRTC packetizers.
    AnnexB,
    /// Length-prefixed AVCC NALUs (ISO/IEC 14496-15). Used internally by VideoToolbox / MP4.
    Avcc,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct EncoderConfig {
    pub width: u32,
    pub height: u32,
    pub target_fps: u32,
    pub bitrate_bps: u32,
    pub keyframe_interval_frames: u32,
}

impl EncoderConfig {
    pub fn new_1080p(target_fps: u32, bitrate_bps: u32) -> Self {
        Self {
            width: 1920,
            height: 1080,
            target_fps: target_fps.max(1),
            bitrate_bps: bitrate_bps.max(200_000),
            keyframe_interval_frames: target_fps.max(1) * 2,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct EncodedPacket {
    pub data: Vec<u8>,
    pub format: H264PacketFormat,
    pub is_keyframe: bool,
    pub timestamp_us: u64,
    pub sequence: u64,
    pub sps: Option<Vec<u8>>,
    pub pps: Option<Vec<u8>>,
    pub encode_latency_us: u64,
    pub hardware_accelerated: bool,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DecodedFrame {
    pub width: u32,
    pub height: u32,
    pub pixel_format: PixelFormat,
    pub stride_y: usize,
    pub stride_uv: usize,
    pub data: Vec<u8>,
    pub timestamp_us: u64,
    pub decode_latency_us: u64,
    pub hardware_accelerated: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct VideoCodecBackendInfo {
    pub backend_name: String,
    pub hardware_accelerated: bool,
    pub verified_on_hardware: bool,
    pub licensing_note: String,
}

pub trait VideoEncoder: Send {
    fn backend_info(&self) -> VideoCodecBackendInfo;
    fn encode(&mut self, frame: &CapturedFrame) -> CoreResult<Option<EncodedPacket>>;
    fn set_bitrate_bps(&mut self, bitrate_bps: u32) -> CoreResult<()>;
    fn request_keyframe(&mut self) -> CoreResult<()>;
    fn set_max_encode_width(&mut self, _max_width: u32) {}
    fn flush(&mut self) -> CoreResult<Vec<EncodedPacket>>;
}

pub trait VideoDecoder: Send {
    fn backend_info(&self) -> VideoCodecBackendInfo;
    fn decode(&mut self, packet: &EncodedPacket) -> CoreResult<Option<DecodedFrame>>;
}

/// Converts packed 32-bit BGRA frames into studio-swing BT.709 NV12 (Y plane + interleaved UV).
pub fn bgra_to_nv12_bt709(
    bgra: &[u8],
    width: u32,
    height: u32,
    src_stride: usize,
) -> CoreResult<Vec<u8>> {
    if width == 0 || height == 0 || !width.is_multiple_of(2) || !height.is_multiple_of(2) {
        return Err(CoreError::InvalidInput(
            "NV12 conversion requires non-zero even width and height".to_string(),
        ));
    }
    let w = width as usize;
    let h = height as usize;
    let min_stride = w * 4;
    if src_stride < min_stride {
        return Err(CoreError::InvalidInput(
            "BGRA source stride is smaller than width * 4".to_string(),
        ));
    }
    if bgra.len() < src_stride * (h - 1) + min_stride {
        return Err(CoreError::InvalidInput(
            "BGRA buffer length is smaller than required dimensions".to_string(),
        ));
    }

    let y_size = w * h;
    let uv_size = y_size / 2;
    let mut out = vec![0u8; y_size + uv_size];
    let (y_plane, uv_plane) = out.split_at_mut(y_size);

    for row_pair in 0..(h / 2) {
        let row0 = row_pair * 2;
        let row1 = row0 + 1;
        let s0 = &bgra[row0 * src_stride..row0 * src_stride + min_stride];
        let s1 = &bgra[row1 * src_stride..row1 * src_stride + min_stride];
        let (y0_row, y1_row) = y_plane[row0 * w..row0 * w + 2 * w].split_at_mut(w);
        let uv_row = &mut uv_plane[row_pair * w..(row_pair + 1) * w];
        for col_pair in 0..(w / 2) {
            let cx0 = col_pair * 2;
            let cx1 = cx0 + 1;
            let p0 = cx0 * 4;
            let p1 = p0 + 4;

            let b00 = i32::from(s0[p0]);
            let g00 = i32::from(s0[p0 + 1]);
            let r00 = i32::from(s0[p0 + 2]);
            let b01 = i32::from(s0[p1]);
            let g01 = i32::from(s0[p1 + 1]);
            let r01 = i32::from(s0[p1 + 2]);
            let b10 = i32::from(s1[p0]);
            let g10 = i32::from(s1[p0 + 1]);
            let r10 = i32::from(s1[p0 + 2]);
            let b11 = i32::from(s1[p1]);
            let g11 = i32::from(s1[p1 + 1]);
            let r11 = i32::from(s1[p1 + 2]);

            // BT.709 limited range: Y = 16 + (47*R + 157*G + 16*B + 128) >> 8
            y0_row[cx0] =
                (16 + ((47 * r00 + 157 * g00 + 16 * b00 + 128) >> 8)).clamp(16, 235) as u8;
            y0_row[cx1] =
                (16 + ((47 * r01 + 157 * g01 + 16 * b01 + 128) >> 8)).clamp(16, 235) as u8;
            y1_row[cx0] =
                (16 + ((47 * r10 + 157 * g10 + 16 * b10 + 128) >> 8)).clamp(16, 235) as u8;
            y1_row[cx1] =
                (16 + ((47 * r11 + 157 * g11 + 16 * b11 + 128) >> 8)).clamp(16, 235) as u8;

            let b = (b00 + b01 + b10 + b11) >> 2;
            let g = (g00 + g01 + g10 + g11) >> 2;
            let r = (r00 + r01 + r10 + r11) >> 2;
            // BT.709 limited range Cb/Cr (coefficients sum to 0 so neutral gray/white => U=128, V=128)
            let u = 128 + ((-26 * r - 86 * g + 112 * b + 128) >> 8);
            let v = 128 + ((112 * r - 102 * g - 10 * b + 128) >> 8);
            uv_row[cx0] = u.clamp(16, 240) as u8;
            uv_row[cx1] = v.clamp(16, 240) as u8;
        }
    }

    Ok(out)
}

#[inline]
fn sample_bilinear_bgr(
    s0: &[u8],
    s1: &[u8],
    p0: usize,
    p1: usize,
    wx: i32,
    wy: i32,
) -> (i32, i32, i32) {
    let iwx = 256 - wx;
    let iwy = 256 - wy;
    let b_top = i32::from(s0[p0]) * iwx + i32::from(s0[p1]) * wx;
    let b_bot = i32::from(s1[p0]) * iwx + i32::from(s1[p1]) * wx;
    let g_top = i32::from(s0[p0 + 1]) * iwx + i32::from(s0[p1 + 1]) * wx;
    let g_bot = i32::from(s1[p0 + 1]) * iwx + i32::from(s1[p1 + 1]) * wx;
    let r_top = i32::from(s0[p0 + 2]) * iwx + i32::from(s0[p1 + 2]) * wx;
    let r_bot = i32::from(s1[p0 + 2]) * iwx + i32::from(s1[p1 + 2]) * wx;
    (
        (b_top * iwy + b_bot * wy + 32768) >> 16,
        (g_top * iwy + g_bot * wy + 32768) >> 16,
        (r_top * iwy + r_bot * wy + 32768) >> 16,
    )
}

/// Converts (and downscales with fixed-point bilinear filtering) packed 32-bit BGRA frames
/// into studio-swing BT.709 NV12 in a single 2x2 block pass to preserve crisp 1px text strokes.
pub fn bgra_downscale_to_nv12_bt709(
    bgra: &[u8],
    src_w: u32,
    src_h: u32,
    src_stride: usize,
    dst_w: u32,
    dst_h: u32,
) -> CoreResult<Vec<u8>> {
    if src_w == 0 || src_h == 0 {
        return Err(CoreError::InvalidInput(
            "BGRA source dimensions must be non-zero".to_string(),
        ));
    }
    if dst_w == 0 || dst_h == 0 || !dst_w.is_multiple_of(2) || !dst_h.is_multiple_of(2) {
        return Err(CoreError::InvalidInput(
            "NV12 destination dimensions must be non-zero and even".to_string(),
        ));
    }
    let min_src_stride = src_w as usize * 4;
    if src_stride < min_src_stride {
        return Err(CoreError::InvalidInput(
            "BGRA source stride is smaller than src_w * 4".to_string(),
        ));
    }
    if bgra.len() < src_stride * (src_h as usize - 1) + min_src_stride {
        return Err(CoreError::InvalidInput(
            "BGRA buffer length is smaller than required source dimensions".to_string(),
        ));
    }
    if src_w == dst_w && src_h == dst_h {
        return bgra_to_nv12_bt709(bgra, dst_w, dst_h, src_stride);
    }

    let dw = dst_w as usize;
    let dh = dst_h as usize;
    let sw = src_w as usize;
    let sh = src_h as usize;
    let y_size = dw * dh;
    let uv_size = y_size / 2;
    let mut out = vec![0u8; y_size + uv_size];
    let (y_plane, uv_plane) = out.split_at_mut(y_size);

    let mut x_map = Vec::with_capacity(dw);
    for col in 0..dw {
        let fx = if dw > 1 && sw > 1 {
            (col * (sw - 1) * 256) / (dw - 1)
        } else {
            0
        };
        let sx0 = fx >> 8;
        let sx1 = (sx0 + 1).min(sw - 1);
        let wx = (fx & 0xFF) as i32;
        x_map.push((sx0 * 4, sx1 * 4, wx));
    }

    for row_pair in 0..(dh / 2) {
        let row_a = row_pair * 2;
        let row_b = row_a + 1;

        let fy_a = if dh > 1 && sh > 1 {
            (row_a * (sh - 1) * 256) / (dh - 1)
        } else {
            0
        };
        let sy_a0 = fy_a >> 8;
        let sy_a1 = (sy_a0 + 1).min(sh - 1);
        let wy_a = (fy_a & 0xFF) as i32;
        let sa0 = &bgra[sy_a0 * src_stride..sy_a0 * src_stride + min_src_stride];
        let sa1 = &bgra[sy_a1 * src_stride..sy_a1 * src_stride + min_src_stride];

        let fy_b = if dh > 1 && sh > 1 {
            (row_b * (sh - 1) * 256) / (dh - 1)
        } else {
            0
        };
        let sy_b0 = fy_b >> 8;
        let sy_b1 = (sy_b0 + 1).min(sh - 1);
        let wy_b = (fy_b & 0xFF) as i32;
        let sb0 = &bgra[sy_b0 * src_stride..sy_b0 * src_stride + min_src_stride];
        let sb1 = &bgra[sy_b1 * src_stride..sy_b1 * src_stride + min_src_stride];

        let (ya_row, yb_row) = y_plane[row_a * dw..row_a * dw + 2 * dw].split_at_mut(dw);
        let uv_row = &mut uv_plane[row_pair * dw..(row_pair + 1) * dw];

        for col_pair in 0..(dw / 2) {
            let cx0 = col_pair * 2;
            let cx1 = cx0 + 1;
            let (p0a, p0b, wx0) = x_map[cx0];
            let (p1a, p1b, wx1) = x_map[cx1];

            let (b00, g00, r00) = sample_bilinear_bgr(sa0, sa1, p0a, p0b, wx0, wy_a);
            let (b01, g01, r01) = sample_bilinear_bgr(sa0, sa1, p1a, p1b, wx1, wy_a);
            let (b10, g10, r10) = sample_bilinear_bgr(sb0, sb1, p0a, p0b, wx0, wy_b);
            let (b11, g11, r11) = sample_bilinear_bgr(sb0, sb1, p1a, p1b, wx1, wy_b);

            ya_row[cx0] =
                (16 + ((47 * r00 + 157 * g00 + 16 * b00 + 128) >> 8)).clamp(16, 235) as u8;
            ya_row[cx1] =
                (16 + ((47 * r01 + 157 * g01 + 16 * b01 + 128) >> 8)).clamp(16, 235) as u8;
            yb_row[cx0] =
                (16 + ((47 * r10 + 157 * g10 + 16 * b10 + 128) >> 8)).clamp(16, 235) as u8;
            yb_row[cx1] =
                (16 + ((47 * r11 + 157 * g11 + 16 * b11 + 128) >> 8)).clamp(16, 235) as u8;

            let b = (b00 + b01 + b10 + b11) >> 2;
            let g = (g00 + g01 + g10 + g11) >> 2;
            let r = (r00 + r01 + r10 + r11) >> 2;
            let u = 128 + ((-26 * r - 86 * g + 112 * b + 128) >> 8);
            let v = 128 + ((112 * r - 102 * g - 10 * b + 128) >> 8);
            uv_row[cx0] = u.clamp(16, 240) as u8;
            uv_row[cx1] = v.clamp(16, 240) as u8;
        }
    }

    Ok(out)
}

/// Converts length-prefixed AVCC H.264 NAL units into Annex-B (`00 00 00 01` start codes),
/// optionally prepending SPS and PPS parameter sets (e.g., before an IDR keyframe).
pub fn avcc_to_annexb(
    avcc: &[u8],
    nal_length_size: usize,
    prepend_sps_pps: Option<(&[u8], &[u8])>,
) -> CoreResult<Vec<u8>> {
    if !(1..=4).contains(&nal_length_size) {
        return Err(CoreError::InvalidInput(
            "AVCC nal_length_size must be in 1..=4".to_string(),
        ));
    }
    let mut out = Vec::with_capacity(avcc.len() + 64);
    if let Some((sps, pps)) = prepend_sps_pps {
        if !sps.is_empty() {
            out.extend_from_slice(&[0, 0, 0, 1]);
            out.extend_from_slice(sps);
        }
        if !pps.is_empty() {
            out.extend_from_slice(&[0, 0, 0, 1]);
            out.extend_from_slice(pps);
        }
    }

    let mut offset = 0usize;
    while offset < avcc.len() {
        if offset + nal_length_size > avcc.len() {
            return Err(CoreError::InvalidInput(
                "Truncated AVCC NAL unit length header".to_string(),
            ));
        }
        let mut nal_len = 0usize;
        for b in &avcc[offset..offset + nal_length_size] {
            nal_len = (nal_len << 8) | usize::from(*b);
        }
        offset += nal_length_size;
        if nal_len == 0 || offset + nal_len > avcc.len() {
            return Err(CoreError::InvalidInput(
                "Invalid or truncated AVCC NAL unit payload".to_string(),
            ));
        }
        out.extend_from_slice(&[0, 0, 0, 1]);
        out.extend_from_slice(&avcc[offset..offset + nal_len]);
        offset += nal_len;
    }
    Ok(out)
}

/// Parses Annex-B (`00 00 00 01` or `00 00 01`) byte stream into individual raw NALU slices.
pub fn parse_annexb_nalus(annexb: &[u8]) -> Vec<&[u8]> {
    let mut positions: Vec<(usize, usize)> = Vec::new();
    let mut i = 0usize;
    while i + 3 <= annexb.len() {
        if i + 4 <= annexb.len()
            && annexb[i] == 0
            && annexb[i + 1] == 0
            && annexb[i + 2] == 0
            && annexb[i + 3] == 1
        {
            positions.push((i, 4));
            i += 4;
        } else if annexb[i] == 0 && annexb[i + 1] == 0 && annexb[i + 2] == 1 {
            positions.push((i, 3));
            i += 3;
        } else {
            i += 1;
        }
    }

    let mut nalus = Vec::with_capacity(positions.len());
    for (idx, &(start, sc_len)) in positions.iter().enumerate() {
        let payload_start = start + sc_len;
        let payload_end = positions
            .get(idx + 1)
            .map(|&(next_start, _)| next_start)
            .unwrap_or(annexb.len());
        if payload_start < payload_end {
            nalus.push(&annexb[payload_start..payload_end]);
        }
    }
    nalus
}

/// Extracts the first SPS (NAL type 7) and PPS (NAL type 8) found in an Annex-B access unit.
pub fn extract_sps_pps_from_annexb(annexb: &[u8]) -> (Option<Vec<u8>>, Option<Vec<u8>>) {
    let mut sps = None;
    let mut pps = None;
    for nalu in parse_annexb_nalus(annexb) {
        let nal_type = nalu[0] & 0x1F;
        if nal_type == 7 && sps.is_none() {
            sps = Some(nalu.to_vec());
        } else if nal_type == 8 && pps.is_none() {
            pps = Some(nalu.to_vec());
        }
    }
    (sps, pps)
}

/// Returns true if the Annex-B access unit contains an H.264 IDR slice (NAL type 5).
pub fn contains_idr_nalu(annexb: &[u8]) -> bool {
    parse_annexb_nalus(annexb)
        .iter()
        .any(|nalu| (nalu[0] & 0x1F) == 5)
}

/// Converts Annex-B VCL NALUs (slice types 1..=5) into 4-byte big-endian length-prefixed
/// AVCC sample bytes required by WebCodecs `VideoDecoder` when `description` is set.
pub fn annexb_to_avcc_vcl(annexb: &[u8]) -> Vec<u8> {
    let mut out = Vec::with_capacity(annexb.len());
    for nalu in parse_annexb_nalus(annexb) {
        let nal_type = nalu[0] & 0x1F;
        if (1..=5).contains(&nal_type) {
            out.extend_from_slice(&(nalu.len() as u32).to_be_bytes());
            out.extend_from_slice(nalu);
        }
    }
    out
}

/// Builds an ISO/IEC 14496-15 `AVCDecoderConfigurationRecord` required by WebCodecs
/// `VideoDecoderConfig.description` for H.264 streams.
pub fn build_avcc_extradata(sps: &[u8], pps: &[u8]) -> CoreResult<Vec<u8>> {
    if sps.len() < 4 || (sps[0] & 0x1F) != 7 {
        return Err(CoreError::InvalidInput(
            "SPS must be at least 4 bytes starting with NAL type 7".to_string(),
        ));
    }
    if pps.is_empty() || (pps[0] & 0x1F) != 8 {
        return Err(CoreError::InvalidInput(
            "PPS must be non-empty starting with NAL type 8".to_string(),
        ));
    }

    let mut out = Vec::with_capacity(11 + sps.len() + pps.len());
    out.push(0x01); // configurationVersion
    out.push(sps[1]); // AVCProfileIndication
    out.push(sps[2]); // profile_compatibility
    out.push(sps[3]); // AVCLevelIndication
    out.push(0xFF); // 6 bits reserved + lengthSizeMinusOne=3 (4-byte lengths)
    out.push(0xE1); // 3 bits reserved + numOfSequenceParameterSets=1
    out.extend_from_slice(&(sps.len() as u16).to_be_bytes());
    out.extend_from_slice(sps);
    out.push(0x01); // numOfPictureParameterSets=1
    out.extend_from_slice(&(pps.len() as u16).to_be_bytes());
    out.extend_from_slice(pps);
    Ok(out)
}

/// Adaptive frame pacer dropping non-essential frames under transport congestion
/// and flagging a recovery IDR keyframe after prolonged drop bursts.
#[derive(Debug, Clone)]
pub struct CongestionFramePacer {
    min_frame_interval_us: u64,
    last_sent_ts_us: Option<u64>,
    high_watermark_bytes: usize,
    consecutive_drops: u32,
    keyframe_needed: bool,
    total_dropped: u64,
}

impl CongestionFramePacer {
    pub fn new(target_fps: u32, high_watermark_bytes: usize) -> Self {
        let fps = target_fps.max(1) as u64;
        Self {
            min_frame_interval_us: 1_000_000 / fps,
            last_sent_ts_us: None,
            high_watermark_bytes: high_watermark_bytes.max(16 * 1024),
            consecutive_drops: 0,
            keyframe_needed: true,
            total_dropped: 0,
        }
    }

    pub fn should_encode(&mut self, frame_ts_us: u64, queued_transport_bytes: usize) -> bool {
        if queued_transport_bytes > self.high_watermark_bytes {
            self.consecutive_drops = self.consecutive_drops.saturating_add(1);
            self.total_dropped = self.total_dropped.saturating_add(1);
            if self.consecutive_drops >= 3 {
                self.keyframe_needed = true;
            }
            return false;
        }
        if let Some(last) = self.last_sent_ts_us {
            if frame_ts_us.saturating_sub(last) < (self.min_frame_interval_us * 8) / 10 {
                self.total_dropped = self.total_dropped.saturating_add(1);
                return false;
            }
        }
        self.last_sent_ts_us = Some(frame_ts_us);
        self.consecutive_drops = 0;
        true
    }

    pub fn set_target_fps(&mut self, target_fps: u32) {
        self.min_frame_interval_us = 1_000_000 / target_fps.max(1) as u64;
    }

    pub fn take_keyframe_needed(&mut self) -> bool {
        let needed = self.keyframe_needed;
        self.keyframe_needed = false;
        needed
    }

    pub fn total_dropped(&self) -> u64 {
        self.total_dropped
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn bgra_to_nv12_converts_solid_white_and_rejects_odd_dimensions() {
        let bgra = [255u8, 255, 255, 255].repeat(4 * 4);
        let nv12 = bgra_to_nv12_bt709(&bgra, 4, 4, 16).expect("nv12");
        assert_eq!(nv12.len(), 4 * 4 + 4 * 2);
        // White in BT.709 limited range: Y=235, U=128, V=128
        assert_eq!(nv12[0], 235);
        assert_eq!(nv12[16], 128);
        assert_eq!(nv12[17], 128);
        assert!(bgra_to_nv12_bt709(&bgra, 3, 4, 12).is_err());
    }

    #[test]
    fn avcc_annexb_roundtrip_sps_pps_and_extradata() {
        let sps = [0x67u8, 0x4D, 0x00, 0x2A, 0x95, 0xA8];
        let pps = [0x68u8, 0xEE, 0x3C, 0x80];
        let idr = [0x65u8, 0x88, 0x84, 0x00, 0x11];

        let mut avcc = Vec::new();
        avcc.extend_from_slice(&(idr.len() as u32).to_be_bytes());
        avcc.extend_from_slice(&idr);

        let annexb = avcc_to_annexb(&avcc, 4, Some((&sps, &pps))).expect("annexb");
        let nalus = parse_annexb_nalus(&annexb);
        assert_eq!(nalus.len(), 3);
        assert!(contains_idr_nalu(&annexb));

        let (obs_sps, obs_pps) = extract_sps_pps_from_annexb(&annexb);
        assert_eq!(obs_sps.as_deref(), Some(&sps[..]));
        assert_eq!(obs_pps.as_deref(), Some(&pps[..]));

        let extradata = build_avcc_extradata(&sps, &pps).expect("extradata");
        assert_eq!(extradata[0], 0x01);
        assert_eq!(extradata[1], 0x4D);
        assert_eq!(extradata[3], 0x2A);
        assert_eq!(extradata[4], 0xFF);
        assert_eq!(extradata[5], 0xE1);

        let avcc_vcl = annexb_to_avcc_vcl(&annexb);
        assert_eq!(avcc_vcl.len(), 4 + idr.len());
        assert_eq!(&avcc_vcl[..4], &(idr.len() as u32).to_be_bytes());
        assert_eq!(&avcc_vcl[4..], &idr);
    }

    #[test]
    fn congestion_pacer_drops_under_backpressure_and_requests_recovery_idr() {
        let mut pacer = CongestionFramePacer::new(30, 64 * 1024);
        assert!(pacer.take_keyframe_needed());
        assert!(pacer.should_encode(0, 0));
        // Too soon after 0us (< 26.6ms)
        assert!(!pacer.should_encode(10_000, 0));
        // High transport queue triggers drop burst -> keyframe_needed
        assert!(!pacer.should_encode(40_000, 128 * 1024));
        assert!(!pacer.should_encode(80_000, 128 * 1024));
        assert!(!pacer.should_encode(120_000, 128 * 1024));
        assert!(pacer.take_keyframe_needed());
        assert!(pacer.should_encode(160_000, 1024));
        assert_eq!(pacer.total_dropped(), 4);
    }

    #[test]
    fn bgra_downscale_to_nv12_handles_4x4_to_2x2_white() {
        let bgra = [255u8, 255, 255, 255].repeat(4 * 4);
        let nv12 = bgra_downscale_to_nv12_bt709(&bgra, 4, 4, 16, 2, 2).expect("downscale");
        assert_eq!(nv12.len(), 2 * 2 + 2);
        assert_eq!(nv12[0], 235);
        assert_eq!(nv12[4], 128);
        assert_eq!(nv12[5], 128);
        assert!(bgra_downscale_to_nv12_bt709(&bgra, 4, 4, 16, 3, 2).is_err());
    }

    #[test]
    fn bgra_downscale_bilinear_preserves_thin_vertical_line() {
        // 6x4 black image with a 1px white vertical stripe at x = 1.
        // Nearest-neighbor 6 -> 4 drops x = 1 (samples 0, 1.5->1 or 2, 3, 4.5->4 or 5);
        // bilinear preserves visible luminance in destination column 1.
        let mut bgra = vec![0u8; 6 * 4 * 4];
        for row in 0..4 {
            let off = (row * 6 + 1) * 4;
            bgra[off] = 255;
            bgra[off + 1] = 255;
            bgra[off + 2] = 255;
            bgra[off + 3] = 255;
        }
        let nv12 = bgra_downscale_to_nv12_bt709(&bgra, 6, 4, 6 * 4, 4, 4).expect("bilinear");
        assert!(
            nv12[1] > 30,
            "expected thin stroke preserved, got Y={}",
            nv12[1]
        );
        assert!(
            nv12[5] > 30,
            "expected thin stroke preserved on row 1, got Y={}",
            nv12[5]
        );
    }

    #[test]
    fn congestion_pacer_updates_target_fps_dynamically() {
        let mut pacer = CongestionFramePacer::new(60, 64 * 1024);
        assert!(pacer.should_encode(0, 0));
        assert!(pacer.should_encode(20_000, 0));
        pacer.set_target_fps(15); // interval ~66.6ms
        assert!(!pacer.should_encode(40_000, 0));
        assert!(pacer.should_encode(90_000, 0));
    }
}

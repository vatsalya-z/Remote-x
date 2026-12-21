//! Stateful Apple VideoToolbox hardware H.264 encoder & decoder adapters.
//! Hardware acceleration booleans are always queried live from VideoToolbox.

use remotex_capture::CapturedFrame;
#[cfg(target_os = "macos")]
use remotex_capture::PixelFormat;
use remotex_core::{CoreError, CoreResult};
#[cfg(target_os = "macos")]
use remotex_video::{bgra_to_nv12_bt709, H264PacketFormat};
use remotex_video::{
    DecodedFrame, EncodedPacket, EncoderConfig, VideoCodecBackendInfo, VideoDecoder, VideoEncoder,
    OPENH264_FALLBACK_POLICY,
};

#[cfg(target_os = "macos")]
use crate::ffi::{
    c_buf_to_string, rx_macos_vt_decoded_output_free, rx_macos_vt_decoder_create,
    rx_macos_vt_decoder_decode_annexb, rx_macos_vt_decoder_destroy,
    rx_macos_vt_decoder_is_hardware, rx_macos_vt_encoded_output_free, rx_macos_vt_encoder_create,
    rx_macos_vt_encoder_destroy, rx_macos_vt_encoder_encode_nv12, rx_macos_vt_encoder_set_bitrate,
    RxMacDecodedOutput, RxMacEncodedOutput, RxMacVtDecoderHandle, RxMacVtEncoderHandle,
};
#[cfg(target_os = "macos")]
use std::ffi::c_char;

pub struct MacOsVideoToolboxEncoder {
    #[cfg(target_os = "macos")]
    handle: *mut RxMacVtEncoderHandle,
    #[cfg_attr(not(target_os = "macos"), allow(dead_code))]
    config: EncoderConfig,
    hardware_accelerated: bool,
    force_next_keyframe: bool,
    #[cfg_attr(not(target_os = "macos"), allow(dead_code))]
    sequence: u64,
}

unsafe impl Send for MacOsVideoToolboxEncoder {}

impl MacOsVideoToolboxEncoder {
    pub fn new(config: &EncoderConfig) -> CoreResult<Self> {
        #[cfg(target_os = "macos")]
        {
            let mut hw = false;
            let mut err_buf = [0 as c_char; 512];
            let handle = unsafe {
                rx_macos_vt_encoder_create(
                    config.width,
                    config.height,
                    config.target_fps,
                    config.bitrate_bps,
                    config.keyframe_interval_frames,
                    &mut hw,
                    err_buf.as_mut_ptr(),
                    err_buf.len() as u32,
                )
            };
            if handle.is_null() {
                return Err(CoreError::CapabilityUnavailable(format!(
                    "VideoToolbox encoder creation failed: {}",
                    c_buf_to_string(&err_buf)
                )));
            }
            Ok(Self {
                handle,
                config: config.clone(),
                hardware_accelerated: hw,
                force_next_keyframe: true,
                sequence: 0,
            })
        }
        #[cfg(not(target_os = "macos"))]
        {
            let _ = config;
            Err(CoreError::CapabilityUnavailable(
                "VideoToolbox encoder is only available on macOS".to_string(),
            ))
        }
    }
}

impl VideoEncoder for MacOsVideoToolboxEncoder {
    fn backend_info(&self) -> VideoCodecBackendInfo {
        VideoCodecBackendInfo {
            backend_name: "Apple VideoToolbox H.264 Encoder".to_string(),
            hardware_accelerated: self.hardware_accelerated,
            verified_on_hardware: self.hardware_accelerated,
            licensing_note: OPENH264_FALLBACK_POLICY.to_string(),
        }
    }

    fn encode(&mut self, frame: &CapturedFrame) -> CoreResult<Option<EncodedPacket>> {
        #[cfg(target_os = "macos")]
        {
            if frame.width > 0
                && frame.height > 0
                && (frame.width != self.config.width || frame.height != self.config.height)
            {
                let mut next_cfg = self.config.clone();
                next_cfg.width = frame.width;
                next_cfg.height = frame.height;
                let mut hw = false;
                let mut err_buf = [0 as c_char; 512];
                let new_handle = unsafe {
                    rx_macos_vt_encoder_create(
                        next_cfg.width,
                        next_cfg.height,
                        next_cfg.target_fps,
                        next_cfg.bitrate_bps,
                        next_cfg.keyframe_interval_frames,
                        &mut hw,
                        err_buf.as_mut_ptr(),
                        err_buf.len() as u32,
                    )
                };
                if new_handle.is_null() {
                    return Err(CoreError::CapabilityUnavailable(format!(
                        "VideoToolbox reconfigure ({}x{}) failed: {}",
                        next_cfg.width,
                        next_cfg.height,
                        c_buf_to_string(&err_buf)
                    )));
                }
                if !self.handle.is_null() {
                    unsafe { rx_macos_vt_encoder_destroy(self.handle) };
                }
                self.handle = new_handle;
                self.config = next_cfg;
                self.hardware_accelerated = hw;
                self.force_next_keyframe = true;
            }

            let (nv12_owned, stride_y, stride_uv) = match frame.pixel_format {
                PixelFormat::Nv12 => (None, frame.stride_y_or_bgra, frame.stride_uv),
                PixelFormat::Bgra8 => {
                    let converted = bgra_to_nv12_bt709(
                        &frame.data,
                        frame.width,
                        frame.height,
                        frame.stride_y_or_bgra,
                    )?;
                    (Some(converted), frame.width as usize, frame.width as usize)
                }
            };
            let nv12_ref = nv12_owned.as_deref().unwrap_or(&frame.data);

            let force_kf = self.force_next_keyframe;
            self.force_next_keyframe = false;

            let mut out = RxMacEncodedOutput {
                annexb_data: std::ptr::null_mut(),
                annexb_len: 0,
                sps_data: std::ptr::null_mut(),
                sps_len: 0,
                pps_data: std::ptr::null_mut(),
                pps_len: 0,
                is_keyframe: false,
                hardware_accelerated: false,
                encode_latency_us: 0,
            };
            let mut err_buf = [0 as c_char; 512];
            let rc = unsafe {
                rx_macos_vt_encoder_encode_nv12(
                    self.handle,
                    nv12_ref.as_ptr(),
                    nv12_ref.len() as u32,
                    frame.width,
                    frame.height,
                    stride_y as u32,
                    stride_uv as u32,
                    frame.timestamp_us,
                    force_kf,
                    &mut out,
                    err_buf.as_mut_ptr(),
                    err_buf.len() as u32,
                )
            };
            if rc != 0 {
                return Err(CoreError::Internal(format!(
                    "VideoToolbox encode failed ({rc}): {}",
                    c_buf_to_string(&err_buf)
                )));
            }
            if out.annexb_data.is_null() || out.annexb_len == 0 {
                unsafe { rx_macos_vt_encoded_output_free(&mut out) };
                return Ok(None);
            }

            let data = unsafe {
                std::slice::from_raw_parts(out.annexb_data, out.annexb_len as usize).to_vec()
            };
            let sps = if !out.sps_data.is_null() && out.sps_len > 0 {
                Some(unsafe {
                    std::slice::from_raw_parts(out.sps_data, out.sps_len as usize).to_vec()
                })
            } else {
                None
            };
            let pps = if !out.pps_data.is_null() && out.pps_len > 0 {
                Some(unsafe {
                    std::slice::from_raw_parts(out.pps_data, out.pps_len as usize).to_vec()
                })
            } else {
                None
            };

            let seq = self.sequence;
            self.sequence = self.sequence.saturating_add(1);
            let pkt = EncodedPacket {
                data,
                format: H264PacketFormat::AnnexB,
                is_keyframe: out.is_keyframe,
                timestamp_us: frame.timestamp_us,
                sequence: seq,
                sps,
                pps,
                encode_latency_us: out.encode_latency_us,
                hardware_accelerated: out.hardware_accelerated,
            };
            unsafe { rx_macos_vt_encoded_output_free(&mut out) };
            Ok(Some(pkt))
        }
        #[cfg(not(target_os = "macos"))]
        {
            let _ = frame;
            Err(CoreError::CapabilityUnavailable(
                "VideoToolbox encoder is only available on macOS".to_string(),
            ))
        }
    }

    fn set_bitrate_bps(&mut self, bitrate_bps: u32) -> CoreResult<()> {
        #[cfg(target_os = "macos")]
        {
            self.config.bitrate_bps = bitrate_bps.max(100_000);
            let rc =
                unsafe { rx_macos_vt_encoder_set_bitrate(self.handle, bitrate_bps.max(100_000)) };
            if rc != 0 {
                return Err(CoreError::Internal(format!(
                    "VideoToolbox set_bitrate failed with OSStatus {rc}"
                )));
            }
            Ok(())
        }
        #[cfg(not(target_os = "macos"))]
        {
            let _ = bitrate_bps;
            Err(CoreError::CapabilityUnavailable(
                "VideoToolbox encoder is only available on macOS".to_string(),
            ))
        }
    }

    fn request_keyframe(&mut self) -> CoreResult<()> {
        self.force_next_keyframe = true;
        Ok(())
    }

    fn flush(&mut self) -> CoreResult<Vec<EncodedPacket>> {
        Ok(Vec::new())
    }
}

impl Drop for MacOsVideoToolboxEncoder {
    fn drop(&mut self) {
        #[cfg(target_os = "macos")]
        {
            if !self.handle.is_null() {
                unsafe { rx_macos_vt_encoder_destroy(self.handle) };
                self.handle = std::ptr::null_mut();
            }
        }
    }
}

pub struct MacOsVideoToolboxDecoder {
    #[cfg(target_os = "macos")]
    handle: *mut RxMacVtDecoderHandle,
}

unsafe impl Send for MacOsVideoToolboxDecoder {}

impl MacOsVideoToolboxDecoder {
    pub fn new() -> CoreResult<Self> {
        #[cfg(target_os = "macos")]
        {
            let handle = unsafe { rx_macos_vt_decoder_create() };
            if handle.is_null() {
                return Err(CoreError::Internal(
                    "Failed to allocate VideoToolbox decoder handle".to_string(),
                ));
            }
            Ok(Self { handle })
        }
        #[cfg(not(target_os = "macos"))]
        {
            Err(CoreError::CapabilityUnavailable(
                "VideoToolbox decoder is only available on macOS".to_string(),
            ))
        }
    }
}

impl VideoDecoder for MacOsVideoToolboxDecoder {
    fn backend_info(&self) -> VideoCodecBackendInfo {
        #[cfg(target_os = "macos")]
        let hw = unsafe { rx_macos_vt_decoder_is_hardware(self.handle) };
        #[cfg(not(target_os = "macos"))]
        let hw = false;
        VideoCodecBackendInfo {
            backend_name: "Apple VideoToolbox H.264 Decoder".to_string(),
            hardware_accelerated: hw,
            verified_on_hardware: hw,
            licensing_note: OPENH264_FALLBACK_POLICY.to_string(),
        }
    }

    fn decode(&mut self, packet: &EncodedPacket) -> CoreResult<Option<DecodedFrame>> {
        #[cfg(target_os = "macos")]
        {
            if packet.format != H264PacketFormat::AnnexB {
                return Err(CoreError::InvalidInput(
                    "MacOsVideoToolboxDecoder expects Annex-B H.264 packets".to_string(),
                ));
            }
            let mut out = RxMacDecodedOutput {
                nv12_data: std::ptr::null_mut(),
                nv12_len: 0,
                width: 0,
                height: 0,
                stride_y: 0,
                stride_uv: 0,
                hardware_accelerated: false,
                decode_latency_us: 0,
            };
            let mut err_buf = [0 as c_char; 512];
            let rc = unsafe {
                rx_macos_vt_decoder_decode_annexb(
                    self.handle,
                    packet.data.as_ptr(),
                    packet.data.len() as u32,
                    packet.timestamp_us,
                    &mut out,
                    err_buf.as_mut_ptr(),
                    err_buf.len() as u32,
                )
            };
            if rc != 0 {
                return Err(CoreError::Internal(format!(
                    "VideoToolbox decode failed ({rc}): {}",
                    c_buf_to_string(&err_buf)
                )));
            }
            if out.nv12_data.is_null() || out.nv12_len == 0 {
                unsafe { rx_macos_vt_decoded_output_free(&mut out) };
                return Ok(None);
            }
            let data = unsafe {
                std::slice::from_raw_parts(out.nv12_data, out.nv12_len as usize).to_vec()
            };
            let frame = DecodedFrame {
                width: out.width,
                height: out.height,
                pixel_format: PixelFormat::Nv12,
                stride_y: out.stride_y as usize,
                stride_uv: out.stride_uv as usize,
                data,
                timestamp_us: packet.timestamp_us,
                decode_latency_us: out.decode_latency_us,
                hardware_accelerated: out.hardware_accelerated,
            };
            unsafe { rx_macos_vt_decoded_output_free(&mut out) };
            Ok(Some(frame))
        }
        #[cfg(not(target_os = "macos"))]
        {
            let _ = packet;
            Err(CoreError::CapabilityUnavailable(
                "VideoToolbox decoder is only available on macOS".to_string(),
            ))
        }
    }
}

impl Drop for MacOsVideoToolboxDecoder {
    fn drop(&mut self) {
        #[cfg(target_os = "macos")]
        {
            if !self.handle.is_null() {
                unsafe { rx_macos_vt_decoder_destroy(self.handle) };
                self.handle = std::ptr::null_mut();
            }
        }
    }
}

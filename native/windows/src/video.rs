//! Windows Media Foundation H.264 encoder implementation (hardware-first MFT
//! discovery with synchronous software MFT fallback, `ICodecAPI` low-latency tuning,
//! live bitrate control, force-keyframe requests, and honest HIL verification state).
//!
//! `verified_on_hardware` stays `false` until validated on physical Windows 10/11 GPU hardware.

use remotex_capture::CapturedFrame;
#[cfg(not(target_os = "windows"))]
use remotex_core::CoreError;
use remotex_core::CoreResult;
use remotex_video::{
    EncodedPacket, EncoderConfig, VideoCodecBackendInfo, VideoEncoder, OPENH264_FALLBACK_POLICY,
};

#[cfg(any(target_os = "windows", test))]
fn pack_u32_pair(high: u32, low: u32) -> u64 {
    ((high as u64) << 32) | (low as u64)
}

#[cfg(any(target_os = "windows", test))]
fn clamp_even_dimension(dim: u32) -> u32 {
    dim.max(2) & !1u32
}

pub fn probe_hardware_h264_mft_count() -> Option<usize> {
    #[cfg(target_os = "windows")]
    {
        use windows::Win32::Media::MediaFoundation::{
            MFMediaType_Video, MFStartup, MFTEnumEx, MFVideoFormat_H264,
            MFT_CATEGORY_VIDEO_ENCODER, MFT_ENUM_FLAG_HARDWARE, MFT_REGISTER_TYPE_INFO, MF_VERSION,
        };
        use windows::Win32::System::Com::CoTaskMemFree;

        unsafe {
            let _ = MFStartup(MF_VERSION, 0);
            let out_type = MFT_REGISTER_TYPE_INFO {
                guidMajorType: MFMediaType_Video,
                guidSubtype: MFVideoFormat_H264,
            };
            let mut activates = std::ptr::null_mut();
            let mut count = 0u32;
            if MFTEnumEx(
                MFT_CATEGORY_VIDEO_ENCODER,
                MFT_ENUM_FLAG_HARDWARE,
                None,
                Some(&out_type),
                &mut activates,
                &mut count,
            )
            .is_ok()
            {
                if !activates.is_null() {
                    let slice = std::slice::from_raw_parts(activates, count as usize);
                    for a in slice {
                        drop(a.clone());
                    }
                    CoTaskMemFree(Some(activates.cast()));
                }
                Some(count as usize)
            } else {
                Some(0)
            }
        }
    }
    #[cfg(not(target_os = "windows"))]
    {
        None
    }
}

#[cfg(target_os = "windows")]
mod win_impl {
    use super::{clamp_even_dimension, pack_u32_pair};
    use remotex_capture::{CapturedFrame, PixelFormat};
    use remotex_core::{CoreError, CoreResult};
    use remotex_video::{
        bgra_to_nv12_bt709, contains_idr_nalu, extract_sps_pps_from_annexb, EncodedPacket,
        EncoderConfig, H264PacketFormat,
    };
    use std::mem::ManuallyDrop;
    use std::time::Instant;
    use windows::core::Interface;
    use windows::Win32::Foundation::{VARIANT_BOOL, VARIANT_TRUE};
    use windows::Win32::Media::MediaFoundation::{
        eAVEncCommonRateControlMode_CBR, eAVEncH264VProfile_Main, CODECAPI_AVEncCommonMeanBitRate,
        CODECAPI_AVEncCommonRateControlMode, CODECAPI_AVEncMPVGOPSize,
        CODECAPI_AVEncVideoForceKeyFrame, CODECAPI_AVLowLatencyMode, ICodecAPI, IMFActivate,
        IMFMediaType, IMFSample, IMFTransform, MFCreateMediaType, MFCreateMemoryBuffer,
        MFCreateSample, MFMediaType_Video, MFSampleExtension_CleanPoint, MFShutdown, MFStartup,
        MFTEnumEx, MFVideoFormat_H264, MFVideoFormat_NV12, MFVideoInterlace_Progressive,
        MFT_CATEGORY_VIDEO_ENCODER, MFT_ENUM_FLAG_HARDWARE, MFT_ENUM_FLAG_SORTANDFILTER,
        MFT_ENUM_FLAG_SYNCMFT, MFT_MESSAGE_COMMAND_FLUSH, MFT_MESSAGE_NOTIFY_BEGIN_STREAMING,
        MFT_MESSAGE_NOTIFY_START_OF_STREAM, MFT_OUTPUT_DATA_BUFFER,
        MFT_OUTPUT_STREAM_PROVIDES_SAMPLES, MFT_REGISTER_TYPE_INFO, MF_E_TRANSFORM_NEED_MORE_INPUT,
        MF_E_TRANSFORM_STREAM_CHANGE, MF_MT_AVG_BITRATE, MF_MT_FRAME_RATE, MF_MT_FRAME_SIZE,
        MF_MT_INTERLACE_MODE, MF_MT_MAJOR_TYPE, MF_MT_MPEG2_PROFILE, MF_MT_PIXEL_ASPECT_RATIO,
        MF_MT_SUBTYPE, MF_VERSION,
    };
    use windows::Win32::System::Com::{CoInitializeEx, CoTaskMemFree, COINIT_MULTITHREADED};
    use windows::Win32::System::Variant::{
        VARIANT, VARIANT_0, VARIANT_0_0, VARIANT_0_0_0, VT_BOOL, VT_UI4,
    };

    fn variant_u32(val: u32) -> VARIANT {
        VARIANT {
            Anonymous: VARIANT_0 {
                Anonymous: ManuallyDrop::new(VARIANT_0_0 {
                    vt: VT_UI4,
                    wReserved1: 0,
                    wReserved2: 0,
                    wReserved3: 0,
                    Anonymous: VARIANT_0_0_0 { ulVal: val },
                }),
            },
        }
    }

    fn variant_bool(val: bool) -> VARIANT {
        let b: VARIANT_BOOL = if val { VARIANT_TRUE } else { VARIANT_BOOL(0) };
        VARIANT {
            Anonymous: VARIANT_0 {
                Anonymous: ManuallyDrop::new(VARIANT_0_0 {
                    vt: VT_BOOL,
                    wReserved1: 0,
                    wReserved2: 0,
                    wReserved3: 0,
                    Anonymous: VARIANT_0_0_0 { boolVal: b },
                }),
            },
        }
    }

    pub struct MfEncoderInner {
        transform: IMFTransform,
        codec_api: Option<ICodecAPI>,
        provides_samples: bool,
        output_buf_size: u32,
        pub hardware_accelerated: bool,
        pub hw_mft_count: usize,
        pub config: EncoderConfig,
        mf_started: bool,
        force_next_keyframe: bool,
        sequence: u64,
    }

    unsafe impl Send for MfEncoderInner {}

    impl MfEncoderInner {
        pub fn new(raw_cfg: &EncoderConfig) -> CoreResult<Self> {
            let mut config = raw_cfg.clone();
            config.width = clamp_even_dimension(config.width);
            config.height = clamp_even_dimension(config.height);
            config.target_fps = config.target_fps.max(1);
            config.bitrate_bps = config.bitrate_bps.max(100_000);
            config.keyframe_interval_frames = config.keyframe_interval_frames.max(1);

            unsafe {
                let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
                MFStartup(MF_VERSION, 0)
                    .map_err(|e| CoreError::Internal(format!("MFStartup failed: {e}")))?;

                let (transform, hw_count, is_hw) = match activate_h264_encoder(true) {
                    Ok((t, count)) => (t, count, true),
                    Err(_) => {
                        let (t, _) = activate_h264_encoder(false).map_err(|e| {
                            let _ = MFShutdown();
                            CoreError::CapabilityUnavailable(format!(
                                "No Windows Media Foundation H.264 encoder MFT available: {e}"
                            ))
                        })?;
                        (t, 0, false)
                    }
                };

                let codec_api = transform.cast::<ICodecAPI>().ok();
                if let Some(api) = codec_api.as_ref() {
                    let _ = api.SetValue(&CODECAPI_AVLowLatencyMode, &variant_bool(true));
                    let _ = api.SetValue(
                        &CODECAPI_AVEncCommonRateControlMode,
                        &variant_u32(eAVEncCommonRateControlMode_CBR.0 as u32),
                    );
                    let _ = api.SetValue(
                        &CODECAPI_AVEncCommonMeanBitRate,
                        &variant_u32(config.bitrate_bps),
                    );
                    let _ = api.SetValue(
                        &CODECAPI_AVEncMPVGOPSize,
                        &variant_u32(config.keyframe_interval_frames),
                    );
                }

                if let Err(e) = configure_media_types(&transform, &config) {
                    let _ = MFShutdown();
                    return Err(e);
                }

                let stream_info = transform.GetOutputStreamInfo(0).map_err(|e| {
                    let _ = MFShutdown();
                    CoreError::Internal(format!("GetOutputStreamInfo failed: {e}"))
                })?;
                let provides_samples =
                    (stream_info.dwFlags & (MFT_OUTPUT_STREAM_PROVIDES_SAMPLES.0 as u32)) != 0;
                let output_buf_size = stream_info
                    .cbSize
                    .max((config.width * config.height).max(256 * 1024));

                let _ = transform.ProcessMessage(MFT_MESSAGE_NOTIFY_BEGIN_STREAMING, 0);
                let _ = transform.ProcessMessage(MFT_MESSAGE_NOTIFY_START_OF_STREAM, 0);

                Ok(Self {
                    transform,
                    codec_api,
                    provides_samples,
                    output_buf_size,
                    hardware_accelerated: is_hw,
                    hw_mft_count: hw_count,
                    config,
                    mf_started: true,
                    force_next_keyframe: true,
                    sequence: 0,
                })
            }
        }

        pub fn encode(&mut self, frame: &CapturedFrame) -> CoreResult<Option<EncodedPacket>> {
            let fw = clamp_even_dimension(frame.width);
            let fh = clamp_even_dimension(frame.height);
            if fw != self.config.width || fh != self.config.height {
                let mut next_cfg = self.config.clone();
                next_cfg.width = fw;
                next_cfg.height = fh;
                let rebuilt = Self::new(&next_cfg)?;
                *self = rebuilt;
            }

            let t0 = Instant::now();
            let nv12_owned = match frame.pixel_format {
                PixelFormat::Nv12 => None,
                PixelFormat::Bgra8 => Some(bgra_to_nv12_bt709(
                    &frame.data,
                    self.config.width,
                    self.config.height,
                    frame.stride_y_or_bgra,
                )?),
            };
            let nv12_bytes = nv12_owned.as_deref().unwrap_or(&frame.data);

            unsafe {
                if self.force_next_keyframe {
                    if let Some(api) = self.codec_api.as_ref() {
                        let _ = api.SetValue(&CODECAPI_AVEncVideoForceKeyFrame, &variant_u32(1));
                    }
                    self.force_next_keyframe = false;
                }

                let in_buf = MFCreateMemoryBuffer(nv12_bytes.len() as u32).map_err(|e| {
                    CoreError::Internal(format!("MFCreateMemoryBuffer failed: {e}"))
                })?;
                let mut dst_ptr: *mut u8 = std::ptr::null_mut();
                in_buf.Lock(&mut dst_ptr, None, None).map_err(|e| {
                    CoreError::Internal(format!("IMFMediaBuffer::Lock failed: {e}"))
                })?;
                std::ptr::copy_nonoverlapping(nv12_bytes.as_ptr(), dst_ptr, nv12_bytes.len());
                in_buf.Unlock().map_err(|e| {
                    CoreError::Internal(format!("IMFMediaBuffer::Unlock failed: {e}"))
                })?;
                in_buf
                    .SetCurrentLength(nv12_bytes.len() as u32)
                    .map_err(|e| CoreError::Internal(format!("SetCurrentLength failed: {e}")))?;

                let sample = MFCreateSample()
                    .map_err(|e| CoreError::Internal(format!("MFCreateSample failed: {e}")))?;
                sample.AddBuffer(&in_buf).map_err(|e| {
                    CoreError::Internal(format!("IMFSample::AddBuffer failed: {e}"))
                })?;
                // Media Foundation timestamps use 100-nanosecond ticks.
                sample
                    .SetSampleTime((frame.timestamp_us.saturating_mul(10)) as i64)
                    .map_err(|e| CoreError::Internal(format!("SetSampleTime failed: {e}")))?;
                let duration_hns = 10_000_000i64 / i64::from(self.config.target_fps);
                let _ = sample.SetSampleDuration(duration_hns);

                self.transform
                    .ProcessInput(0, &sample, 0)
                    .map_err(|e| CoreError::Internal(format!("MFT ProcessInput failed: {e}")))?;

                let pkt = self.drain_one_output(frame.timestamp_us, t0)?;
                Ok(pkt)
            }
        }

        unsafe fn drain_one_output(
            &mut self,
            timestamp_us: u64,
            started: Instant,
        ) -> CoreResult<Option<EncodedPacket>> {
            loop {
                let sample_opt: Option<IMFSample> = if self.provides_samples {
                    None
                } else {
                    let out_sample = MFCreateSample().map_err(|e| {
                        CoreError::Internal(format!("MFCreateSample(output) failed: {e}"))
                    })?;
                    let out_buf = MFCreateMemoryBuffer(self.output_buf_size).map_err(|e| {
                        CoreError::Internal(format!("MFCreateMemoryBuffer(output) failed: {e}"))
                    })?;
                    out_sample.AddBuffer(&out_buf).map_err(|e| {
                        CoreError::Internal(format!("AddBuffer(output) failed: {e}"))
                    })?;
                    Some(out_sample)
                };

                let mut output_buffers = [MFT_OUTPUT_DATA_BUFFER {
                    dwStreamID: 0,
                    pSample: ManuallyDrop::new(sample_opt),
                    dwStatus: 0,
                    pEvents: ManuallyDrop::new(None),
                }];
                let mut status: u32 = 0;

                match self
                    .transform
                    .ProcessOutput(0, &mut output_buffers, &mut status)
                {
                    Ok(()) => {
                        let sample = ManuallyDrop::take(&mut output_buffers[0].pSample);
                        let _ = ManuallyDrop::take(&mut output_buffers[0].pEvents);
                        if let Some(s) = sample {
                            let buf = s.ConvertToContiguousBuffer().map_err(|e| {
                                CoreError::Internal(format!(
                                    "ConvertToContiguousBuffer failed: {e}"
                                ))
                            })?;
                            let mut src_ptr: *mut u8 = std::ptr::null_mut();
                            let mut cur_len: u32 = 0;
                            buf.Lock(&mut src_ptr, None, Some(&mut cur_len))
                                .map_err(|e| {
                                    CoreError::Internal(format!("Output buffer Lock failed: {e}"))
                                })?;
                            let data = if !src_ptr.is_null() && cur_len > 0 {
                                std::slice::from_raw_parts(src_ptr, cur_len as usize).to_vec()
                            } else {
                                Vec::new()
                            };
                            let _ = buf.Unlock();
                            if data.is_empty() {
                                return Ok(None);
                            }

                            let clean_point = s
                                .GetUINT32(&MFSampleExtension_CleanPoint)
                                .map(|v| v != 0)
                                .unwrap_or(false);
                            let (sps, pps) = extract_sps_pps_from_annexb(&data);
                            let is_keyframe = clean_point || contains_idr_nalu(&data);
                            let seq = self.sequence;
                            self.sequence = self.sequence.saturating_add(1);

                            return Ok(Some(EncodedPacket {
                                data,
                                format: H264PacketFormat::AnnexB,
                                is_keyframe,
                                timestamp_us,
                                sequence: seq,
                                sps,
                                pps,
                                encode_latency_us: started.elapsed().as_micros() as u64,
                                hardware_accelerated: self.hardware_accelerated,
                            }));
                        }
                        return Ok(None);
                    }
                    Err(e) if e.code() == MF_E_TRANSFORM_NEED_MORE_INPUT => {
                        let _ = ManuallyDrop::take(&mut output_buffers[0].pSample);
                        let _ = ManuallyDrop::take(&mut output_buffers[0].pEvents);
                        return Ok(None);
                    }
                    Err(e) if e.code() == MF_E_TRANSFORM_STREAM_CHANGE => {
                        let _ = ManuallyDrop::take(&mut output_buffers[0].pSample);
                        let _ = ManuallyDrop::take(&mut output_buffers[0].pEvents);
                        configure_media_types(&self.transform, &self.config)?;
                        continue;
                    }
                    Err(e) => {
                        let _ = ManuallyDrop::take(&mut output_buffers[0].pSample);
                        let _ = ManuallyDrop::take(&mut output_buffers[0].pEvents);
                        return Err(CoreError::Internal(format!(
                            "MFT ProcessOutput failed: {e}"
                        )));
                    }
                }
            }
        }

        pub fn set_bitrate_bps(&mut self, bitrate_bps: u32) -> CoreResult<()> {
            let clamped = bitrate_bps.max(100_000);
            self.config.bitrate_bps = clamped;
            if let Some(api) = self.codec_api.as_ref() {
                unsafe {
                    api.SetValue(&CODECAPI_AVEncCommonMeanBitRate, &variant_u32(clamped))
                        .map_err(|e| {
                            CoreError::Internal(format!("ICodecAPI bitrate update failed: {e}"))
                        })?;
                }
            }
            Ok(())
        }

        pub fn request_keyframe(&mut self) -> CoreResult<()> {
            self.force_next_keyframe = true;
            Ok(())
        }

        pub fn flush(&mut self) -> CoreResult<Vec<EncodedPacket>> {
            unsafe {
                let _ = self.transform.ProcessMessage(MFT_MESSAGE_COMMAND_FLUSH, 0);
            }
            Ok(Vec::new())
        }
    }

    impl Drop for MfEncoderInner {
        fn drop(&mut self) {
            if self.mf_started {
                unsafe {
                    let _ = MFShutdown();
                }
                self.mf_started = false;
            }
        }
    }

    unsafe fn activate_h264_encoder(hardware: bool) -> CoreResult<(IMFTransform, usize)> {
        let out_type = MFT_REGISTER_TYPE_INFO {
            guidMajorType: MFMediaType_Video,
            guidSubtype: MFVideoFormat_H264,
        };
        let flags = if hardware {
            MFT_ENUM_FLAG_HARDWARE | MFT_ENUM_FLAG_SORTANDFILTER
        } else {
            MFT_ENUM_FLAG_SYNCMFT | MFT_ENUM_FLAG_SORTANDFILTER
        };
        let mut activates: *mut Option<IMFActivate> = std::ptr::null_mut();
        let mut count = 0u32;
        MFTEnumEx(
            MFT_CATEGORY_VIDEO_ENCODER,
            flags,
            None,
            Some(&out_type),
            &mut activates,
            &mut count,
        )
        .map_err(|e| CoreError::CapabilityUnavailable(format!("MFTEnumEx failed: {e}")))?;

        if activates.is_null() || count == 0 {
            if !activates.is_null() {
                CoTaskMemFree(Some(activates.cast()));
            }
            return Err(CoreError::CapabilityUnavailable(
                "No matching H.264 encoder MFT found".to_string(),
            ));
        }

        let slice = std::slice::from_raw_parts(activates, count as usize);
        let mut chosen: Option<IMFTransform> = None;
        for act in slice.iter().flatten() {
            if let Ok(transform) = act.ActivateObject::<IMFTransform>() {
                chosen = Some(transform);
                break;
            }
        }
        for act in slice {
            drop(act.clone());
        }
        CoTaskMemFree(Some(activates.cast()));

        chosen
            .map(|t| (t, count as usize))
            .ok_or_else(|| CoreError::Internal("Failed to activate H.264 MFT object".to_string()))
    }

    unsafe fn configure_media_types(
        transform: &IMFTransform,
        config: &EncoderConfig,
    ) -> CoreResult<()> {
        let out_type: IMFMediaType = MFCreateMediaType()
            .map_err(|e| CoreError::Internal(format!("MFCreateMediaType(out) failed: {e}")))?;
        out_type
            .SetGUID(&MF_MT_MAJOR_TYPE, &MFMediaType_Video)
            .map_err(|e| CoreError::Internal(format!("SetGUID major(out) failed: {e}")))?;
        out_type
            .SetGUID(&MF_MT_SUBTYPE, &MFVideoFormat_H264)
            .map_err(|e| CoreError::Internal(format!("SetGUID subtype(out) failed: {e}")))?;
        out_type
            .SetUINT32(&MF_MT_AVG_BITRATE, config.bitrate_bps)
            .map_err(|e| CoreError::Internal(format!("SetUINT32 bitrate failed: {e}")))?;
        out_type
            .SetUINT64(
                &MF_MT_FRAME_SIZE,
                pack_u32_pair(config.width, config.height),
            )
            .map_err(|e| CoreError::Internal(format!("SetUINT64 frame_size(out) failed: {e}")))?;
        out_type
            .SetUINT64(&MF_MT_FRAME_RATE, pack_u32_pair(config.target_fps, 1))
            .map_err(|e| CoreError::Internal(format!("SetUINT64 frame_rate(out) failed: {e}")))?;
        out_type
            .SetUINT64(&MF_MT_PIXEL_ASPECT_RATIO, pack_u32_pair(1, 1))
            .map_err(|e| CoreError::Internal(format!("SetUINT64 par(out) failed: {e}")))?;
        out_type
            .SetUINT32(&MF_MT_INTERLACE_MODE, MFVideoInterlace_Progressive.0 as u32)
            .map_err(|e| CoreError::Internal(format!("SetUINT32 interlace(out) failed: {e}")))?;
        let _ = out_type.SetUINT32(&MF_MT_MPEG2_PROFILE, eAVEncH264VProfile_Main.0 as u32);
        transform
            .SetOutputType(0, &out_type, 0)
            .map_err(|e| CoreError::Internal(format!("MFT SetOutputType failed: {e}")))?;

        let in_type: IMFMediaType = MFCreateMediaType()
            .map_err(|e| CoreError::Internal(format!("MFCreateMediaType(in) failed: {e}")))?;
        in_type
            .SetGUID(&MF_MT_MAJOR_TYPE, &MFMediaType_Video)
            .map_err(|e| CoreError::Internal(format!("SetGUID major(in) failed: {e}")))?;
        in_type
            .SetGUID(&MF_MT_SUBTYPE, &MFVideoFormat_NV12)
            .map_err(|e| CoreError::Internal(format!("SetGUID subtype(in) failed: {e}")))?;
        in_type
            .SetUINT64(
                &MF_MT_FRAME_SIZE,
                pack_u32_pair(config.width, config.height),
            )
            .map_err(|e| CoreError::Internal(format!("SetUINT64 frame_size(in) failed: {e}")))?;
        in_type
            .SetUINT64(&MF_MT_FRAME_RATE, pack_u32_pair(config.target_fps, 1))
            .map_err(|e| CoreError::Internal(format!("SetUINT64 frame_rate(in) failed: {e}")))?;
        in_type
            .SetUINT64(&MF_MT_PIXEL_ASPECT_RATIO, pack_u32_pair(1, 1))
            .map_err(|e| CoreError::Internal(format!("SetUINT64 par(in) failed: {e}")))?;
        in_type
            .SetUINT32(&MF_MT_INTERLACE_MODE, MFVideoInterlace_Progressive.0 as u32)
            .map_err(|e| CoreError::Internal(format!("SetUINT32 interlace(in) failed: {e}")))?;
        transform
            .SetInputType(0, &in_type, 0)
            .map_err(|e| CoreError::Internal(format!("MFT SetInputType failed: {e}")))?;

        Ok(())
    }
}

pub struct WindowsMfEncoder {
    #[cfg(target_os = "windows")]
    inner: win_impl::MfEncoderInner,
    #[cfg(not(target_os = "windows"))]
    _unavailable: (),
}

impl WindowsMfEncoder {
    pub fn new(config: &EncoderConfig) -> CoreResult<Self> {
        #[cfg(target_os = "windows")]
        {
            Ok(Self {
                inner: win_impl::MfEncoderInner::new(config)?,
            })
        }
        #[cfg(not(target_os = "windows"))]
        {
            let _ = config;
            Err(CoreError::CapabilityUnavailable(
                "Windows Media Foundation is only available on Windows 10/11".to_string(),
            ))
        }
    }
}

impl VideoEncoder for WindowsMfEncoder {
    fn backend_info(&self) -> VideoCodecBackendInfo {
        #[cfg(target_os = "windows")]
        {
            VideoCodecBackendInfo {
                backend_name: format!(
                    "Windows Media Foundation H.264 ({} HW MFT(s) discovered, active_hw={})",
                    self.inner.hw_mft_count, self.inner.hardware_accelerated
                ),
                hardware_accelerated: self.inner.hardware_accelerated,
                verified_on_hardware: false,
                licensing_note: OPENH264_FALLBACK_POLICY.to_string(),
            }
        }
        #[cfg(not(target_os = "windows"))]
        {
            VideoCodecBackendInfo {
                backend_name: "Windows Media Foundation H.264 (unavailable on this OS)".to_string(),
                hardware_accelerated: false,
                verified_on_hardware: false,
                licensing_note: OPENH264_FALLBACK_POLICY.to_string(),
            }
        }
    }

    fn encode(&mut self, frame: &CapturedFrame) -> CoreResult<Option<EncodedPacket>> {
        #[cfg(target_os = "windows")]
        {
            self.inner.encode(frame)
        }
        #[cfg(not(target_os = "windows"))]
        {
            let _ = frame;
            Err(CoreError::CapabilityUnavailable(
                "Windows Media Foundation is only available on Windows 10/11".to_string(),
            ))
        }
    }

    fn set_bitrate_bps(&mut self, bitrate_bps: u32) -> CoreResult<()> {
        #[cfg(target_os = "windows")]
        {
            self.inner.set_bitrate_bps(bitrate_bps)
        }
        #[cfg(not(target_os = "windows"))]
        {
            let _ = bitrate_bps;
            Err(CoreError::CapabilityUnavailable(
                "Windows Media Foundation is only available on Windows 10/11".to_string(),
            ))
        }
    }

    fn request_keyframe(&mut self) -> CoreResult<()> {
        #[cfg(target_os = "windows")]
        {
            self.inner.request_keyframe()
        }
        #[cfg(not(target_os = "windows"))]
        {
            Err(CoreError::CapabilityUnavailable(
                "Windows Media Foundation is only available on Windows 10/11".to_string(),
            ))
        }
    }

    fn flush(&mut self) -> CoreResult<Vec<EncodedPacket>> {
        #[cfg(target_os = "windows")]
        {
            self.inner.flush()
        }
        #[cfg(not(target_os = "windows"))]
        {
            Ok(Vec::new())
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn packs_mf_attribute_u32_pairs_and_clamps_even_dimensions() {
        assert_eq!(pack_u32_pair(1920, 1080), (1920u64 << 32) | 1080u64);
        assert_eq!(pack_u32_pair(60, 1), (60u64 << 32) | 1u64);
        assert_eq!(clamp_even_dimension(1367), 1366);
        assert_eq!(clamp_even_dimension(1), 2);
        assert_eq!(clamp_even_dimension(1440), 1440);
    }

    #[cfg(not(target_os = "windows"))]
    #[test]
    fn windows_mf_encoder_fails_honestly_off_windows() {
        let cfg = EncoderConfig::new_1080p(60, 4_500_000);
        assert!(matches!(
            WindowsMfEncoder::new(&cfg),
            Err(CoreError::CapabilityUnavailable(_))
        ));
    }
}

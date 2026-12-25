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
const MAX_WINDOWS_ENCODE_WIDTH: u32 = 1920;

#[cfg(any(target_os = "windows", test))]
fn clamp_even_dimension(dim: u32) -> u32 {
    dim.max(2) & !1u32
}

#[cfg(any(target_os = "windows", test))]
fn compute_scaled_even_dimensions(src_w: u32, src_h: u32, max_width: u32) -> (u32, u32) {
    let sw = src_w.max(2);
    let sh = src_h.max(2);
    if sw <= max_width {
        return (clamp_even_dimension(sw), clamp_even_dimension(sh));
    }
    let scaled_h = (((sh as u64) * (max_width as u64)) / (sw as u64)).max(2) as u32;
    (
        clamp_even_dimension(max_width),
        clamp_even_dimension(scaled_h),
    )
}

#[cfg(any(target_os = "windows", test))]
fn ensure_idr_has_sps_pps(
    data: Vec<u8>,
    cached_sps: &mut Option<Vec<u8>>,
    cached_pps: &mut Option<Vec<u8>>,
    is_keyframe: bool,
) -> (Vec<u8>, Option<Vec<u8>>, Option<Vec<u8>>) {
    let (obs_sps, obs_pps) = remotex_video::extract_sps_pps_from_annexb(&data);
    if let Some(ref s) = obs_sps {
        *cached_sps = Some(s.clone());
    }
    if let Some(ref p) = obs_pps {
        *cached_pps = Some(p.clone());
    }
    if is_keyframe && (obs_sps.is_none() || obs_pps.is_none()) {
        if let (Some(s), Some(p)) = (cached_sps.as_ref(), cached_pps.as_ref()) {
            let mut combined = Vec::with_capacity(8 + s.len() + p.len() + data.len());
            combined.extend_from_slice(&[0, 0, 0, 1]);
            combined.extend_from_slice(s);
            combined.extend_from_slice(&[0, 0, 0, 1]);
            combined.extend_from_slice(p);
            combined.extend_from_slice(&data);
            return (combined, cached_sps.clone(), cached_pps.clone());
        }
    }
    (data, obs_sps, obs_pps)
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
    use super::{
        clamp_even_dimension, compute_scaled_even_dimensions, ensure_idr_has_sps_pps,
        pack_u32_pair, MAX_WINDOWS_ENCODE_WIDTH,
    };
    use remotex_capture::{CapturedFrame, PixelFormat};
    use remotex_core::{CoreError, CoreResult};
    use remotex_video::{
        bgra_downscale_to_nv12_bt709, contains_idr_nalu, EncodedPacket, EncoderConfig,
        H264PacketFormat,
    };
    use std::collections::VecDeque;
    use std::mem::ManuallyDrop;
    use std::time::{Duration, Instant};
    use windows::core::{Interface, HRESULT};
    use windows::Win32::Foundation::{VARIANT_BOOL, VARIANT_TRUE};
    use windows::Win32::Media::MediaFoundation::{
        eAVEncCommonRateControlMode_CBR, eAVEncH264VProfile_Main, CODECAPI_AVEncCommonBufferSize,
        CODECAPI_AVEncCommonMaxBitRate, CODECAPI_AVEncCommonMeanBitRate,
        CODECAPI_AVEncCommonRateControlMode, CODECAPI_AVEncMPVDefaultBPictureCount,
        CODECAPI_AVEncMPVGOPSize, CODECAPI_AVEncVideoForceKeyFrame, CODECAPI_AVLowLatencyMode,
        ICodecAPI, IMFActivate, IMFMediaEventGenerator, IMFMediaType, IMFSample, IMFTransform,
        MFCreateMediaType, MFCreateMemoryBuffer, MFCreateSample, MFMediaType_Video,
        MFSampleExtension_CleanPoint, MFShutdown, MFStartup, MFTEnumEx, MFVideoFormat_H264,
        MFVideoFormat_NV12, MFVideoInterlace_Progressive, MFT_CATEGORY_VIDEO_ENCODER,
        MFT_ENUM_FLAG_HARDWARE, MFT_ENUM_FLAG_SORTANDFILTER, MFT_ENUM_FLAG_SYNCMFT,
        MFT_MESSAGE_COMMAND_FLUSH, MFT_MESSAGE_NOTIFY_BEGIN_STREAMING,
        MFT_MESSAGE_NOTIFY_END_OF_STREAM, MFT_MESSAGE_NOTIFY_END_STREAMING,
        MFT_MESSAGE_NOTIFY_START_OF_STREAM, MFT_OUTPUT_DATA_BUFFER,
        MFT_OUTPUT_STREAM_PROVIDES_SAMPLES, MFT_REGISTER_TYPE_INFO, MF_EVENT_FLAG_NO_WAIT,
        MF_E_TRANSFORM_NEED_MORE_INPUT, MF_E_TRANSFORM_STREAM_CHANGE, MF_MT_AVG_BITRATE,
        MF_MT_FRAME_RATE, MF_MT_FRAME_SIZE, MF_MT_INTERLACE_MODE, MF_MT_MAJOR_TYPE,
        MF_MT_MPEG2_PROFILE, MF_MT_PIXEL_ASPECT_RATIO, MF_MT_SUBTYPE, MF_TRANSFORM_ASYNC,
        MF_TRANSFORM_ASYNC_UNLOCK, MF_VERSION,
    };
    use windows::Win32::System::Com::{CoInitializeEx, CoTaskMemFree, COINIT_MULTITHREADED};
    use windows::Win32::System::Variant::{
        VARIANT, VARIANT_0, VARIANT_0_0, VARIANT_0_0_0, VT_BOOL, VT_UI4,
    };

    /// Frozen Windows Media Foundation ABI constants from `mfobjects.h` / `mferror.h`.
    const ME_TRANSFORM_NEED_INPUT: u32 = 601;
    const ME_TRANSFORM_HAVE_OUTPUT: u32 = 602;
    const MF_E_NO_EVENTS_AVAILABLE_HR: HRESULT = HRESULT(0xC00D_3E80u32 as i32);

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
        event_gen: Option<IMFMediaEventGenerator>,
        pending_input_tokens: usize,
        queued_outputs: VecDeque<EncodedPacket>,
        codec_api: Option<ICodecAPI>,
        provides_samples: bool,
        output_buf_size: u32,
        pub hardware_accelerated: bool,
        pub is_async: bool,
        pub hw_mft_count: usize,
        pub config: EncoderConfig,
        max_encode_width: u32,
        mf_started: bool,
        force_next_keyframe: bool,
        cached_sps: Option<Vec<u8>>,
        cached_pps: Option<Vec<u8>>,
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

                let mut errors = Vec::new();

                // 1. Prefer hardware H.264 encoder MFTs (properly unlocking async MFTs).
                match activate_h264_candidates(true) {
                    Ok((candidates, hw_count)) => {
                        for transform in candidates {
                            match try_init_candidate(transform, &config, hw_count, true) {
                                Ok(inner) => return Ok(inner),
                                Err(e) => {
                                    eprintln!("[remotex-windows] HW H.264 MFT init failed: {e}");
                                    errors.push(format!("HW: {e}"));
                                }
                            }
                        }
                    }
                    Err(e) => errors.push(format!("HW enum: {e}")),
                }

                // 2. Fallback to built-in synchronous software H.264 encoder MFT.
                match activate_h264_candidates(false) {
                    Ok((candidates, _)) => {
                        for transform in candidates {
                            match try_init_candidate(transform, &config, 0, false) {
                                Ok(inner) => return Ok(inner),
                                Err(e) => {
                                    eprintln!("[remotex-windows] SW H.264 MFT init failed: {e}");
                                    errors.push(format!("SW: {e}"));
                                }
                            }
                        }
                    }
                    Err(e) => errors.push(format!("SW enum: {e}")),
                }

                let _ = MFShutdown();
                Err(CoreError::CapabilityUnavailable(format!(
                    "No usable Windows Media Foundation H.264 encoder MFT available ({})",
                    errors.join("; ")
                )))
            }
        }

        unsafe fn pump_async_events(
            &mut self,
            timestamp_us: u64,
            started: Instant,
        ) -> CoreResult<()> {
            let Some(eg) = self.event_gen.clone() else {
                return Ok(());
            };
            loop {
                match eg.GetEvent(MF_EVENT_FLAG_NO_WAIT) {
                    Ok(ev) => {
                        let ev_type = ev.GetType().unwrap_or(0);
                        if ev_type == ME_TRANSFORM_NEED_INPUT {
                            self.pending_input_tokens = self.pending_input_tokens.saturating_add(1);
                        } else if ev_type == ME_TRANSFORM_HAVE_OUTPUT {
                            if let Ok(Some(pkt)) = self.drain_one_output(timestamp_us, started) {
                                self.queued_outputs.push_back(pkt);
                            }
                        }
                    }
                    Err(e) if e.code() == MF_E_NO_EVENTS_AVAILABLE_HR => break,
                    Err(e) => {
                        return Err(CoreError::Internal(format!(
                            "Async MFT GetEvent failed: {e}"
                        )));
                    }
                }
            }
            Ok(())
        }

        pub fn encode(&mut self, frame: &CapturedFrame) -> CoreResult<Option<EncodedPacket>> {
            let (fw, fh) =
                compute_scaled_even_dimensions(frame.width, frame.height, self.max_encode_width);
            if fw != self.config.width || fh != self.config.height {
                let mut next_cfg = self.config.clone();
                next_cfg.width = fw;
                next_cfg.height = fh;
                let mut rebuilt = Self::new(&next_cfg)?;
                rebuilt.max_encode_width = self.max_encode_width;
                *self = rebuilt;
            }

            let t0 = Instant::now();
            let nv12_owned = match frame.pixel_format {
                PixelFormat::Nv12 => None,
                PixelFormat::Bgra8 => Some(bgra_downscale_to_nv12_bt709(
                    &frame.data,
                    frame.width,
                    frame.height,
                    frame.stride_y_or_bgra,
                    self.config.width,
                    self.config.height,
                )?),
            };
            let nv12_bytes = nv12_owned.as_deref().unwrap_or(&frame.data);

            unsafe {
                if self.event_gen.is_some() {
                    self.pump_async_events(frame.timestamp_us, t0)?;
                    // Wait briefly for an METransformNeedInput token before feeding input.
                    let wait_deadline = Instant::now() + Duration::from_millis(50);
                    while self.pending_input_tokens == 0 && Instant::now() < wait_deadline {
                        std::thread::sleep(Duration::from_millis(1));
                        self.pump_async_events(frame.timestamp_us, t0)?;
                    }
                    if self.pending_input_tokens == 0 {
                        // Async encoder busy (backpressure); return oldest queued frame in FIFO order.
                        return Ok(self.queued_outputs.pop_front());
                    }
                }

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

                if self.event_gen.is_some() {
                    self.pending_input_tokens = self.pending_input_tokens.saturating_sub(1);
                    let out_deadline = Instant::now() + Duration::from_millis(12);
                    while self.queued_outputs.is_empty() && Instant::now() < out_deadline {
                        self.pump_async_events(frame.timestamp_us, t0)?;
                        if self.queued_outputs.is_empty() {
                            std::thread::sleep(Duration::from_micros(500));
                        }
                    }
                    Ok(self.queued_outputs.pop_front())
                } else {
                    self.drain_one_output(frame.timestamp_us, t0)
                }
            }
        }

        unsafe fn drain_one_output(
            &mut self,
            timestamp_us: u64,
            started: Instant,
        ) -> CoreResult<Option<EncodedPacket>> {
            for _ in 0..4 {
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
                            let is_keyframe = clean_point || contains_idr_nalu(&data);
                            let (data, sps, pps) = ensure_idr_has_sps_pps(
                                data,
                                &mut self.cached_sps,
                                &mut self.cached_pps,
                                is_keyframe,
                            );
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
                        if let Ok(new_out) = self.transform.GetOutputAvailableType(0, 0) {
                            let _ = self.transform.SetOutputType(0, &new_out, 0);
                        }
                        if let Ok(info) = self.transform.GetOutputStreamInfo(0) {
                            self.provides_samples =
                                (info.dwFlags & (MFT_OUTPUT_STREAM_PROVIDES_SAMPLES.0 as u32)) != 0;
                            self.output_buf_size = info
                                .cbSize
                                .max((self.config.width * self.config.height).max(256 * 1024));
                        }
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
            Ok(None)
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
                    let peak_bps = clamped.saturating_mul(5) / 4;
                    let vbv_bytes = (clamped / 4).max(64 * 1024);
                    let _ = api.SetValue(&CODECAPI_AVEncCommonMaxBitRate, &variant_u32(peak_bps));
                    let _ = api.SetValue(&CODECAPI_AVEncCommonBufferSize, &variant_u32(vbv_bytes));
                }
            }
            Ok(())
        }

        pub fn request_keyframe(&mut self) -> CoreResult<()> {
            self.force_next_keyframe = true;
            Ok(())
        }

        pub fn set_max_encode_width(&mut self, max_width: u32) {
            self.max_encode_width = clamp_even_dimension(max_width.max(640));
        }

        pub fn flush(&mut self) -> CoreResult<Vec<EncodedPacket>> {
            unsafe {
                let _ = self.transform.ProcessMessage(MFT_MESSAGE_COMMAND_FLUSH, 0);
            }
            self.pending_input_tokens = 0;
            self.queued_outputs.clear();
            Ok(Vec::new())
        }
    }

    impl Drop for MfEncoderInner {
        fn drop(&mut self) {
            if self.mf_started {
                unsafe {
                    let _ = self
                        .transform
                        .ProcessMessage(MFT_MESSAGE_NOTIFY_END_OF_STREAM, 0);
                    let _ = self
                        .transform
                        .ProcessMessage(MFT_MESSAGE_NOTIFY_END_STREAMING, 0);
                    let _ = MFShutdown();
                }
                self.mf_started = false;
            }
        }
    }

    unsafe fn try_init_candidate(
        transform: IMFTransform,
        config: &EncoderConfig,
        hw_count: usize,
        is_hw: bool,
    ) -> CoreResult<MfEncoderInner> {
        // Unlock asynchronous hardware MFTs per Microsoft spec (fixes 0xC00D6D77).
        let is_async = match transform.GetAttributes() {
            Ok(attrs) => {
                let async_flag = attrs.GetUINT32(&MF_TRANSFORM_ASYNC).unwrap_or(0) != 0;
                if async_flag {
                    attrs
                        .SetUINT32(&MF_TRANSFORM_ASYNC_UNLOCK, 1)
                        .map_err(|e| {
                            CoreError::Internal(format!("MF_TRANSFORM_ASYNC_UNLOCK failed: {e}"))
                        })?;
                }
                async_flag
            }
            Err(_) => false,
        };

        let event_gen = if is_async {
            Some(transform.cast::<IMFMediaEventGenerator>().map_err(|e| {
                CoreError::Internal(format!(
                    "Async MFT does not expose IMFMediaEventGenerator: {e}"
                ))
            })?)
        } else {
            None
        };

        let codec_api = transform.cast::<ICodecAPI>().ok();
        if let Some(api) = codec_api.as_ref() {
            let _ = api.SetValue(&CODECAPI_AVLowLatencyMode, &variant_bool(true));
            let _ = api.SetValue(&CODECAPI_AVEncMPVDefaultBPictureCount, &variant_u32(0));
            let _ = api.SetValue(
                &CODECAPI_AVEncCommonRateControlMode,
                &variant_u32(eAVEncCommonRateControlMode_CBR.0 as u32),
            );
            let _ = api.SetValue(
                &CODECAPI_AVEncCommonMeanBitRate,
                &variant_u32(config.bitrate_bps),
            );
            let peak_bps = config.bitrate_bps.saturating_mul(5) / 4;
            let vbv_bytes = (config.bitrate_bps / 4).max(64 * 1024);
            let _ = api.SetValue(&CODECAPI_AVEncCommonMaxBitRate, &variant_u32(peak_bps));
            let _ = api.SetValue(&CODECAPI_AVEncCommonBufferSize, &variant_u32(vbv_bytes));
            let _ = api.SetValue(
                &CODECAPI_AVEncMPVGOPSize,
                &variant_u32(config.keyframe_interval_frames),
            );
        }

        configure_media_types(&transform, config)?;

        let stream_info = transform
            .GetOutputStreamInfo(0)
            .map_err(|e| CoreError::Internal(format!("GetOutputStreamInfo failed: {e}")))?;
        let provides_samples =
            (stream_info.dwFlags & (MFT_OUTPUT_STREAM_PROVIDES_SAMPLES.0 as u32)) != 0;
        let output_buf_size = stream_info
            .cbSize
            .max((config.width * config.height).max(256 * 1024));

        let _ = transform.ProcessMessage(MFT_MESSAGE_NOTIFY_BEGIN_STREAMING, 0);
        let _ = transform.ProcessMessage(MFT_MESSAGE_NOTIFY_START_OF_STREAM, 0);

        Ok(MfEncoderInner {
            transform,
            event_gen,
            pending_input_tokens: 0,
            queued_outputs: VecDeque::new(),
            codec_api,
            provides_samples,
            output_buf_size,
            hardware_accelerated: is_hw,
            is_async,
            hw_mft_count: hw_count,
            config: config.clone(),
            max_encode_width: MAX_WINDOWS_ENCODE_WIDTH,
            mf_started: true,
            force_next_keyframe: true,
            cached_sps: None,
            cached_pps: None,
            sequence: 0,
        })
    }

    unsafe fn activate_h264_candidates(hardware: bool) -> CoreResult<(Vec<IMFTransform>, usize)> {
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
        let mut candidates = Vec::new();
        for act in slice.iter().flatten() {
            if let Ok(transform) = act.ActivateObject::<IMFTransform>() {
                candidates.push(transform);
            }
        }
        for act in slice {
            drop(act.clone());
        }
        CoTaskMemFree(Some(activates.cast()));

        if candidates.is_empty() {
            return Err(CoreError::Internal(
                "Failed to activate any H.264 MFT object".to_string(),
            ));
        }
        Ok((candidates, count as usize))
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
        if let Err(first_err) = transform.SetOutputType(0, &out_type, 0) {
            // Retry without explicit Main profile in case driver only supports Baseline/auto.
            let _ = out_type.DeleteItem(&MF_MT_MPEG2_PROFILE);
            transform.SetOutputType(0, &out_type, 0).map_err(|e| {
                CoreError::Internal(format!(
                    "MFT SetOutputType failed: {e} (with Main profile: {first_err})"
                ))
            })?;
        }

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
                    "Windows Media Foundation H.264 ({} HW MFT(s) discovered, active_hw={}, async={})",
                    self.inner.hw_mft_count, self.inner.hardware_accelerated, self.inner.is_async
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

    fn set_max_encode_width(&mut self, max_width: u32) {
        #[cfg(target_os = "windows")]
        {
            self.inner.set_max_encode_width(max_width);
        }
        #[cfg(not(target_os = "windows"))]
        {
            let _ = max_width;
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

    #[test]
    fn scales_windows_capture_dimensions_to_even_max_width() {
        assert_eq!(
            compute_scaled_even_dimensions(2560, 1440, MAX_WINDOWS_ENCODE_WIDTH),
            (1920, 1080)
        );
        assert_eq!(
            compute_scaled_even_dimensions(1920, 1080, MAX_WINDOWS_ENCODE_WIDTH),
            (1920, 1080)
        );
        assert_eq!(
            compute_scaled_even_dimensions(1920, 1080, 1280),
            (1280, 720)
        );
        assert_eq!(
            compute_scaled_even_dimensions(1024, 768, MAX_WINDOWS_ENCODE_WIDTH),
            (1024, 768)
        );
    }

    #[test]
    fn caches_sps_pps_and_prepends_them_to_subsequent_bare_idr() {
        let sps_nal = [0x67u8, 0x4D, 0x00, 0x2A, 0x95];
        let pps_nal = [0x68u8, 0xEE, 0x3C, 0x80];
        let idr_nal = [0x65u8, 0x88, 0x84, 0x00];

        let mut first = Vec::new();
        for n in [&sps_nal[..], &pps_nal[..], &idr_nal[..]] {
            first.extend_from_slice(&[0, 0, 0, 1]);
            first.extend_from_slice(n);
        }
        let mut cached_sps = None;
        let mut cached_pps = None;

        let (out1, s1, p1) = ensure_idr_has_sps_pps(first, &mut cached_sps, &mut cached_pps, true);
        assert_eq!(s1.as_deref(), Some(&sps_nal[..]));
        assert_eq!(p1.as_deref(), Some(&pps_nal[..]));
        assert_eq!(remotex_video::parse_annexb_nalus(&out1).len(), 3);

        let mut bare_idr = vec![0, 0, 0, 1];
        bare_idr.extend_from_slice(&idr_nal);
        let (out2, s2, p2) =
            ensure_idr_has_sps_pps(bare_idr, &mut cached_sps, &mut cached_pps, true);
        assert_eq!(s2.as_deref(), Some(&sps_nal[..]));
        assert_eq!(p2.as_deref(), Some(&pps_nal[..]));
        let nalus = remotex_video::parse_annexb_nalus(&out2);
        assert_eq!(nalus, vec![&sps_nal[..], &pps_nal[..], &idr_nal[..]]);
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

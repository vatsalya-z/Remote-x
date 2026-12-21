//! End-to-end native pipeline wiring:
//! - Host media: `ScreenCapturer -> CongestionFramePacer -> VideoEncoder -> WebRtcTransportSession`
//! - Viewer media: `WebRtcTransportSession -> VideoDecoder`
//! - Host input: `WebRtcTransportSession -> AuthorizedInputGate -> InputController`

use crate::qos::ChannelKind;
use crate::webrtc_session::{TransportSession, WebRtcTransportSession};
use remotex_capture::ScreenCapturer;
use remotex_core::CoreResult;
use remotex_input::{AuthorizedInputGate, InputController, RemoteInputEvent};
use remotex_video::{
    CongestionFramePacer, DecodedFrame, EncodedPacket, H264PacketFormat, VideoDecoder, VideoEncoder,
};
use serde::{Deserialize, Serialize};
use std::time::Duration;

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct PipelineLatencySummary {
    pub frames_encoded: u64,
    pub frames_decoded: u64,
    pub frames_dropped_congestion: u64,
    pub avg_encode_ms: f64,
    pub avg_decode_ms: f64,
    pub max_encode_ms: f64,
    pub max_decode_ms: f64,
}

pub struct NativeSessionPipeline;

impl NativeSessionPipeline {
    /// Captures one frame (respecting `CongestionFramePacer`), encodes via `VideoEncoder`,
    /// and transmits it over WebRTC H.264 RTP.
    pub async fn pump_one_capture_frame<C: ScreenCapturer, E: VideoEncoder, T: TransportSession>(
        capturer: &mut C,
        pacer: &mut CongestionFramePacer,
        encoder: &mut E,
        transport: &T,
        timeout: Duration,
    ) -> CoreResult<Option<EncodedPacket>> {
        let Some(frame) = capturer.next_frame(timeout)? else {
            return Ok(None);
        };
        if !pacer.should_encode(frame.timestamp_us, 0) {
            return Ok(None);
        }
        if pacer.take_keyframe_needed() {
            encoder.request_keyframe()?;
        }
        let Some(pkt) = encoder.encode(&frame)? else {
            return Ok(None);
        };
        transport.send_video_packet(&pkt).await?;
        Ok(Some(pkt))
    }

    /// Receives one assembled Annex-B access unit from WebRTC RTP and decodes it via `VideoDecoder`.
    pub async fn pump_one_decode_frame<D: VideoDecoder>(
        transport: &WebRtcTransportSession,
        decoder: &mut D,
        timeout: Duration,
    ) -> CoreResult<Option<DecodedFrame>> {
        let Some((au, _recv_at)) = transport.recv_video_access_unit(timeout).await else {
            return Ok(None);
        };
        let pkt = EncodedPacket {
            data: au,
            format: H264PacketFormat::AnnexB,
            is_keyframe: false,
            timestamp_us: 0,
            sequence: 0,
            sps: None,
            pps: None,
            encode_latency_us: 0,
            hardware_accelerated: false,
        };
        decoder.decode(&pkt)
    }

    /// Drains one authorized remote input event from the transport DataChannels and executes
    /// it through `AuthorizedInputGate`. Returns `true` if an input event was delivered.
    pub async fn pump_one_input_event<I: InputController>(
        transport: &WebRtcTransportSession,
        gate: &mut AuthorizedInputGate<I>,
        timeout: Duration,
    ) -> CoreResult<bool> {
        let Some(msg) = transport.recv_channel_message(timeout).await else {
            return Ok(false);
        };
        if !matches!(
            msg.channel,
            ChannelKind::InputReliable | ChannelKind::InputUnreliable
        ) {
            return Ok(false);
        }
        let event: RemoteInputEvent = serde_json::from_slice(&msg.payload).map_err(|e| {
            remotex_core::CoreError::InvalidInput(format!("Invalid RemoteInputEvent JSON: {e}"))
        })?;
        gate.handle_event(event)?;
        Ok(true)
    }
}

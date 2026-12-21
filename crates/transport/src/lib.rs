//! Production WebRTC transport, NestJS control-plane HTTP client, authenticated
//! WebSocket signaling client (`/v1/ws`), QoS DataChannel scheduler, RFC 6184 H.264
//! RTP depacketizer, and end-to-end native session pipeline.

pub mod control_api;
pub mod pipeline;
pub mod qos;
pub mod rtp_h264;
pub mod signaling;
pub mod webrtc_session;

pub use control_api::{
    ConnectionRequestRecord, ControlPlaneClient, RegisterDeviceRequest, RegisteredDeviceRecord,
    RequestedCapabilities, RespondRequestResult, SessionPermissions, TurnCredentialsBundle,
    TurnIceServer,
};
pub use pipeline::{NativeSessionPipeline, PipelineLatencySummary};
pub use qos::{
    BulkChunkFrame, ChannelKind, PriorityChannelScheduler, QueuedOutboundMessage,
    BULK_HIGH_WATERMARK_BYTES, MAX_SCTP_CHUNK_BYTES, SCTP_HARD_CAP_BYTES,
};
pub use rtp_h264::H264RtpDepacketizer;
pub use signaling::{
    IceCandidateSignal, SdpSignal, SignalingClient, SignalingEvent, SignalingSessionRole,
};
pub use webrtc_session::{
    DataChannelLabels, IceTransportPolicyMode, IncomingChannelMessage, TransportSession,
    TransportStats, WebRtcSessionConfig, WebRtcTransportSession,
};

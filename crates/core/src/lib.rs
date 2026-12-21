use serde::{Deserialize, Serialize};
use thiserror::Error;

/// Canonical Phase 1+ application error type across RemoteX core crates.
#[derive(Debug, Error, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "code", content = "detail", rename_all = "snake_case")]
pub enum CoreError {
    #[error("Feature not implemented yet: {0}")]
    NotImplemented(String),

    #[error("OS permission required or denied: {0}")]
    PermissionDenied(String),

    #[error("Invalid input: {0}")]
    InvalidInput(String),

    #[error("Capability unavailable on current platform: {0}")]
    CapabilityUnavailable(String),

    #[error("OS secure keyring is unavailable: {0}")]
    KeyringUnavailable(String),

    #[error("OS secure keyring is locked and requires user unlock: {0}")]
    KeyringLocked(String),

    #[error("Device identity has been revoked: {0}")]
    DeviceRevoked(String),

    #[error("Cryptographic operation or verification failed: {0}")]
    CryptoFailure(String),

    #[error("Internal error: {0}")]
    Internal(String),
}

pub type CoreResult<T> = Result<T, CoreError>;

#[derive(Debug, Default, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum LifecycleState {
    #[default]
    Uninitialized,
    Ready,
    ShuttingDown,
    Stopped,
}

pub trait AppLifecycle {
    fn state(&self) -> LifecycleState;
    fn start(&mut self) -> CoreResult<()>;
    fn stop(&mut self) -> CoreResult<()>;
}

#[derive(Debug, Default)]
pub struct CoreLifecycleManager {
    state: LifecycleState,
}

impl AppLifecycle for CoreLifecycleManager {
    fn state(&self) -> LifecycleState {
        self.state
    }

    fn start(&mut self) -> CoreResult<()> {
        self.state = LifecycleState::Ready;
        Ok(())
    }

    fn stop(&mut self) -> CoreResult<()> {
        self.state = LifecycleState::Stopped;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn lifecycle_transitions_cleanly() {
        let mut mgr = CoreLifecycleManager::default();
        assert_eq!(mgr.state(), LifecycleState::Uninitialized);
        mgr.start().expect("start should succeed");
        assert_eq!(mgr.state(), LifecycleState::Ready);
        mgr.stop().expect("stop should succeed");
        assert_eq!(mgr.state(), LifecycleState::Stopped);
    }

    #[test]
    fn not_implemented_error_formats_clearly() {
        let err = CoreError::NotImplemented("WebRTC transport".to_string());
        assert!(
            err.to_string().contains("Not implemented")
                || err.to_string().contains("not implemented")
        );
    }
}

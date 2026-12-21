use chrono::{DateTime, Utc};
use remotex_core::{CoreError, CoreResult};
use remotex_device_identity::DeviceId;
use serde::{Deserialize, Serialize};
use uuid::Uuid;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SessionState {
    Idle,
    Requesting,
    AwaitingApproval,
    Negotiating,
    Active,
    Reconnecting,
    Terminated,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SessionRole {
    Host,
    Viewer,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SessionPermissions {
    pub view_screen: bool,
    pub remote_control: bool,
    pub clipboard: bool,
    pub file_transfer: bool,
}

impl Default for SessionPermissions {
    fn default() -> Self {
        Self {
            view_screen: true,
            remote_control: false,
            clipboard: false,
            file_transfer: false,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SessionMetadata {
    pub session_id: Uuid,
    pub role: SessionRole,
    pub peer_device_id: DeviceId,
    pub state: SessionState,
    pub permissions: SessionPermissions,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Clone)]
pub struct SessionStateMachine {
    state: SessionState,
}

impl Default for SessionStateMachine {
    fn default() -> Self {
        Self {
            state: SessionState::Idle,
        }
    }
}

impl SessionStateMachine {
    pub fn state(&self) -> SessionState {
        self.state
    }

    pub fn transition(&mut self, next: SessionState) -> CoreResult<()> {
        let valid = matches!(
            (self.state, next),
            (SessionState::Idle, SessionState::Requesting)
                | (SessionState::Idle, SessionState::AwaitingApproval)
                | (SessionState::Requesting, SessionState::Negotiating)
                | (SessionState::Requesting, SessionState::Terminated)
                | (SessionState::AwaitingApproval, SessionState::Negotiating)
                | (SessionState::AwaitingApproval, SessionState::Terminated)
                | (SessionState::Negotiating, SessionState::Active)
                | (SessionState::Negotiating, SessionState::Terminated)
                | (SessionState::Active, SessionState::Reconnecting)
                | (SessionState::Active, SessionState::Terminated)
                | (SessionState::Reconnecting, SessionState::Active)
                | (SessionState::Reconnecting, SessionState::Terminated)
                | (SessionState::Terminated, SessionState::Idle)
        );

        if !valid {
            return Err(CoreError::InvalidInput(format!(
                "Invalid session transition from {:?} to {:?}",
                self.state, next
            )));
        }

        self.state = next;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_jumping_from_idle_directly_to_active() {
        let mut sm = SessionStateMachine::default();
        assert!(sm.transition(SessionState::Active).is_err());
    }

    #[test]
    fn allows_standard_lifecycle_transitions() {
        let mut sm = SessionStateMachine::default();
        sm.transition(SessionState::Requesting).expect("request");
        sm.transition(SessionState::Negotiating).expect("negotiate");
        sm.transition(SessionState::Active).expect("active");
        sm.transition(SessionState::Terminated).expect("terminate");
        sm.transition(SessionState::Idle).expect("reset");
    }
}

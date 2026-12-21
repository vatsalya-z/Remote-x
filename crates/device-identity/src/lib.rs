use base64::{engine::general_purpose::STANDARD as B64_STD, Engine as _};
use chrono::{DateTime, Utc};
use remotex_core::{CoreError, CoreResult};
use remotex_crypto::{
    sign_auth_challenge, sign_sdp_fingerprint, DeviceAuthChallenge, DeviceAuthProof,
    Ed25519KeyPair, OsSecureRandom, SdpFingerprintAttestation, SecureKeyStore, SecureRandom,
};
use serde::{Deserialize, Serialize};
use std::fmt;
use uuid::Uuid;
use zeroize::Zeroizing;

pub const DEVICE_KEYCHAIN_SERVICE: &str = "io.remotex.desktop";
const ACCOUNT_METADATA: &str = "device.identity.meta.v1";
const ACCOUNT_SEED: &str = "device.identity.ed25519.seed.v1";

/// Validated 9-digit numeric public device lookup handle (`100000000`..=`999999999`).
/// Separate from user account identity, never used as an authentication secret,
/// and never permanently hardcoded.
#[derive(Debug, Clone, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub struct DeviceId(String);

impl DeviceId {
    pub fn parse(raw: &str) -> CoreResult<Self> {
        let compact: String = raw.chars().filter(|c| !c.is_whitespace()).collect();
        if compact.len() != 9 || !compact.chars().all(|c| c.is_ascii_digit()) {
            return Err(CoreError::InvalidInput(
                "Device ID must contain exactly 9 ASCII digits".to_string(),
            ));
        }
        if compact.starts_with('0') {
            return Err(CoreError::InvalidInput(
                "Device ID cannot start with 0".to_string(),
            ));
        }
        Ok(Self(compact))
    }

    pub fn generate(rng: &dyn SecureRandom) -> CoreResult<Self> {
        let n = rng.next_u32_range(100_000_000, 999_999_999)?;
        Self::parse(&n.to_string())
    }

    pub fn as_str(&self) -> &str {
        &self.0
    }

    pub fn format_spaced(&self) -> String {
        format!("{} {} {}", &self.0[0..3], &self.0[3..6], &self.0[6..9])
    }
}

impl fmt::Display for DeviceId {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.format_spaced())
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum DeviceIdentityStatus {
    Active,
    Revoked,
    KeyringLocked,
    KeyringUnavailable,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct DeviceIdentitySummary {
    pub device_id: DeviceId,
    pub device_uuid: String,
    pub key_id: String,
    pub key_version: u32,
    pub public_key_b64: String,
    pub fingerprint_sha256: String,
    pub status: DeviceIdentityStatus,
    pub is_persistent: bool,
    pub server_registered: bool,
    pub storage_backend: String,
    pub created_at: DateTime<Utc>,
    pub rotated_at: Option<DateTime<Utc>>,
    pub revoked_at: Option<DateTime<Utc>>,
    pub notice: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct StoredDeviceIdentityMeta {
    schema_version: u32,
    device_id: String,
    device_uuid: String,
    key_id: String,
    key_version: u32,
    public_key_b64: String,
    fingerprint_sha256: String,
    created_at: DateTime<Utc>,
    rotated_at: Option<DateTime<Utc>>,
    revoked: bool,
    revoked_at: Option<DateTime<Utc>>,
    #[serde(default)]
    server_registered: bool,
}

pub trait DeviceIdentityProvider: Send + Sync {
    fn current_identity(&self) -> CoreResult<DeviceIdentitySummary>;
}

/// Phase 1 ephemeral preview identity generator kept strictly for fallback display/testing
/// when operating outside persistent OS-keyring flows.
#[derive(Debug, Default)]
pub struct EphemeralPreviewIdentityProvider {
    rng: OsSecureRandom,
}

impl DeviceIdentityProvider for EphemeralPreviewIdentityProvider {
    fn current_identity(&self) -> CoreResult<DeviceIdentitySummary> {
        let id = DeviceId::generate(&self.rng)?;
        Ok(DeviceIdentitySummary {
            device_id: id,
            device_uuid: Uuid::new_v4().to_string(),
            key_id: "ephemeral-preview".to_string(),
            key_version: 0,
            public_key_b64: String::new(),
            fingerprint_sha256: String::new(),
            status: DeviceIdentityStatus::KeyringUnavailable,
            is_persistent: false,
            server_registered: false,
            storage_backend: "ephemeral-csprng-preview".to_string(),
            created_at: Utc::now(),
            rotated_at: None,
            revoked_at: None,
            notice: "Ephemeral CSPRNG preview ID (no OS secure keystore bound).".to_string(),
        })
    }
}

/// Sub-Phase 2.1 persistent Ed25519 Device Identity Manager backed by `SecureKeyStore`.
/// Never falls back to plaintext disk storage when the OS keyring is locked or unavailable.
pub struct DeviceIdentityManager<S: SecureKeyStore> {
    store: S,
    service_name: String,
}

impl<S: SecureKeyStore> DeviceIdentityManager<S> {
    pub fn new(store: S) -> Self {
        Self::with_service(store, DEVICE_KEYCHAIN_SERVICE)
    }

    pub fn with_service(store: S, service_name: impl Into<String>) -> Self {
        Self {
            store,
            service_name: service_name.into(),
        }
    }

    pub fn store(&self) -> &S {
        &self.store
    }

    pub fn load_or_create(&self) -> CoreResult<DeviceIdentitySummary> {
        if let Some(meta) = self.read_metadata()? {
            if meta.revoked {
                return Ok(self.summary_from_meta(&meta));
            }
            let kp = self.load_verified_keypair(&meta)?;
            // Seed & public key match verified; return active identity.
            let _ = kp;
            return Ok(self.summary_from_meta(&meta));
        }

        let rng = OsSecureRandom;
        let device_id = DeviceId::generate(&rng)?;
        let device_uuid = Uuid::new_v4().to_string();
        let kp = Ed25519KeyPair::generate(&rng)?;
        let now = Utc::now();
        let fp = kp.fingerprint_sha256_hex();
        let key_id = format!("ed25519-v1-{}", &fp[..12]);

        let meta = StoredDeviceIdentityMeta {
            schema_version: 1,
            device_id: device_id.as_str().to_string(),
            device_uuid,
            key_id,
            key_version: 1,
            public_key_b64: kp.public_key_b64(),
            fingerprint_sha256: fp,
            created_at: now,
            rotated_at: None,
            revoked: false,
            revoked_at: None,
            server_registered: false,
        };

        let seed = kp.secret_bytes();
        self.store
            .store_secret(&self.service_name, ACCOUNT_SEED, seed.as_bytes())?;
        self.write_metadata(&meta)?;

        Ok(self.summary_from_meta(&meta))
    }

    pub fn sign_pop_challenge(
        &self,
        purpose: &str,
        timestamp_unix: i64,
        nonce: &str,
    ) -> CoreResult<DeviceAuthProof> {
        let (meta, kp) = self.require_active_keypair()?;
        let challenge = DeviceAuthChallenge {
            device_id: meta.device_id,
            key_id: meta.key_id,
            purpose: purpose.to_string(),
            timestamp_unix,
            nonce: nonce.to_string(),
        };
        sign_auth_challenge(&kp, &challenge)
    }

    /// Signs a registration Proof-of-Possession matching `DevicesService.registerDevice`:
    /// `REMOTEX_DEVICE_POP_V1|register|{keyId}|device_register|{timestampUnix}|{nonce}`.
    pub fn sign_registration_pop(
        &self,
        timestamp_unix: i64,
        nonce: &str,
    ) -> CoreResult<DeviceAuthProof> {
        let (meta, kp) = self.require_active_keypair()?;
        let challenge = DeviceAuthChallenge {
            device_id: "register".to_string(),
            key_id: meta.key_id,
            purpose: "device_register".to_string(),
            timestamp_unix,
            nonce: nonce.to_string(),
        };
        sign_auth_challenge(&kp, &challenge)
    }

    /// Binds server-allocated `device_uuid` and `public_device_id` into OS-backed metadata.
    pub fn bind_server_registration(
        &self,
        server_device_uuid: &str,
        server_public_device_id: &str,
    ) -> CoreResult<DeviceIdentitySummary> {
        if server_device_uuid.trim().is_empty() {
            return Err(CoreError::InvalidInput(
                "Server device_uuid cannot be empty".to_string(),
            ));
        }
        let parsed_id = DeviceId::parse(server_public_device_id)?;
        let mut meta = self.read_metadata()?.ok_or_else(|| {
            CoreError::InvalidInput("Device identity is not provisioned yet".to_string())
        })?;
        if meta.revoked {
            return Err(CoreError::DeviceRevoked(
                "Cannot bind server registration to a revoked device identity.".to_string(),
            ));
        }
        meta.device_uuid = server_device_uuid.trim().to_string();
        meta.device_id = parsed_id.as_str().to_string();
        meta.server_registered = true;
        self.write_metadata(&meta)?;
        Ok(self.summary_from_meta(&meta))
    }

    /// Generates a new Ed25519 keypair, signs `rotate:{new_fp}` with the CURRENT active keypair
    /// (matching `DevicesService.rotateDeviceKey`), then persists the new keypair locally.
    pub fn rotate_key_with_pop(
        &self,
        timestamp_unix: i64,
        nonce: &str,
    ) -> CoreResult<(DeviceIdentitySummary, DeviceAuthProof)> {
        let (mut meta, current_kp) = self.require_active_keypair()?;
        let rng = OsSecureRandom;
        let new_kp = Ed25519KeyPair::generate(&rng)?;
        let new_fp = new_kp.fingerprint_sha256_hex();

        let challenge = DeviceAuthChallenge {
            device_id: meta.device_id.clone(),
            key_id: meta.key_id.clone(),
            purpose: format!("rotate:{new_fp}"),
            timestamp_unix,
            nonce: nonce.to_string(),
        };
        let proof = sign_auth_challenge(&current_kp, &challenge)?;

        let next_ver = meta.key_version.saturating_add(1);
        meta.key_version = next_ver;
        meta.key_id = format!("ed25519-v{next_ver}-{}", &new_fp[..12]);
        meta.public_key_b64 = new_kp.public_key_b64();
        meta.fingerprint_sha256 = new_fp;
        meta.rotated_at = Some(Utc::now());

        let seed = new_kp.secret_bytes();
        self.store
            .store_secret(&self.service_name, ACCOUNT_SEED, seed.as_bytes())?;
        self.write_metadata(&meta)?;

        Ok((self.summary_from_meta(&meta), proof))
    }

    pub fn attest_sdp_fingerprint(
        &self,
        session_id: &str,
        role: &str,
        dtls_fp: &str,
        sig_nonce: &str,
    ) -> CoreResult<SdpFingerprintAttestation> {
        let (_meta, kp) = self.require_active_keypair()?;
        sign_sdp_fingerprint(&kp, session_id, role, dtls_fp, sig_nonce)
    }

    /// Rotates the Ed25519 keypair in-place while preserving `device_id` and `device_uuid`.
    pub fn rotate_key(&self) -> CoreResult<DeviceIdentitySummary> {
        let mut meta = self.read_metadata()?.ok_or_else(|| {
            CoreError::InvalidInput("Cannot rotate key before device identity exists".to_string())
        })?;
        if meta.revoked {
            return Err(CoreError::DeviceRevoked(
                "Cannot rotate key of a revoked device identity; explicit reprovisioning required."
                    .to_string(),
            ));
        }

        let rng = OsSecureRandom;
        let new_kp = Ed25519KeyPair::generate(&rng)?;
        let next_ver = meta.key_version.saturating_add(1);
        let fp = new_kp.fingerprint_sha256_hex();

        meta.key_version = next_ver;
        meta.key_id = format!("ed25519-v{next_ver}-{}", &fp[..12]);
        meta.public_key_b64 = new_kp.public_key_b64();
        meta.fingerprint_sha256 = fp;
        meta.rotated_at = Some(Utc::now());

        let seed = new_kp.secret_bytes();
        self.store
            .store_secret(&self.service_name, ACCOUNT_SEED, seed.as_bytes())?;
        self.write_metadata(&meta)?;

        Ok(self.summary_from_meta(&meta))
    }

    /// Permanently revokes local cryptographic material by wiping the Ed25519 private seed
    /// and marking metadata revoked.
    pub fn revoke(&self) -> CoreResult<DeviceIdentitySummary> {
        let mut meta = self.read_metadata()?.ok_or_else(|| {
            CoreError::InvalidInput("Cannot revoke non-existent device identity".to_string())
        })?;
        self.store.delete_secret(&self.service_name, ACCOUNT_SEED)?;
        meta.revoked = true;
        meta.revoked_at = Some(Utc::now());
        self.write_metadata(&meta)?;
        Ok(self.summary_from_meta(&meta))
    }

    /// Explicitly removes revoked state and provisions a brand-new Device ID + Ed25519 keypair.
    pub fn reprovision_after_revocation(&self) -> CoreResult<DeviceIdentitySummary> {
        self.store.delete_secret(&self.service_name, ACCOUNT_SEED)?;
        self.store
            .delete_secret(&self.service_name, ACCOUNT_METADATA)?;
        self.load_or_create()
    }

    fn require_active_keypair(&self) -> CoreResult<(StoredDeviceIdentityMeta, Ed25519KeyPair)> {
        let meta = self.read_metadata()?.ok_or_else(|| {
            CoreError::InvalidInput("Device identity is not provisioned yet".to_string())
        })?;
        if meta.revoked {
            return Err(CoreError::DeviceRevoked(
                "Device identity is revoked and cannot sign challenges or attest sessions."
                    .to_string(),
            ));
        }
        let kp = self.load_verified_keypair(&meta)?;
        Ok((meta, kp))
    }

    fn read_metadata(&self) -> CoreResult<Option<StoredDeviceIdentityMeta>> {
        let Some(raw) = self
            .store
            .load_secret(&self.service_name, ACCOUNT_METADATA)?
        else {
            return Ok(None);
        };
        let meta: StoredDeviceIdentityMeta = serde_json::from_slice(&raw).map_err(|e| {
            CoreError::CryptoFailure(format!("Corrupted device identity metadata: {e}"))
        })?;
        let _ = DeviceId::parse(&meta.device_id)?;
        Ok(Some(meta))
    }

    fn write_metadata(&self, meta: &StoredDeviceIdentityMeta) -> CoreResult<()> {
        let bytes = serde_json::to_vec(meta)
            .map_err(|e| CoreError::Internal(format!("Serialize metadata failed: {e}")))?;
        self.store
            .store_secret(&self.service_name, ACCOUNT_METADATA, &bytes)
    }

    fn load_verified_keypair(&self, meta: &StoredDeviceIdentityMeta) -> CoreResult<Ed25519KeyPair> {
        let seed_vec = Zeroizing::new(
            self.store
                .load_secret(&self.service_name, ACCOUNT_SEED)?
                .ok_or_else(|| {
                    CoreError::CryptoFailure(
                        "Device Ed25519 private key missing from OS secure keystore".to_string(),
                    )
                })?,
        );
        let seed_arr: [u8; 32] = seed_vec.as_slice().try_into().map_err(|_| {
            CoreError::CryptoFailure("Stored Ed25519 private seed has invalid length".to_string())
        })?;
        let kp = Ed25519KeyPair::from_secret_bytes(seed_arr);
        if kp.public_key_b64() != meta.public_key_b64 {
            return Err(CoreError::CryptoFailure(
                "Stored Ed25519 private seed does not match stored public key".to_string(),
            ));
        }
        Ok(kp)
    }

    fn summary_from_meta(&self, meta: &StoredDeviceIdentityMeta) -> DeviceIdentitySummary {
        let device_id = DeviceId::parse(&meta.device_id)
            .expect("StoredDeviceIdentityMeta already validated by read_metadata");
        let status = if meta.revoked {
            DeviceIdentityStatus::Revoked
        } else {
            DeviceIdentityStatus::Active
        };
        let notice = if meta.revoked {
            "Device identity has been revoked locally; private key wiped from secure storage."
                .to_string()
        } else {
            format!(
                "Persistent Ed25519 v{} identity backed by {}.",
                meta.key_version,
                self.store.backend_name()
            )
        };

        DeviceIdentitySummary {
            device_id,
            device_uuid: meta.device_uuid.clone(),
            key_id: meta.key_id.clone(),
            key_version: meta.key_version,
            public_key_b64: meta.public_key_b64.clone(),
            fingerprint_sha256: meta.fingerprint_sha256.clone(),
            status,
            is_persistent: self.store.is_os_backed() && !meta.revoked,
            server_registered: meta.server_registered,
            storage_backend: self.store.backend_name().to_string(),
            created_at: meta.created_at,
            rotated_at: meta.rotated_at,
            revoked_at: meta.revoked_at,
            notice,
        }
    }
}

/// Decodes a base64-encoded Ed25519 public key into 32 raw bytes.
pub fn decode_public_key_b64(public_key_b64: &str) -> CoreResult<[u8; 32]> {
    let raw = B64_STD
        .decode(public_key_b64.as_bytes())
        .map_err(|e| CoreError::CryptoFailure(format!("Invalid public key base64: {e}")))?;
    raw.as_slice()
        .try_into()
        .map_err(|_| CoreError::CryptoFailure("Public key must decode to 32 bytes".to_string()))
}

#[cfg(test)]
mod tests {
    use super::*;
    use remotex_crypto::{
        verify_auth_challenge, verify_sdp_fingerprint, InMemoryKeyStore, StubKeyStore,
    };

    #[test]
    fn parses_valid_and_formatted_device_ids() {
        let id = DeviceId::parse("482 910 334").expect("valid id");
        assert_eq!(id.as_str(), "482910334");
        assert_eq!(id.format_spaced(), "482 910 334");
    }

    #[test]
    fn rejects_invalid_device_ids() {
        assert!(DeviceId::parse("012345678").is_err());
        assert!(DeviceId::parse("12345678").is_err());
        assert!(DeviceId::parse("1234567890").is_err());
        assert!(DeviceId::parse("12345678a").is_err());
    }

    #[test]
    fn ephemeral_preview_provider_is_non_hardcoded_and_non_persistent() {
        let provider = EphemeralPreviewIdentityProvider::default();
        let first = provider.current_identity().expect("first id");
        let second = provider.current_identity().expect("second id");
        assert!(!first.is_persistent);
        assert_ne!(first.device_id, second.device_id);
    }

    #[test]
    fn identity_persists_rotates_and_revokes_cleanly() {
        let store = InMemoryKeyStore::new();
        let mgr_first = DeviceIdentityManager::new(store.clone());
        let created = mgr_first.load_or_create().expect("create");
        assert_eq!(created.status, DeviceIdentityStatus::Active);
        assert_eq!(created.key_version, 1);

        // Reload via separate manager instance backed by the same store
        let mgr_second = DeviceIdentityManager::new(store.clone());
        let loaded = mgr_second.load_or_create().expect("reload");
        assert_eq!(loaded.device_id, created.device_id);
        assert_eq!(loaded.device_uuid, created.device_uuid);
        assert_eq!(loaded.public_key_b64, created.public_key_b64);

        // PoP signature and ADR-007 attestation verify under v1 public key
        let proof = mgr_second
            .sign_pop_challenge("device_register", 1_760_000_123, "rand-nonce")
            .expect("sign pop");
        let pk_v1 = decode_public_key_b64(&loaded.public_key_b64).expect("pk v1");
        assert!(verify_auth_challenge(&pk_v1, &proof).is_ok());

        let sdp = "v=0\r\na=fingerprint:sha-256 00:11:22:33:44:55\r\n";
        let att = mgr_second
            .attest_sdp_fingerprint("sess-42", "host", "00:11:22:33:44:55", "sn1")
            .expect("attest");
        assert!(verify_sdp_fingerprint(&pk_v1, &att, sdp).is_ok());

        // Key rotation increments version, preserves device_id, and invalidates v1 signature verification
        let rotated = mgr_second.rotate_key().expect("rotate");
        assert_eq!(rotated.device_id, created.device_id);
        assert_eq!(rotated.device_uuid, created.device_uuid);
        assert_eq!(rotated.key_version, 2);
        assert_ne!(rotated.public_key_b64, created.public_key_b64);

        let proof_v2 = mgr_second
            .sign_pop_challenge("device_auth", 1_760_000_456, "nonce-2")
            .expect("sign v2");
        let pk_v2 = decode_public_key_b64(&rotated.public_key_b64).expect("pk v2");
        assert!(verify_auth_challenge(&pk_v2, &proof_v2).is_ok());
        assert!(verify_auth_challenge(&pk_v1, &proof_v2).is_err());

        // Revocation deletes seed and blocks further signing/rotation or silent recreation
        let revoked = mgr_second.revoke().expect("revoke");
        assert_eq!(revoked.status, DeviceIdentityStatus::Revoked);
        assert!(!revoked.is_persistent);
        assert!(matches!(
            mgr_second.sign_pop_challenge("device_auth", 1_760_000_999, "n3"),
            Err(CoreError::DeviceRevoked(_))
        ));
        assert!(matches!(
            mgr_second.rotate_key(),
            Err(CoreError::DeviceRevoked(_))
        ));
        let reloaded_revoked = mgr_second.load_or_create().expect("reload revoked");
        assert_eq!(reloaded_revoked.status, DeviceIdentityStatus::Revoked);

        // Explicit reprovisioning allocates a fresh identity
        let reprovisioned = mgr_second
            .reprovision_after_revocation()
            .expect("reprovision");
        assert_eq!(reprovisioned.status, DeviceIdentityStatus::Active);
        assert_eq!(reprovisioned.key_version, 1);
    }

    #[test]
    fn locked_or_unavailable_keyring_fails_honestly_without_plaintext_fallback() {
        let store = InMemoryKeyStore::new();
        store.set_locked(true);
        let mgr = DeviceIdentityManager::new(store.clone());
        assert!(matches!(
            mgr.load_or_create(),
            Err(CoreError::KeyringLocked(_))
        ));

        store.set_locked(false);
        store.set_unavailable(true);
        assert!(matches!(
            mgr.load_or_create(),
            Err(CoreError::KeyringUnavailable(_))
        ));

        let stub_mgr = DeviceIdentityManager::new(StubKeyStore);
        assert!(matches!(
            stub_mgr.load_or_create(),
            Err(CoreError::KeyringUnavailable(_))
        ));
    }

    #[test]
    fn registration_pop_server_binding_and_rotation_pop_match_backend_contract() {
        let store = InMemoryKeyStore::new();
        let mgr = DeviceIdentityManager::new(store);
        let created = mgr.load_or_create().expect("create");
        assert!(!created.server_registered);

        let reg_proof = mgr
            .sign_registration_pop(1_760_000_000, "reg-nonce-1")
            .expect("reg pop");
        assert_eq!(reg_proof.device_id, "register");
        assert_eq!(reg_proof.purpose, "device_register");
        let pk_v1 = decode_public_key_b64(&created.public_key_b64).expect("pk v1");
        assert!(verify_auth_challenge(&pk_v1, &reg_proof).is_ok());

        // Tampered nonce fails verification
        let mut bad_proof = reg_proof.clone();
        bad_proof.nonce = "tampered".to_string();
        assert!(verify_auth_challenge(&pk_v1, &bad_proof).is_err());

        // Server binding updates device_uuid and public device_id
        assert!(mgr.bind_server_registration("", "711222333").is_err());
        assert!(mgr
            .bind_server_registration("srv-uuid-1", "012345678")
            .is_err());
        let bound = mgr
            .bind_server_registration("srv-uuid-1", "711 222 333")
            .expect("bind");
        assert!(bound.server_registered);
        assert_eq!(bound.device_uuid, "srv-uuid-1");
        assert_eq!(bound.device_id.as_str(), "711222333");

        // rotate_key_with_pop signs with old key (pk_v1) over rotate:{new_fp}
        let (rotated, rot_proof) = mgr
            .rotate_key_with_pop(1_760_000_200, "rot-nonce-1")
            .expect("rotate_key_with_pop");
        assert_eq!(rotated.key_version, 2);
        assert_eq!(rotated.device_id.as_str(), "711222333");
        assert_eq!(
            rot_proof.purpose,
            format!("rotate:{}", rotated.fingerprint_sha256)
        );
        assert_eq!(rot_proof.key_id, bound.key_id);
        assert!(verify_auth_challenge(&pk_v1, &rot_proof).is_ok());

        let pk_v2 = decode_public_key_b64(&rotated.public_key_b64).expect("pk v2");
        assert!(verify_auth_challenge(&pk_v2, &rot_proof).is_err());

        // Revoked device refuses registration PoP, server binding, and rotation PoP
        let _ = mgr.revoke().expect("revoke");
        assert!(matches!(
            mgr.sign_registration_pop(1_760_000_300, "n2"),
            Err(CoreError::DeviceRevoked(_))
        ));
        assert!(matches!(
            mgr.bind_server_registration("srv-uuid-2", "711222334"),
            Err(CoreError::DeviceRevoked(_))
        ));
        assert!(matches!(
            mgr.rotate_key_with_pop(1_760_000_300, "n3"),
            Err(CoreError::DeviceRevoked(_))
        ));
    }
}

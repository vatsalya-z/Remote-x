use base64::{engine::general_purpose::STANDARD as B64_STD, Engine as _};
use ed25519_dalek::{Signature, Signer, SigningKey, Verifier, VerifyingKey};
use rand::rngs::OsRng;
use rand::RngCore;
use remotex_core::{CoreError, CoreResult};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::fmt;
use std::sync::{Arc, RwLock};
use zeroize::{Zeroize, ZeroizeOnDrop};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum KeyPairAlgorithm {
    Ed25519,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct PublicKeyDescriptor {
    pub algorithm: KeyPairAlgorithm,
    pub public_key_bytes: Vec<u8>,
}

/// Cryptographically secure random number generator abstraction.
pub trait SecureRandom: Send + Sync {
    fn fill_bytes(&self, dest: &mut [u8]) -> CoreResult<()>;
    fn next_u32_range(&self, min_inclusive: u32, max_inclusive: u32) -> CoreResult<u32>;
}

/// Uses the operating system's CSPRNG via `rand::rngs::OsRng`.
#[derive(Debug, Default, Clone, Copy)]
pub struct OsSecureRandom;

impl SecureRandom for OsSecureRandom {
    fn fill_bytes(&self, dest: &mut [u8]) -> CoreResult<()> {
        let mut rng = OsRng;
        rng.fill_bytes(dest);
        Ok(())
    }

    fn next_u32_range(&self, min_inclusive: u32, max_inclusive: u32) -> CoreResult<u32> {
        if min_inclusive > max_inclusive {
            return Err(CoreError::InvalidInput(
                "min_inclusive cannot exceed max_inclusive".to_string(),
            ));
        }
        let span = u64::from(max_inclusive - min_inclusive) + 1;
        let mut buf = [0u8; 8];
        // Rejection sampling eliminates modulo bias.
        let limit = (u64::MAX / span) * span;
        loop {
            self.fill_bytes(&mut buf)?;
            let val = u64::from_le_bytes(buf);
            if val < limit {
                return Ok(min_inclusive + (val % span) as u32);
            }
        }
    }
}

/// Redacted, auto-zeroizing 32-byte Ed25519 private seed container.
#[derive(Clone, Zeroize, ZeroizeOnDrop)]
pub struct SecretKeyBytes([u8; 32]);

impl SecretKeyBytes {
    pub fn from_bytes(bytes: [u8; 32]) -> Self {
        Self(bytes)
    }

    pub fn as_bytes(&self) -> &[u8; 32] {
        &self.0
    }
}

impl fmt::Debug for SecretKeyBytes {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("SecretKeyBytes([REDACTED])")
    }
}

/// Production Ed25519 device identity signing keypair with automatic zeroization.
#[derive(Clone)]
pub struct Ed25519KeyPair {
    signing_key: SigningKey,
}

impl fmt::Debug for Ed25519KeyPair {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("Ed25519KeyPair")
            .field("public_key_b64", &self.public_key_b64())
            .field("private_key", &"[REDACTED]")
            .finish()
    }
}

impl Ed25519KeyPair {
    pub fn generate(rng: &dyn SecureRandom) -> CoreResult<Self> {
        let mut seed = [0u8; 32];
        rng.fill_bytes(&mut seed)?;
        let kp = Self::from_secret_bytes(seed);
        seed.zeroize();
        Ok(kp)
    }

    pub fn from_secret_bytes(mut bytes: [u8; 32]) -> Self {
        let signing_key = SigningKey::from_bytes(&bytes);
        bytes.zeroize();
        Self { signing_key }
    }

    pub fn secret_bytes(&self) -> SecretKeyBytes {
        SecretKeyBytes(self.signing_key.to_bytes())
    }

    pub fn public_key_bytes(&self) -> [u8; 32] {
        self.signing_key.verifying_key().to_bytes()
    }

    pub fn public_key_b64(&self) -> String {
        B64_STD.encode(self.public_key_bytes())
    }

    pub fn public_key_descriptor(&self) -> PublicKeyDescriptor {
        PublicKeyDescriptor {
            algorithm: KeyPairAlgorithm::Ed25519,
            public_key_bytes: self.public_key_bytes().to_vec(),
        }
    }

    /// Returns lowercase hex SHA-256 of the raw 32-byte Ed25519 public key.
    pub fn fingerprint_sha256_hex(&self) -> String {
        sha256_hex(&self.public_key_bytes())
    }

    pub fn sign(&self, message: &[u8]) -> [u8; 64] {
        self.signing_key.sign(message).to_bytes()
    }

    pub fn verify_ed25519(
        public_key_bytes: &[u8],
        message: &[u8],
        signature_bytes: &[u8],
    ) -> CoreResult<()> {
        let pk_arr: [u8; 32] = public_key_bytes
            .try_into()
            .map_err(|_| CoreError::CryptoFailure("Ed25519 public key must be 32 bytes".into()))?;
        let verifying_key = VerifyingKey::from_bytes(&pk_arr)
            .map_err(|e| CoreError::CryptoFailure(format!("Invalid Ed25519 public key: {e}")))?;

        let sig_arr: [u8; 64] = signature_bytes
            .try_into()
            .map_err(|_| CoreError::CryptoFailure("Ed25519 signature must be 64 bytes".into()))?;
        let signature = Signature::from_bytes(&sig_arr);

        verifying_key
            .verify(message, &signature)
            .map_err(|_| CoreError::CryptoFailure("Ed25519 signature verification failed".into()))
    }
}

pub fn sha256_hex(data: &[u8]) -> String {
    let mut hasher = Sha256::new();
    hasher.update(data);
    let digest = hasher.finalize();
    let mut out = String::with_capacity(64);
    for byte in digest {
        use std::fmt::Write as _;
        let _ = write!(out, "{byte:02x}");
    }
    out
}

/// Device Proof-of-Possession challenge issued by control plane or peer.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct DeviceAuthChallenge {
    pub device_id: String,
    pub key_id: String,
    pub purpose: String,
    pub timestamp_unix: i64,
    pub nonce: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct DeviceAuthProof {
    pub device_id: String,
    pub key_id: String,
    pub purpose: String,
    pub timestamp_unix: i64,
    pub nonce: String,
    pub signature_b64: String,
}

fn canonical_auth_payload(
    device_id: &str,
    key_id: &str,
    purpose: &str,
    timestamp_unix: i64,
    nonce: &str,
) -> String {
    format!("REMOTEX_DEVICE_POP_V1|{device_id}|{key_id}|{purpose}|{timestamp_unix}|{nonce}")
}

pub fn sign_auth_challenge(
    keypair: &Ed25519KeyPair,
    challenge: &DeviceAuthChallenge,
) -> CoreResult<DeviceAuthProof> {
    if challenge.device_id.trim().is_empty()
        || challenge.key_id.trim().is_empty()
        || challenge.purpose.trim().is_empty()
        || challenge.nonce.trim().is_empty()
    {
        return Err(CoreError::InvalidInput(
            "DeviceAuthChallenge fields cannot be empty".to_string(),
        ));
    }
    let payload = canonical_auth_payload(
        &challenge.device_id,
        &challenge.key_id,
        &challenge.purpose,
        challenge.timestamp_unix,
        &challenge.nonce,
    );
    let sig = keypair.sign(payload.as_bytes());
    Ok(DeviceAuthProof {
        device_id: challenge.device_id.clone(),
        key_id: challenge.key_id.clone(),
        purpose: challenge.purpose.clone(),
        timestamp_unix: challenge.timestamp_unix,
        nonce: challenge.nonce.clone(),
        signature_b64: B64_STD.encode(sig),
    })
}

pub fn verify_auth_challenge(public_key_bytes: &[u8], proof: &DeviceAuthProof) -> CoreResult<()> {
    if proof.device_id.trim().is_empty()
        || proof.key_id.trim().is_empty()
        || proof.purpose.trim().is_empty()
        || proof.nonce.trim().is_empty()
    {
        return Err(CoreError::InvalidInput(
            "DeviceAuthProof fields cannot be empty".to_string(),
        ));
    }
    let sig_bytes = B64_STD
        .decode(proof.signature_b64.as_bytes())
        .map_err(|e| CoreError::CryptoFailure(format!("Invalid signature base64: {e}")))?;
    let payload = canonical_auth_payload(
        &proof.device_id,
        &proof.key_id,
        &proof.purpose,
        proof.timestamp_unix,
        &proof.nonce,
    );
    Ed25519KeyPair::verify_ed25519(public_key_bytes, payload.as_bytes(), &sig_bytes)
}

/// ADR-007 Ed25519 attestation binding an SDP DTLS sha-256 fingerprint to the session & device key.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SdpFingerprintAttestation {
    pub session_id: String,
    pub role: String,
    pub dtls_fingerprint_sha256: String,
    pub sig_nonce: String,
    pub signature_b64: String,
}

fn canonical_sdp_attestation_payload(
    session_id: &str,
    role: &str,
    dtls_fingerprint_sha256: &str,
    sig_nonce: &str,
) -> String {
    format!("REMOTEX_ADR007_SDP_V1|{session_id}|{role}|{dtls_fingerprint_sha256}|{sig_nonce}")
}

/// Extracts the first `a=fingerprint:sha-256 <HEX>` value from an SDP offer/answer.
pub fn extract_sdp_dtls_fingerprint(sdp: &str) -> CoreResult<String> {
    for line in sdp.lines() {
        let trimmed = line.trim();
        if let Some(rest) = trimmed.strip_prefix("a=fingerprint:") {
            let mut parts = rest.split_whitespace();
            let alg = parts.next().unwrap_or_default();
            let fp = parts.next().unwrap_or_default();
            if alg.eq_ignore_ascii_case("sha-256") && !fp.is_empty() {
                return Ok(fp.to_ascii_uppercase());
            }
        }
    }
    Err(CoreError::InvalidInput(
        "SDP missing a=fingerprint:sha-256 line".to_string(),
    ))
}

pub fn sign_sdp_fingerprint(
    keypair: &Ed25519KeyPair,
    session_id: &str,
    role: &str,
    dtls_fp: &str,
    sig_nonce: &str,
) -> CoreResult<SdpFingerprintAttestation> {
    if session_id.trim().is_empty()
        || role.trim().is_empty()
        || dtls_fp.trim().is_empty()
        || sig_nonce.trim().is_empty()
    {
        return Err(CoreError::InvalidInput(
            "SDP fingerprint attestation fields cannot be empty".to_string(),
        ));
    }
    let norm_fp = dtls_fp.trim().to_ascii_uppercase();
    let payload = canonical_sdp_attestation_payload(session_id, role, &norm_fp, sig_nonce);
    let sig = keypair.sign(payload.as_bytes());
    Ok(SdpFingerprintAttestation {
        session_id: session_id.to_string(),
        role: role.to_string(),
        dtls_fingerprint_sha256: norm_fp,
        sig_nonce: sig_nonce.to_string(),
        signature_b64: B64_STD.encode(sig),
    })
}

pub fn verify_sdp_fingerprint(
    public_key_bytes: &[u8],
    att: &SdpFingerprintAttestation,
    sdp: &str,
) -> CoreResult<()> {
    let observed_fp = extract_sdp_dtls_fingerprint(sdp)?;
    if !observed_fp.eq_ignore_ascii_case(&att.dtls_fingerprint_sha256) {
        return Err(CoreError::CryptoFailure(
            "SDP DTLS sha-256 fingerprint mismatch against signed attestation".to_string(),
        ));
    }
    let sig_bytes = B64_STD
        .decode(att.signature_b64.as_bytes())
        .map_err(|e| CoreError::CryptoFailure(format!("Invalid SDP signature base64: {e}")))?;
    let norm_fp = att.dtls_fingerprint_sha256.trim().to_ascii_uppercase();
    let payload =
        canonical_sdp_attestation_payload(&att.session_id, &att.role, &norm_fp, &att.sig_nonce);
    Ed25519KeyPair::verify_ed25519(public_key_bytes, payload.as_bytes(), &sig_bytes)
}

/// Computes a 6-character visual Short Authentication String (SAS) from session + both DTLS fingerprints.
pub fn compute_visual_sas(session_id: &str, viewer_dtls_fp: &str, host_dtls_fp: &str) -> String {
    const ALPHABET: &[u8; 32] = b"23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
    let mut hasher = Sha256::new();
    hasher.update(b"REMOTEX_SAS_V1|");
    hasher.update(session_id.as_bytes());
    hasher.update(b"|");
    hasher.update(viewer_dtls_fp.trim().to_ascii_uppercase().as_bytes());
    hasher.update(b"|");
    hasher.update(host_dtls_fp.trim().to_ascii_uppercase().as_bytes());
    let digest = hasher.finalize();
    let mut sas = String::with_capacity(6);
    for byte in digest.iter().take(6) {
        sas.push(ALPHABET[(byte % 32) as usize] as char);
    }
    sas
}

/// Secure OS-backed secret storage contract (Apple Keychain, Windows DPAPI/CredMan, Linux Secret Service).
/// Implementations MUST never silently fall back to plaintext files when unavailable or locked.
pub trait SecureKeyStore: Send + Sync {
    fn backend_name(&self) -> &'static str;
    fn is_os_backed(&self) -> bool;
    fn store_secret(&self, service: &str, account: &str, secret: &[u8]) -> CoreResult<()>;
    fn load_secret(&self, service: &str, account: &str) -> CoreResult<Option<Vec<u8>>>;
    fn delete_secret(&self, service: &str, account: &str) -> CoreResult<()>;
}

/// Key lifecycle abstraction retained for backwards compatibility.
pub trait KeyLifecycle: Send + Sync {
    fn load_or_create_public_key(&self) -> CoreResult<PublicKeyDescriptor>;
    fn sign_payload(&self, payload: &[u8]) -> CoreResult<Vec<u8>>;
    fn revoke_local_key(&self) -> CoreResult<()>;
}

/// Honest unavailability stub for platforms or tests lacking an active OS keyring backend.
#[derive(Debug, Default, Clone, Copy)]
pub struct StubKeyStore;

impl SecureKeyStore for StubKeyStore {
    fn backend_name(&self) -> &'static str {
        "stub-unavailable"
    }

    fn is_os_backed(&self) -> bool {
        false
    }

    fn store_secret(&self, _service: &str, _account: &str, _secret: &[u8]) -> CoreResult<()> {
        Err(CoreError::KeyringUnavailable(
            "OS keyring backend is unavailable or unimplemented on this target; plaintext storage is prohibited.".to_string(),
        ))
    }

    fn load_secret(&self, _service: &str, _account: &str) -> CoreResult<Option<Vec<u8>>> {
        Err(CoreError::KeyringUnavailable(
            "OS keyring backend is unavailable or unimplemented on this target; plaintext storage is prohibited.".to_string(),
        ))
    }

    fn delete_secret(&self, _service: &str, _account: &str) -> CoreResult<()> {
        Err(CoreError::KeyringUnavailable(
            "OS keyring backend is unavailable or unimplemented on this target; plaintext storage is prohibited.".to_string(),
        ))
    }
}

impl KeyLifecycle for StubKeyStore {
    fn load_or_create_public_key(&self) -> CoreResult<PublicKeyDescriptor> {
        Err(CoreError::KeyringUnavailable(
            "OS-backed key storage is unavailable in StubKeyStore".to_string(),
        ))
    }

    fn sign_payload(&self, _payload: &[u8]) -> CoreResult<Vec<u8>> {
        Err(CoreError::KeyringUnavailable(
            "OS-backed signing is unavailable in StubKeyStore".to_string(),
        ))
    }

    fn revoke_local_key(&self) -> CoreResult<()> {
        Err(CoreError::KeyringUnavailable(
            "OS-backed revocation is unavailable in StubKeyStore".to_string(),
        ))
    }
}

/// Volatile in-memory `SecureKeyStore` intended solely for automated tests (never written to disk).
#[derive(Debug, Default, Clone)]
pub struct InMemoryKeyStore {
    inner: Arc<RwLock<InMemoryState>>,
}

#[derive(Debug, Default)]
struct InMemoryState {
    entries: HashMap<(String, String), Vec<u8>>,
    locked: bool,
    unavailable: bool,
}

impl InMemoryKeyStore {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn set_locked(&self, locked: bool) {
        if let Ok(mut guard) = self.inner.write() {
            guard.locked = locked;
        }
    }

    pub fn set_unavailable(&self, unavailable: bool) {
        if let Ok(mut guard) = self.inner.write() {
            guard.unavailable = unavailable;
        }
    }

    fn check_ready(guard: &InMemoryState) -> CoreResult<()> {
        if guard.unavailable {
            return Err(CoreError::KeyringUnavailable(
                "Simulated keyring unavailable".to_string(),
            ));
        }
        if guard.locked {
            return Err(CoreError::KeyringLocked(
                "Simulated locked keyring".to_string(),
            ));
        }
        Ok(())
    }
}

impl SecureKeyStore for InMemoryKeyStore {
    fn backend_name(&self) -> &'static str {
        "in-memory-test-only"
    }

    fn is_os_backed(&self) -> bool {
        false
    }

    fn store_secret(&self, service: &str, account: &str, secret: &[u8]) -> CoreResult<()> {
        let mut guard = self
            .inner
            .write()
            .map_err(|_| CoreError::Internal("InMemoryKeyStore lock poisoned".to_string()))?;
        Self::check_ready(&guard)?;
        guard
            .entries
            .insert((service.to_string(), account.to_string()), secret.to_vec());
        Ok(())
    }

    fn load_secret(&self, service: &str, account: &str) -> CoreResult<Option<Vec<u8>>> {
        let guard = self
            .inner
            .read()
            .map_err(|_| CoreError::Internal("InMemoryKeyStore lock poisoned".to_string()))?;
        Self::check_ready(&guard)?;
        Ok(guard
            .entries
            .get(&(service.to_string(), account.to_string()))
            .cloned())
    }

    fn delete_secret(&self, service: &str, account: &str) -> CoreResult<()> {
        let mut guard = self
            .inner
            .write()
            .map_err(|_| CoreError::Internal("InMemoryKeyStore lock poisoned".to_string()))?;
        Self::check_ready(&guard)?;
        if let Some(mut old) = guard
            .entries
            .remove(&(service.to_string(), account.to_string()))
        {
            old.zeroize();
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn os_secure_random_fills_distinct_bytes() {
        let rng = OsSecureRandom;
        let mut a = [0u8; 32];
        let mut b = [0u8; 32];
        rng.fill_bytes(&mut a).expect("fill_bytes a");
        rng.fill_bytes(&mut b).expect("fill_bytes b");
        assert_ne!(a, [0u8; 32]);
        assert_ne!(a, b);
    }

    #[test]
    fn os_secure_random_respects_bounds() {
        let rng = OsSecureRandom;
        for _ in 0..50 {
            let v = rng.next_u32_range(100_000_000, 999_999_999).expect("range");
            assert!((100_000_000..=999_999_999).contains(&v));
        }
    }

    #[test]
    fn secret_key_debug_is_redacted() {
        let sk = SecretKeyBytes::from_bytes([0xAB; 32]);
        let formatted = format!("{sk:?}");
        assert!(!formatted.contains("171"));
        assert!(!formatted.contains("AB"));
        assert!(formatted.contains("REDACTED"));
    }

    #[test]
    fn ed25519_pop_and_adr007_sdp_attestation_reject_tampering() {
        let rng = OsSecureRandom;
        let kp = Ed25519KeyPair::generate(&rng).expect("keygen");
        let challenge = DeviceAuthChallenge {
            device_id: "482910334".to_string(),
            key_id: "k1".to_string(),
            purpose: "websocket_connect".to_string(),
            timestamp_unix: 1_760_000_000,
            nonce: "nonce-123".to_string(),
        };
        let mut proof = sign_auth_challenge(&kp, &challenge).expect("sign pop");
        assert!(verify_auth_challenge(&kp.public_key_bytes(), &proof).is_ok());

        proof.nonce = "nonce-tampered".to_string();
        assert!(verify_auth_challenge(&kp.public_key_bytes(), &proof).is_err());

        let sdp = "v=0\r\na=fingerprint:sha-256 AA:BB:CC:DD:EE:FF:00:11\r\n";
        let fp = extract_sdp_dtls_fingerprint(sdp).expect("fp");
        let att = sign_sdp_fingerprint(&kp, "sess-1", "host", &fp, "snonce").expect("sign sdp");
        assert!(verify_sdp_fingerprint(&kp.public_key_bytes(), &att, sdp).is_ok());

        let tampered_sdp = "v=0\r\na=fingerprint:sha-256 AB:BB:CC:DD:EE:FF:00:11\r\n";
        assert!(verify_sdp_fingerprint(&kp.public_key_bytes(), &att, tampered_sdp).is_err());

        let sas1 = compute_visual_sas("sess-1", &fp, &fp);
        let sas2 = compute_visual_sas("sess-1", &fp, &fp);
        assert_eq!(sas1.len(), 6);
        assert_eq!(sas1, sas2);
    }

    #[test]
    fn stub_keystore_reports_unavailable_without_plaintext_fallback() {
        let store = StubKeyStore;
        assert!(matches!(
            store.load_or_create_public_key(),
            Err(CoreError::KeyringUnavailable(_))
        ));
        assert!(matches!(
            store.store_secret("io.remotex.desktop", "test", b"secret"),
            Err(CoreError::KeyringUnavailable(_))
        ));
    }
}

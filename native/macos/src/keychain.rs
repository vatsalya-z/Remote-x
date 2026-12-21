//! Apple Keychain `SecureKeyStore` backend (`security-framework`, 100% safe Rust).
//! Maps macOS Security.framework OSStatus errors to honest RemoteX `CoreError` states
//! (`KeyringLocked`, `KeyringUnavailable`) without any plaintext disk fallback.

use remotex_core::{CoreError, CoreResult};
use remotex_crypto::SecureKeyStore;

#[derive(Debug, Default, Clone, Copy)]
pub struct MacOsKeychainStore;

#[cfg(target_os = "macos")]
mod imp {
    use super::*;
    use security_framework::passwords::{
        delete_generic_password, get_generic_password, set_generic_password,
    };

    const ERR_SEC_ITEM_NOT_FOUND: i32 = -25300;
    const ERR_SEC_INTERACTION_NOT_ALLOWED: i32 = -25308;
    const ERR_SEC_AUTH_FAILED: i32 = -25293;
    const ERR_SEC_USER_CANCELED: i32 = -128;
    const ERR_SEC_NO_SUCH_KEYCHAIN: i32 = -25294;
    const ERR_SEC_NOT_AVAILABLE: i32 = -25291;

    pub fn map_keychain_error(err: security_framework::base::Error) -> CoreError {
        match err.code() {
            ERR_SEC_INTERACTION_NOT_ALLOWED | ERR_SEC_AUTH_FAILED | ERR_SEC_USER_CANCELED => {
                CoreError::KeyringLocked(format!(
                    "Apple Keychain access denied or locked (OSStatus {}): {err}",
                    err.code()
                ))
            }
            ERR_SEC_NO_SUCH_KEYCHAIN | ERR_SEC_NOT_AVAILABLE => {
                CoreError::KeyringUnavailable(format!(
                    "Apple Keychain unavailable (OSStatus {}): {err}",
                    err.code()
                ))
            }
            code => CoreError::CryptoFailure(format!(
                "Apple Keychain operation failed (OSStatus {code}): {err}"
            )),
        }
    }

    pub fn store(service: &str, account: &str, secret: &[u8]) -> CoreResult<()> {
        set_generic_password(service, account, secret).map_err(map_keychain_error)
    }

    pub fn load(service: &str, account: &str) -> CoreResult<Option<Vec<u8>>> {
        match get_generic_password(service, account) {
            Ok(bytes) => Ok(Some(bytes)),
            Err(err) if err.code() == ERR_SEC_ITEM_NOT_FOUND => Ok(None),
            Err(err) => Err(map_keychain_error(err)),
        }
    }

    pub fn delete(service: &str, account: &str) -> CoreResult<()> {
        match delete_generic_password(service, account) {
            Ok(()) => Ok(()),
            Err(err) if err.code() == ERR_SEC_ITEM_NOT_FOUND => Ok(()),
            Err(err) => Err(map_keychain_error(err)),
        }
    }
}

impl SecureKeyStore for MacOsKeychainStore {
    fn backend_name(&self) -> &'static str {
        "macOS Apple Keychain"
    }

    fn is_os_backed(&self) -> bool {
        cfg!(target_os = "macos")
    }

    fn store_secret(&self, service: &str, account: &str, secret: &[u8]) -> CoreResult<()> {
        #[cfg(target_os = "macos")]
        {
            imp::store(service, account, secret)
        }
        #[cfg(not(target_os = "macos"))]
        {
            let _ = (service, account, secret);
            Err(CoreError::KeyringUnavailable(
                "MacOsKeychainStore is only available on macOS hosts.".to_string(),
            ))
        }
    }

    fn load_secret(&self, service: &str, account: &str) -> CoreResult<Option<Vec<u8>>> {
        #[cfg(target_os = "macos")]
        {
            imp::load(service, account)
        }
        #[cfg(not(target_os = "macos"))]
        {
            let _ = (service, account);
            Err(CoreError::KeyringUnavailable(
                "MacOsKeychainStore is only available on macOS hosts.".to_string(),
            ))
        }
    }

    fn delete_secret(&self, service: &str, account: &str) -> CoreResult<()> {
        #[cfg(target_os = "macos")]
        {
            imp::delete(service, account)
        }
        #[cfg(not(target_os = "macos"))]
        {
            let _ = (service, account);
            Err(CoreError::KeyringUnavailable(
                "MacOsKeychainStore is only available on macOS hosts.".to_string(),
            ))
        }
    }
}

#[cfg(all(test, target_os = "macos"))]
mod tests {
    use super::*;
    use remotex_crypto::{verify_auth_challenge, verify_sdp_fingerprint};
    use remotex_device_identity::{
        decode_public_key_b64, DeviceIdentityManager, DeviceIdentityStatus,
    };

    /// Hardware-in-the-loop live Apple Keychain test (run with `--ignored --nocapture`).
    /// Uses an ephemeral service identifier and cleans up all Keychain items before returning.
    #[test]
    #[ignore]
    fn macos_keychain_live_identity_lifecycle() {
        let test_service = format!("io.remotex.desktop.hiltest.{}", uuid::Uuid::new_v4());
        let mgr1 = DeviceIdentityManager::with_service(MacOsKeychainStore, &test_service);

        let created = mgr1
            .load_or_create()
            .expect("create persistent identity in Apple Keychain");
        assert!(created.is_persistent);
        assert_eq!(created.status, DeviceIdentityStatus::Active);
        assert_eq!(created.storage_backend, "macOS Apple Keychain");
        assert_eq!(created.key_version, 1);

        // Reload via separate manager instance to confirm Keychain persistence across restarts
        let mgr2 = DeviceIdentityManager::with_service(MacOsKeychainStore, &test_service);
        let reloaded = mgr2
            .load_or_create()
            .expect("reload identity from Apple Keychain");
        assert_eq!(reloaded.device_id, created.device_id);
        assert_eq!(reloaded.device_uuid, created.device_uuid);
        assert_eq!(reloaded.public_key_b64, created.public_key_b64);

        // Sign & verify Device PoP and ADR-007 SDP attestation
        let pop = mgr2
            .sign_pop_challenge("hil_verify", 1_760_000_000, "kc-nonce")
            .expect("sign pop");
        let pk_v1 = decode_public_key_b64(&reloaded.public_key_b64).expect("decode pk");
        assert!(verify_auth_challenge(&pk_v1, &pop).is_ok());

        let sdp = "v=0\r\na=fingerprint:sha-256 12:34:56:78:9A:BC:DE:F0\r\n";
        let att = mgr2
            .attest_sdp_fingerprint("hil-sess", "host", "12:34:56:78:9A:BC:DE:F0", "sn")
            .expect("attest sdp");
        assert!(verify_sdp_fingerprint(&pk_v1, &att, sdp).is_ok());

        // Rotate keypair inside Apple Keychain
        let rotated = mgr2.rotate_key().expect("rotate key in Apple Keychain");
        assert_eq!(rotated.device_id, created.device_id);
        assert_eq!(rotated.key_version, 2);
        assert_ne!(rotated.public_key_b64, created.public_key_b64);

        // Revoke identity and confirm private key wiped & signing rejected
        let revoked = mgr2.revoke().expect("revoke identity in Apple Keychain");
        assert_eq!(revoked.status, DeviceIdentityStatus::Revoked);
        assert!(matches!(
            mgr2.sign_pop_challenge("post_revoke", 1_760_000_001, "n"),
            Err(CoreError::DeviceRevoked(_))
        ));

        // Clean up temporary Keychain entries so test leaves host Keychain spotless
        let store = MacOsKeychainStore;
        let _ = store.delete_secret(&test_service, "device.identity.ed25519.seed.v1");
        let _ = store.delete_secret(&test_service, "device.identity.meta.v1");
    }
}

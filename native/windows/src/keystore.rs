//! Windows DPAPI (`CryptProtectData`) + Credential Manager (`CredWriteW` / `CredReadW`)
//! secure key storage. Strictly prohibits plaintext file fallback.

use remotex_core::{CoreError, CoreResult};
use remotex_crypto::SecureKeyStore;

#[derive(Debug, Default, Clone, Copy)]
pub struct WindowsKeyStore;

#[cfg(target_os = "windows")]
impl WindowsKeyStore {
    fn target_name(service: &str, account: &str) -> Vec<u16> {
        format!("{service}:{account}")
            .encode_utf16()
            .chain(std::iter::once(0))
            .collect()
    }

    fn dpapi_protect(plaintext: &[u8]) -> CoreResult<Vec<u8>> {
        use windows::Win32::Foundation::{LocalFree, HLOCAL};
        use windows::Win32::Security::Cryptography::{
            CryptProtectData, CRYPTPROTECT_UI_FORBIDDEN, CRYPT_INTEGER_BLOB,
        };

        let in_blob = CRYPT_INTEGER_BLOB {
            cbData: plaintext.len() as u32,
            pbData: plaintext.as_ptr() as *mut u8,
        };
        let mut out_blob = CRYPT_INTEGER_BLOB::default();
        unsafe {
            CryptProtectData(
                &in_blob,
                None,
                None,
                None,
                None,
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut out_blob,
            )
            .map_err(|e| {
                CoreError::KeyringUnavailable(format!("DPAPI CryptProtectData failed: {e}"))
            })?;
            let slice = std::slice::from_raw_parts(out_blob.pbData, out_blob.cbData as usize);
            let protected = slice.to_vec();
            let _ = LocalFree(Some(HLOCAL(out_blob.pbData.cast())));
            Ok(protected)
        }
    }

    fn dpapi_unprotect(ciphertext: &[u8]) -> CoreResult<Vec<u8>> {
        use windows::Win32::Foundation::{LocalFree, HLOCAL};
        use windows::Win32::Security::Cryptography::{
            CryptUnprotectData, CRYPTPROTECT_UI_FORBIDDEN, CRYPT_INTEGER_BLOB,
        };

        let in_blob = CRYPT_INTEGER_BLOB {
            cbData: ciphertext.len() as u32,
            pbData: ciphertext.as_ptr() as *mut u8,
        };
        let mut out_blob = CRYPT_INTEGER_BLOB::default();
        unsafe {
            CryptUnprotectData(
                &in_blob,
                None,
                None,
                None,
                None,
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut out_blob,
            )
            .map_err(|e| {
                CoreError::KeyringLocked(format!("DPAPI CryptUnprotectData failed: {e}"))
            })?;
            let slice = std::slice::from_raw_parts(out_blob.pbData, out_blob.cbData as usize);
            let plaintext = slice.to_vec();
            std::ptr::write_bytes(out_blob.pbData, 0, out_blob.cbData as usize);
            let _ = LocalFree(Some(HLOCAL(out_blob.pbData.cast())));
            Ok(plaintext)
        }
    }
}

impl SecureKeyStore for WindowsKeyStore {
    fn backend_name(&self) -> &'static str {
        #[cfg(target_os = "windows")]
        {
            "Windows DPAPI + Credential Manager"
        }
        #[cfg(not(target_os = "windows"))]
        {
            "Windows DPAPI + Credential Manager (Non-Windows Host)"
        }
    }

    fn is_os_backed(&self) -> bool {
        cfg!(target_os = "windows")
    }

    fn store_secret(&self, service: &str, account: &str, secret: &[u8]) -> CoreResult<()> {
        #[cfg(target_os = "windows")]
        {
            use windows::core::PWSTR;
            use windows::Win32::Security::Credentials::{
                CredWriteW, CREDENTIALW, CRED_PERSIST_LOCAL_MACHINE, CRED_TYPE_GENERIC,
            };

            let mut protected = Self::dpapi_protect(secret)?;
            let mut target = Self::target_name(service, account);
            let cred = CREDENTIALW {
                Type: CRED_TYPE_GENERIC,
                TargetName: PWSTR(target.as_mut_ptr()),
                CredentialBlobSize: protected.len() as u32,
                CredentialBlob: protected.as_mut_ptr(),
                Persist: CRED_PERSIST_LOCAL_MACHINE,
                ..Default::default()
            };
            unsafe {
                CredWriteW(&cred, 0).map_err(|e| {
                    CoreError::KeyringUnavailable(format!("CredWriteW failed: {e}"))
                })?;
            }
            Ok(())
        }
        #[cfg(not(target_os = "windows"))]
        {
            let _ = (service, account, secret);
            Err(CoreError::KeyringUnavailable(
                "Windows DPAPI/Credential Manager is only available on Windows 10/11; plaintext fallback is prohibited."
                    .to_string(),
            ))
        }
    }

    fn load_secret(&self, service: &str, account: &str) -> CoreResult<Option<Vec<u8>>> {
        #[cfg(target_os = "windows")]
        {
            use windows::core::PCWSTR;
            use windows::Win32::Foundation::ERROR_NOT_FOUND;
            use windows::Win32::Security::Credentials::{
                CredFree, CredReadW, CREDENTIALW, CRED_TYPE_GENERIC,
            };

            let target = Self::target_name(service, account);
            let mut cred_ptr: *mut CREDENTIALW = std::ptr::null_mut();
            let res = unsafe {
                CredReadW(
                    PCWSTR(target.as_ptr()),
                    CRED_TYPE_GENERIC,
                    Some(0),
                    &mut cred_ptr,
                )
            };
            if let Err(err) = res {
                if err.code() == ERROR_NOT_FOUND.to_hresult() {
                    return Ok(None);
                }
                return Err(CoreError::KeyringUnavailable(format!(
                    "CredReadW failed: {err}"
                )));
            }
            if cred_ptr.is_null() {
                return Ok(None);
            }
            let protected = unsafe {
                let c = &*cred_ptr;
                let bytes =
                    std::slice::from_raw_parts(c.CredentialBlob, c.CredentialBlobSize as usize)
                        .to_vec();
                CredFree(cred_ptr.cast());
                bytes
            };
            Self::dpapi_unprotect(&protected).map(Some)
        }
        #[cfg(not(target_os = "windows"))]
        {
            let _ = (service, account);
            Err(CoreError::KeyringUnavailable(
                "Windows DPAPI/Credential Manager is only available on Windows 10/11; plaintext fallback is prohibited."
                    .to_string(),
            ))
        }
    }

    fn delete_secret(&self, service: &str, account: &str) -> CoreResult<()> {
        #[cfg(target_os = "windows")]
        {
            use windows::core::PCWSTR;
            use windows::Win32::Foundation::ERROR_NOT_FOUND;
            use windows::Win32::Security::Credentials::{CredDeleteW, CRED_TYPE_GENERIC};

            let target = Self::target_name(service, account);
            let res = unsafe { CredDeleteW(PCWSTR(target.as_ptr()), CRED_TYPE_GENERIC, Some(0)) };
            if let Err(err) = res {
                if err.code() == ERROR_NOT_FOUND.to_hresult() {
                    return Ok(());
                }
                return Err(CoreError::KeyringUnavailable(format!(
                    "CredDeleteW failed: {err}"
                )));
            }
            Ok(())
        }
        #[cfg(not(target_os = "windows"))]
        {
            let _ = (service, account);
            Err(CoreError::KeyringUnavailable(
                "Windows DPAPI/Credential Manager is only available on Windows 10/11.".to_string(),
            ))
        }
    }
}

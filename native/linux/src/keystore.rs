//! Linux Freedesktop Secret Service (`oo7::dbus::Service`) key storage.
//! Strictly D-Bus Secret Service only — NEVER uses file-based/plaintext fallback.

use remotex_core::{CoreError, CoreResult};
use remotex_crypto::SecureKeyStore;

#[derive(Debug, Default, Clone, Copy)]
pub struct LinuxKeyStore;

#[cfg(target_os = "linux")]
impl LinuxKeyStore {
    fn run_async<T, F>(fut: F) -> CoreResult<T>
    where
        F: std::future::Future<Output = CoreResult<T>>,
    {
        if let Ok(handle) = tokio::runtime::Handle::try_current() {
            tokio::task::block_in_place(|| handle.block_on(fut))
        } else {
            let rt = tokio::runtime::Builder::new_current_thread()
                .enable_all()
                .build()
                .map_err(|e| CoreError::Internal(format!("Tokio runtime build failed: {e}")))?;
            rt.block_on(fut)
        }
    }

    async fn open_unlocked_default_collection() -> CoreResult<oo7::dbus::Collection<'static>> {
        let service = oo7::dbus::Service::new().await.map_err(|e| {
            CoreError::KeyringUnavailable(format!("Secret Service unavailable: {e}"))
        })?;
        let collection = service.default_collection().await.map_err(|e| {
            CoreError::KeyringUnavailable(format!("Default Secret Service collection missing: {e}"))
        })?;
        let locked = collection
            .is_locked()
            .await
            .map_err(|e| CoreError::KeyringUnavailable(format!("Lock probe failed: {e}")))?;
        if locked {
            return Err(CoreError::KeyringLocked(
                "Linux Secret Service keyring is locked; unlock GNOME Keyring or KWallet first. Plaintext fallback is prohibited."
                    .to_string(),
            ));
        }
        Ok(collection)
    }
}

impl SecureKeyStore for LinuxKeyStore {
    fn backend_name(&self) -> &'static str {
        #[cfg(target_os = "linux")]
        {
            "Linux Freedesktop Secret Service (oo7 D-Bus)"
        }
        #[cfg(not(target_os = "linux"))]
        {
            "Linux Freedesktop Secret Service (Non-Linux Host)"
        }
    }

    fn is_os_backed(&self) -> bool {
        cfg!(target_os = "linux")
    }

    fn store_secret(&self, service: &str, account: &str, secret: &[u8]) -> CoreResult<()> {
        #[cfg(target_os = "linux")]
        {
            let service_s = service.to_string();
            let account_s = account.to_string();
            let secret_vec = secret.to_vec();
            Self::run_async(async move {
                let col = Self::open_unlocked_default_collection().await?;
                let attrs = std::collections::HashMap::from([
                    ("service", service_s.as_str()),
                    ("account", account_s.as_str()),
                ]);
                let label = format!("{service_s}:{account_s}");
                col.create_item(&label, &attrs, secret_vec, true, "application/octet-stream")
                    .await
                    .map_err(|e| {
                        CoreError::KeyringUnavailable(format!("Secret store failed: {e}"))
                    })?;
                Ok(())
            })
        }
        #[cfg(not(target_os = "linux"))]
        {
            let _ = (service, account, secret);
            Err(CoreError::KeyringUnavailable(
                "Linux Secret Service (oo7) is only available on Linux; plaintext fallback is prohibited."
                    .to_string(),
            ))
        }
    }

    fn load_secret(&self, service: &str, account: &str) -> CoreResult<Option<Vec<u8>>> {
        #[cfg(target_os = "linux")]
        {
            let service_s = service.to_string();
            let account_s = account.to_string();
            Self::run_async(async move {
                let col = Self::open_unlocked_default_collection().await?;
                let attrs = std::collections::HashMap::from([
                    ("service", service_s.as_str()),
                    ("account", account_s.as_str()),
                ]);
                let items = col.search_items(&attrs).await.map_err(|e| {
                    CoreError::KeyringUnavailable(format!("Secret lookup failed: {e}"))
                })?;
                let Some(item) = items.into_iter().next() else {
                    return Ok(None);
                };
                if item.is_locked().await.unwrap_or(false) {
                    return Err(CoreError::KeyringLocked(
                        "Stored Secret Service item is locked; unlock keyring first.".to_string(),
                    ));
                }
                let secret = item.secret().await.map_err(|e| {
                    CoreError::KeyringUnavailable(format!("Secret read failed: {e}"))
                })?;
                Ok(Some(secret.to_vec()))
            })
        }
        #[cfg(not(target_os = "linux"))]
        {
            let _ = (service, account);
            Err(CoreError::KeyringUnavailable(
                "Linux Secret Service (oo7) is only available on Linux; plaintext fallback is prohibited."
                    .to_string(),
            ))
        }
    }

    fn delete_secret(&self, service: &str, account: &str) -> CoreResult<()> {
        #[cfg(target_os = "linux")]
        {
            let service_s = service.to_string();
            let account_s = account.to_string();
            Self::run_async(async move {
                let col = Self::open_unlocked_default_collection().await?;
                let attrs = std::collections::HashMap::from([
                    ("service", service_s.as_str()),
                    ("account", account_s.as_str()),
                ]);
                let items = col.search_items(&attrs).await.map_err(|e| {
                    CoreError::KeyringUnavailable(format!("Secret search failed: {e}"))
                })?;
                for item in items {
                    let _ = item.delete().await;
                }
                Ok(())
            })
        }
        #[cfg(not(target_os = "linux"))]
        {
            let _ = (service, account);
            Err(CoreError::KeyringUnavailable(
                "Linux Secret Service (oo7) is only available on Linux.".to_string(),
            ))
        }
    }
}

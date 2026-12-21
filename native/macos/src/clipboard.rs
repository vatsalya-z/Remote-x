//! Native macOS UTF-8 clipboard access backed by `NSPasteboard`.
//! Hard-capped at 64 KiB and change-count tracked to prevent sync echo loops.

use remotex_core::{CoreError, CoreResult};

pub const MAX_CLIPBOARD_UTF8_BYTES: usize = 64 * 1024;

#[derive(Debug, Default)]
pub struct MacOsClipboard;

impl MacOsClipboard {
    /// Returns the monotonic `NSPasteboard.changeCount` on macOS, or `None` on other platforms.
    pub fn change_count() -> Option<i64> {
        #[cfg(target_os = "macos")]
        {
            let count = unsafe { crate::ffi::rx_macos_clipboard_change_count() };
            if count >= 0 {
                Some(count)
            } else {
                None
            }
        }
        #[cfg(not(target_os = "macos"))]
        {
            None
        }
    }

    /// Reads UTF-8 text from the system clipboard up to [`MAX_CLIPBOARD_UTF8_BYTES`].
    /// Returns `Ok(None)` when the clipboard is empty, non-text, or exceeds the safety cap.
    pub fn read_text() -> CoreResult<Option<String>> {
        #[cfg(target_os = "macos")]
        {
            let mut buf = vec![0u8; MAX_CLIPBOARD_UTF8_BYTES];
            let mut written: u32 = 0;
            let rc = unsafe {
                crate::ffi::rx_macos_clipboard_read_utf8(
                    buf.as_mut_ptr(),
                    buf.len() as u32,
                    &mut written,
                )
            };
            match rc {
                0 => {
                    buf.truncate(written as usize);
                    let text = String::from_utf8(buf).map_err(|_| {
                        CoreError::InvalidInput("Clipboard did not contain valid UTF-8".into())
                    })?;
                    Ok(Some(text))
                }
                1 | -2 => Ok(None),
                code => Err(CoreError::Internal(format!(
                    "NSPasteboard read failed (code {code})"
                ))),
            }
        }
        #[cfg(not(target_os = "macos"))]
        {
            Ok(None)
        }
    }

    /// Writes UTF-8 text to the system clipboard and returns the new `changeCount`
    /// so the local watcher can suppress echo-loop re-transmission.
    pub fn write_text(text: &str) -> CoreResult<i64> {
        if text.len() > MAX_CLIPBOARD_UTF8_BYTES {
            return Err(CoreError::InvalidInput(format!(
                "Clipboard payload exceeds {MAX_CLIPBOARD_UTF8_BYTES} byte limit"
            )));
        }
        #[cfg(target_os = "macos")]
        {
            let mut new_count: i64 = -1;
            let rc = unsafe {
                crate::ffi::rx_macos_clipboard_write_utf8(
                    text.as_ptr(),
                    text.len() as u32,
                    &mut new_count,
                )
            };
            if rc != 0 {
                return Err(CoreError::Internal(format!(
                    "NSPasteboard write failed (code {rc})"
                )));
            }
            Ok(new_count)
        }
        #[cfg(not(target_os = "macos"))]
        {
            Err(CoreError::NotImplemented(
                "MacOsClipboard is only available on macOS".into(),
            ))
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_oversized_clipboard_write() {
        let big = "a".repeat(MAX_CLIPBOARD_UTF8_BYTES + 1);
        assert!(matches!(
            MacOsClipboard::write_text(&big),
            Err(CoreError::InvalidInput(_))
        ));
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn macos_clipboard_change_count_is_readable() {
        let count = MacOsClipboard::change_count();
        assert!(count.is_some());
    }
}

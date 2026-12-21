//! Win32 clipboard adapter (`CF_UNICODETEXT` + `GetClipboardSequenceNumber`) with
//! a strict 64 KiB UTF-8 cap matching the macOS `NSPasteboard` adapter.

use remotex_core::{CoreError, CoreResult};

pub const MAX_CLIPBOARD_BYTES: usize = 64 * 1024;

pub struct WindowsClipboard;

impl WindowsClipboard {
    pub fn change_count() -> Option<i64> {
        #[cfg(target_os = "windows")]
        {
            use windows::Win32::System::DataExchange::GetClipboardSequenceNumber;
            let seq = unsafe { GetClipboardSequenceNumber() };
            Some(i64::from(seq))
        }
        #[cfg(not(target_os = "windows"))]
        {
            None
        }
    }

    pub fn read_text() -> CoreResult<Option<String>> {
        #[cfg(target_os = "windows")]
        {
            use windows::Win32::Foundation::HGLOBAL;
            use windows::Win32::System::DataExchange::{
                CloseClipboard, GetClipboardData, IsClipboardFormatAvailable, OpenClipboard,
            };
            use windows::Win32::System::Memory::{GlobalLock, GlobalSize, GlobalUnlock};
            use windows::Win32::System::Ole::CF_UNICODETEXT;

            unsafe {
                if IsClipboardFormatAvailable(u32::from(CF_UNICODETEXT.0)).is_err() {
                    return Ok(None);
                }
                OpenClipboard(None)
                    .map_err(|e| CoreError::Internal(format!("Win32 OpenClipboard failed: {e}")))?;

                let result = (|| -> CoreResult<Option<String>> {
                    let handle = GetClipboardData(u32::from(CF_UNICODETEXT.0)).map_err(|e| {
                        CoreError::Internal(format!("Win32 GetClipboardData failed: {e}"))
                    })?;
                    let hglobal = HGLOBAL(handle.0);
                    let byte_size = GlobalSize(hglobal);
                    if byte_size < 2 {
                        return Ok(None);
                    }
                    let ptr = GlobalLock(hglobal) as *const u16;
                    if ptr.is_null() {
                        return Ok(None);
                    }
                    let u16_len = byte_size / 2;
                    let slice = std::slice::from_raw_parts(ptr, u16_len);
                    let nul = slice.iter().position(|&c| c == 0).unwrap_or(slice.len());
                    let text = String::from_utf16_lossy(&slice[..nul]);
                    let _ = GlobalUnlock(hglobal);
                    if text.is_empty() || text.len() > MAX_CLIPBOARD_BYTES {
                        return Ok(None);
                    }
                    Ok(Some(text))
                })();

                let _ = CloseClipboard();
                result
            }
        }
        #[cfg(not(target_os = "windows"))]
        {
            Err(CoreError::CapabilityUnavailable(
                "Windows clipboard API is only available on Windows 10/11".to_string(),
            ))
        }
    }

    pub fn write_text(text: &str) -> CoreResult<i64> {
        if text.len() > MAX_CLIPBOARD_BYTES {
            return Err(CoreError::InvalidInput(format!(
                "Clipboard text exceeds {MAX_CLIPBOARD_BYTES} byte limit"
            )));
        }
        #[cfg(target_os = "windows")]
        {
            use windows::Win32::Foundation::HANDLE;
            use windows::Win32::System::DataExchange::{
                CloseClipboard, EmptyClipboard, GetClipboardSequenceNumber, OpenClipboard,
                SetClipboardData,
            };
            use windows::Win32::System::Memory::{
                GlobalAlloc, GlobalLock, GlobalUnlock, GMEM_MOVEABLE,
            };
            use windows::Win32::System::Ole::CF_UNICODETEXT;

            let wide: Vec<u16> = text.encode_utf16().chain(std::iter::once(0)).collect();
            let bytes_len = wide.len() * std::mem::size_of::<u16>();

            unsafe {
                let hmem = GlobalAlloc(GMEM_MOVEABLE, bytes_len)
                    .map_err(|e| CoreError::Internal(format!("Win32 GlobalAlloc failed: {e}")))?;
                let dst = GlobalLock(hmem) as *mut u16;
                if dst.is_null() {
                    return Err(CoreError::Internal("Win32 GlobalLock returned null".into()));
                }
                std::ptr::copy_nonoverlapping(wide.as_ptr(), dst, wide.len());
                let _ = GlobalUnlock(hmem);

                OpenClipboard(None)
                    .map_err(|e| CoreError::Internal(format!("Win32 OpenClipboard failed: {e}")))?;

                let result = (|| -> CoreResult<i64> {
                    EmptyClipboard().map_err(|e| {
                        CoreError::Internal(format!("Win32 EmptyClipboard failed: {e}"))
                    })?;
                    SetClipboardData(u32::from(CF_UNICODETEXT.0), Some(HANDLE(hmem.0))).map_err(
                        |e| CoreError::Internal(format!("Win32 SetClipboardData failed: {e}")),
                    )?;
                    Ok(i64::from(GetClipboardSequenceNumber()))
                })();

                let _ = CloseClipboard();
                result
            }
        }
        #[cfg(not(target_os = "windows"))]
        {
            Err(CoreError::CapabilityUnavailable(
                "Windows clipboard API is only available on Windows 10/11".to_string(),
            ))
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_oversized_clipboard_write() {
        let big = "a".repeat(MAX_CLIPBOARD_BYTES + 1);
        assert!(matches!(
            WindowsClipboard::write_text(&big),
            Err(CoreError::InvalidInput(_))
        ));
    }

    #[cfg(not(target_os = "windows"))]
    #[test]
    fn windows_clipboard_fails_honestly_off_windows() {
        assert!(WindowsClipboard::change_count().is_none());
        assert!(matches!(
            WindowsClipboard::read_text(),
            Err(CoreError::CapabilityUnavailable(_))
        ));
    }
}

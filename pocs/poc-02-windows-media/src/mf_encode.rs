//! Media Foundation hardware H.264 encoder discovery (`MFTEnumEx` with `MFT_ENUM_FLAG_HARDWARE`).

use serde::Serialize;

#[derive(Debug, Clone, Serialize)]
pub struct HardwareEncoderInfo {
    pub friendly_name: String,
    pub hardware: bool,
}

#[cfg(windows)]
pub mod native {
    use super::HardwareEncoderInfo;
    use anyhow::Result;
    use windows::core::PWSTR;
    use windows::Win32::Media::MediaFoundation::{
        IMFActivate, MFShutdown, MFStartup, MFTEnumEx, MFT_CATEGORY_VIDEO_ENCODER,
        MFT_ENUM_FLAG_ASYNCMFT, MFT_ENUM_FLAG_HARDWARE, MFT_ENUM_FLAG_SORTANDFILTER,
        MFT_FRIENDLY_NAME_Attribute, MFT_REGISTER_TYPE_INFO, MFVideoFormat_H264,
        MFVideoFormat_NV12, MF_VERSION,
    };
    use windows::Win32::System::Com::{CoInitializeEx, CoTaskMemFree, COINIT_MULTITHREADED};

    pub fn enumerate_h264_hardware_encoders() -> Result<Vec<HardwareEncoderInfo>> {
        unsafe {
            let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
            MFStartup(MF_VERSION, 0)?;
        }

        let input_type = MFT_REGISTER_TYPE_INFO {
            guidMajorType: windows::Win32::Media::MediaFoundation::MFMediaType_Video,
            guidSubtype: MFVideoFormat_NV12,
        };
        let output_type = MFT_REGISTER_TYPE_INFO {
            guidMajorType: windows::Win32::Media::MediaFoundation::MFMediaType_Video,
            guidSubtype: MFVideoFormat_H264,
        };

        let mut activates: *mut Option<IMFActivate> = std::ptr::null_mut();
        let mut count = 0u32;
        let flags = MFT_ENUM_FLAG_HARDWARE | MFT_ENUM_FLAG_ASYNCMFT | MFT_ENUM_FLAG_SORTANDFILTER;

        let res = unsafe {
            MFTEnumEx(
                MFT_CATEGORY_VIDEO_ENCODER,
                flags,
                Some(&input_type),
                Some(&output_type),
                &mut activates,
                &mut count,
            )
        };

        let mut out = Vec::new();
        if res.is_ok() && !activates.is_null() {
            let slice = unsafe { std::slice::from_raw_parts(activates, count as usize) };
            for act_opt in slice {
                if let Some(act) = act_opt {
                    let mut name_pwstr = PWSTR::null();
                    let mut name_len = 0u32;
                    if unsafe {
                        act.GetAllocatedString(
                            &MFT_FRIENDLY_NAME_Attribute,
                            &mut name_pwstr,
                            &mut name_len,
                        )
                    }
                    .is_ok()
                        && !name_pwstr.is_null()
                    {
                        let name = unsafe { name_pwstr.to_string().unwrap_or_default() };
                        unsafe { CoTaskMemFree(Some(name_pwstr.as_ptr() as *const _)) };
                        out.push(HardwareEncoderInfo {
                            friendly_name: name,
                            hardware: true,
                        });
                    }
                }
            }
            unsafe { CoTaskMemFree(Some(activates as *const _)) };
        }

        unsafe {
            let _ = MFShutdown();
        }
        Ok(out)
    }
}

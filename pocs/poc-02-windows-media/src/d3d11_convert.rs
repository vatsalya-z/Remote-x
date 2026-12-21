//! D3D11 Video Processor BGRA -> NV12 GPU colorspace conversion module.
//! Validates `ID3D11VideoDevice::CreateVideoProcessorEnumerator` and `VideoProcessorBlt`
//! without CPU readback.

#[cfg(windows)]
pub mod native {
    use anyhow::{Context, Result};
    use windows::core::Interface;
    use windows::Win32::Graphics::Direct3D11::{
        ID3D11Device, ID3D11DeviceContext, ID3D11Texture2D, ID3D11VideoContext,
        ID3D11VideoDevice, ID3D11VideoProcessor, ID3D11VideoProcessorEnumerator,
        D3D11_BIND_RENDER_TARGET, D3D11_BIND_SHADER_RESOURCE, D3D11_TEXTURE2D_DESC,
        D3D11_USAGE_DEFAULT, D3D11_VIDEO_FRAME_FORMAT_PROGRESSIVE,
        D3D11_VIDEO_PROCESSOR_CONTENT_DESC, D3D11_VIDEO_PROCESSOR_INPUT_VIEW_DESC,
        D3D11_VIDEO_PROCESSOR_OUTPUT_VIEW_DESC, D3D11_VIDEO_PROCESSOR_STREAM,
        D3D11_VIDEO_USAGE_OPTIMAL_SPEED, D3D11_VPIV_DIMENSION_TEXTURE2D,
        D3D11_VPOV_DIMENSION_TEXTURE2D,
    };
    use windows::Win32::Graphics::Dxgi::Common::{
        DXGI_FORMAT_B8G8R8A8_UNORM, DXGI_FORMAT_NV12, DXGI_RATIONAL, DXGI_SAMPLE_DESC,
    };

    pub struct D3d11BgraToNv12 {
        pub video_device: ID3D11VideoDevice,
        pub video_context: ID3D11VideoContext,
        pub enumerator: ID3D11VideoProcessorEnumerator,
        pub processor: ID3D11VideoProcessor,
        pub output_nv12: ID3D11Texture2D,
    }

    pub fn create_converter(
        device: &ID3D11Device,
        context: &ID3D11DeviceContext,
        width: u32,
        height: u32,
    ) -> Result<D3d11BgraToNv12> {
        let video_device: ID3D11VideoDevice = device.cast().context("ID3D11VideoDevice unavailable")?;
        let video_context: ID3D11VideoContext = context.cast().context("ID3D11VideoContext unavailable")?;

        let content_desc = D3D11_VIDEO_PROCESSOR_CONTENT_DESC {
            InputFrameFormat: D3D11_VIDEO_FRAME_FORMAT_PROGRESSIVE,
            InputFrameRate: DXGI_RATIONAL { Numerator: 60, Denominator: 1 },
            InputWidth: width,
            InputHeight: height,
            OutputFrameRate: DXGI_RATIONAL { Numerator: 60, Denominator: 1 },
            OutputWidth: width,
            OutputHeight: height,
            Usage: D3D11_VIDEO_USAGE_OPTIMAL_SPEED,
            ..Default::default()
        };

        let enumerator = unsafe { video_device.CreateVideoProcessorEnumerator(&content_desc)? };
        let processor = unsafe { video_device.CreateVideoProcessor(&enumerator, 0)? };

        let tex_desc = D3D11_TEXTURE2D_DESC {
            Width: width,
            Height: height,
            MipLevels: 1,
            ArraySize: 1,
            Format: DXGI_FORMAT_NV12,
            SampleDesc: DXGI_SAMPLE_DESC { Count: 1, Quality: 0 },
            Usage: D3D11_USAGE_DEFAULT,
            BindFlags: (D3D11_BIND_RENDER_TARGET.0 | D3D11_BIND_SHADER_RESOURCE.0) as u32,
            CPUAccessFlags: 0,
            MiscFlags: 0,
        };
        let mut out_tex = None;
        unsafe { device.CreateTexture2D(&tex_desc, None, Some(&mut out_tex))? };
        let output_nv12 = out_tex.context("CreateTexture2D NV12 returned null")?;
        let _ = DXGI_FORMAT_B8G8R8A8_UNORM;

        Ok(D3d11BgraToNv12 {
            video_device,
            video_context,
            enumerator,
            processor,
            output_nv12,
        })
    }

    pub fn convert_frame(conv: &D3d11BgraToNv12, input_bgra: &ID3D11Texture2D) -> Result<()> {
        let mut iv_desc = D3D11_VIDEO_PROCESSOR_INPUT_VIEW_DESC {
            FourCC: 0,
            ViewDimension: D3D11_VPIV_DIMENSION_TEXTURE2D,
            ..Default::default()
        };
        iv_desc.Anonymous.Texture2D.MipSlice = 0;

        let mut ov_desc = D3D11_VIDEO_PROCESSOR_OUTPUT_VIEW_DESC {
            ViewDimension: D3D11_VPOV_DIMENSION_TEXTURE2D,
            ..Default::default()
        };
        ov_desc.Anonymous.Texture2D.MipSlice = 0;

        let mut iv = None;
        let mut ov = None;
        unsafe {
            conv.video_device.CreateVideoProcessorInputView(
                input_bgra,
                &conv.enumerator,
                &iv_desc,
                Some(&mut iv),
            )?;
            conv.video_device.CreateVideoProcessorOutputView(
                &conv.output_nv12,
                &conv.enumerator,
                &ov_desc,
                Some(&mut ov),
            )?;
        }

        let stream = D3D11_VIDEO_PROCESSOR_STREAM {
            Enable: true.into(),
            pInputSurface: std::mem::ManuallyDrop::new(iv),
            ..Default::default()
        };
        unsafe {
            conv.video_context
                .VideoProcessorBlt(&conv.processor, ov.as_ref().unwrap(), 0, &[stream])?;
        }
        Ok(())
    }
}

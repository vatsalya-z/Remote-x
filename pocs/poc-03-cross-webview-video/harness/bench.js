/* global document, navigator, performance, setTimeout, VideoDecoder, EncodedVideoChunk */
const outputEl = document.getElementById('output');
const canvas = document.getElementById('renderCanvas');
const profileEl = document.getElementById('profile');

function percentile95(arr) {
  if (!arr.length) return 0;
  const s = [...arr].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(s.length * 0.95))];
}

function getProfileParams(value) {
  if (value === '720p30') return { width: 1280, height: 720, fps: 30 };
  if (value === '1080p30') return { width: 1920, height: 1080, fps: 30 };
  return { width: 1920, height: 1080, fps: 60 };
}

async function probeCapabilities() {
  const gl = canvas.getContext('webgl2', { alpha: false, desynchronized: true });
  const glRenderer = gl
    ? gl.getExtension('WEBGL_debug_renderer_info')
      ? gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL)
      : gl.getParameter(gl.RENDERER)
    : 'none';

  const hasWebCodecs =
    typeof VideoDecoder === 'function' && typeof EncodedVideoChunk === 'function';
  let h264HwSupported = false;
  let h264AnySupported = false;
  if (hasWebCodecs) {
    try {
      const hwRes = await VideoDecoder.isConfigSupported({
        codec: 'avc1.42E01F',
        hardwareAcceleration: 'prefer-hardware',
        optimizeForLatency: true,
      });
      h264HwSupported = Boolean(hwRes.supported);
      const anyRes = await VideoDecoder.isConfigSupported({
        codec: 'avc1.42E01F',
        optimizeForLatency: true,
      });
      h264AnySupported = Boolean(anyRes.supported);
    } catch {
      h264HwSupported = false;
    }
  }

  const probe = {
    userAgent: navigator.userAgent,
    webgl2Available: Boolean(gl),
    webglRenderer: glRenderer,
    webCodecsAvailable: hasWebCodecs,
    h264PreferHardwareSupported: h264HwSupported,
    h264FallbackSupported: h264AnySupported,
    memoryMB: performance.memory
      ? Number((performance.memory.usedJSHeapSize / (1024 * 1024)).toFixed(2))
      : null,
  };
  outputEl.textContent = JSON.stringify(probe, null, 2);
  return probe;
}

function initNv12Renderer(gl, width, height) {
  const vsSrc = `#version 300 es
    in vec2 aPos;
    out vec2 vUv;
    void main() {
      vUv = vec2((aPos.x + 1.0) * 0.5, 1.0 - (aPos.y + 1.0) * 0.5);
      gl_Position = vec4(aPos, 0.0, 1.0);
    }`;
  const fsSrc = `#version 300 es
    precision mediump float;
    in vec2 vUv;
    uniform sampler2D uYTex;
    uniform sampler2D uUvTex;
    out vec4 fragColor;
    void main() {
      float y = texture(uYTex, vUv).r;
      vec2 uv = texture(uUvTex, vUv).rg - vec2(0.5, 0.5);
      float yAdj = 1.1643 * max(y - 0.0625, 0.0);
      float r = clamp(yAdj + 1.7927 * uv.y, 0.0, 1.0);
      float g = clamp(yAdj - 0.2132 * uv.x - 0.5329 * uv.y, 0.0, 1.0);
      float b = clamp(yAdj + 2.1124 * uv.x, 0.0, 1.0);
      fragColor = vec4(r, g, b, 1.0);
    }`;

  const compile = (type, src) => {
    const sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    return sh;
  };
  const prog = gl.createProgram();
  gl.attachShader(prog, compile(gl.VERTEX_SHADER, vsSrc));
  gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, fsSrc));
  gl.linkProgram(prog);
  gl.useProgram(prog);

  const quad = new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]);
  const vbo = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
  gl.bufferData(gl.ARRAY_BUFFER, quad, gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(prog, 'aPos');
  gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

  const yTex = gl.createTexture();
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, yTex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, width, height, 0, gl.RED, gl.UNSIGNED_BYTE, null);

  const uvTex = gl.createTexture();
  gl.activeTexture(gl.TEXTURE1);
  gl.bindTexture(gl.TEXTURE_2D, uvTex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG8, width / 2, height / 2, 0, gl.RG, gl.UNSIGNED_BYTE, null);

  gl.uniform1i(gl.getUniformLocation(prog, 'uYTex'), 0);
  gl.uniform1i(gl.getUniformLocation(prog, 'uUvTex'), 1);

  return (yPlane, uvPlane) => {
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, yTex);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, width, height, gl.RED, gl.UNSIGNED_BYTE, yPlane);

    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, uvTex);
    gl.texSubImage2D(
      gl.TEXTURE_2D,
      0,
      0,
      0,
      width / 2,
      height / 2,
      gl.RG,
      gl.UNSIGNED_BYTE,
      uvPlane,
    );

    gl.viewport(0, 0, width, height);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  };
}

async function runNv12WebGlBenchmark() {
  const { width, height, fps } = getProfileParams(profileEl.value);
  canvas.width = width;
  canvas.height = height;
  const gl = canvas.getContext('webgl2', { alpha: false, desynchronized: true });
  if (!gl) {
    outputEl.textContent = JSON.stringify({ error: 'WebGL2 unavailable in this WebView' }, null, 2);
    return;
  }

  const drawNv12 = initNv12Renderer(gl, width, height);
  const yPlane = new Uint8Array(width * height);
  const uvPlane = new Uint8Array((width * height) / 2);
  yPlane.fill(110);
  uvPlane.fill(128);

  const totalFrames = 180;
  const uploadRenderMs = [];
  const startWall = performance.now();
  const intervalMs = 1000 / fps;

  for (let i = 0; i < totalFrames; i += 1) {
    yPlane[i % yPlane.length] = (16 + (i % 200)) & 0xff;
    const t0 = performance.now();
    drawNv12(yPlane, uvPlane);
    gl.finish();
    uploadRenderMs.push(performance.now() - t0);
    await new Promise((r) => setTimeout(r, Math.max(1, intervalMs - (performance.now() - t0))));
  }

  const totalSec = (performance.now() - startWall) / 1000;
  const avgMs = uploadRenderMs.reduce((a, b) => a + b, 0) / uploadRenderMs.length;
  outputEl.textContent = JSON.stringify(
    {
      profile: profileEl.value,
      framesRendered: totalFrames,
      achievedFps: Number((totalFrames / totalSec).toFixed(2)),
      avgUploadAndShaderMs: Number(avgMs.toFixed(3)),
      p95UploadAndShaderMs: Number(percentile95(uploadRenderMs).toFixed(3)),
      maxUploadAndShaderMs: Number(Math.max(...uploadRenderMs).toFixed(3)),
    },
    null,
    2,
  );
}

document.getElementById('runProbe').addEventListener('click', probeCapabilities);
document.getElementById('runOptionB').addEventListener('click', runNv12WebGlBenchmark);

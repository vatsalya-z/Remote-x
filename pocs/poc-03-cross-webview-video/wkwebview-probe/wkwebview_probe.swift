import AppKit
import Foundation
import WebKit

final class ProbeDelegate: NSObject, WKNavigationDelegate {
    let webView: WKWebView
    let done: (String) -> Void

    init(webView: WKWebView, done: @escaping (String) -> Void) {
        self.webView = webView
        self.done = done
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        let js = """
        return await (async () => {
          const canvas = document.createElement('canvas');
          canvas.width = 1920;
          canvas.height = 1080;
          const gl = canvas.getContext('webgl2', { alpha: false, desynchronized: true });
          const hasWebCodecs = typeof VideoDecoder === 'function' && typeof EncodedVideoChunk === 'function';
          let h264Hw = false;
          let h264Any = false;
          if (hasWebCodecs) {
            try {
              const r1 = await VideoDecoder.isConfigSupported({ codec: 'avc1.42E01F', hardwareAcceleration: 'prefer-hardware', optimizeForLatency: true });
              h264Hw = Boolean(r1.supported);
              const r2 = await VideoDecoder.isConfigSupported({ codec: 'avc1.42E01F', optimizeForLatency: true });
              h264Any = Boolean(r2.supported);
            } catch (_) {}
          }
          let glRenderer = 'none';
          const profiles = [];
          if (gl) {
            const dbg = gl.getExtension('WEBGL_debug_renderer_info');
            glRenderer = dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : String(gl.getParameter(gl.RENDERER));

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
                fragColor = vec4(
                  clamp(yAdj + 1.7927 * uv.y, 0.0, 1.0),
                  clamp(yAdj - 0.2132 * uv.x - 0.5329 * uv.y, 0.0, 1.0),
                  clamp(yAdj + 2.1124 * uv.x, 0.0, 1.0),
                  1.0
                );
              }`;
            const comp = (t, s) => { const sh = gl.createShader(t); gl.shaderSource(sh, s); gl.compileShader(sh); return sh; };
            const prog = gl.createProgram();
            gl.attachShader(prog, comp(gl.VERTEX_SHADER, vsSrc));
            gl.attachShader(prog, comp(gl.FRAGMENT_SHADER, fsSrc));
            gl.linkProgram(prog);
            gl.useProgram(prog);
            const vbo = gl.createBuffer();
            gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
            gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1, 1,-1, -1,1, 1,1]), gl.STATIC_DRAW);
            const loc = gl.getAttribLocation(prog, 'aPos');
            gl.enableVertexAttribArray(loc);
            gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

            for (const p of [{name:'720p30',w:1280,h:720},{name:'1080p60',w:1920,h:1080}]) {
              canvas.width = p.w; canvas.height = p.h;
              const yTex = gl.createTexture();
              gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, yTex);
              gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
              gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
              gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
              gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, p.w, p.h, 0, gl.RED, gl.UNSIGNED_BYTE, null);

              const uvTex = gl.createTexture();
              gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, uvTex);
              gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
              gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
              gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
              gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG8, p.w/2, p.h/2, 0, gl.RG, gl.UNSIGNED_BYTE, null);

              gl.uniform1i(gl.getUniformLocation(prog, 'uYTex'), 0);
              gl.uniform1i(gl.getUniformLocation(prog, 'uUvTex'), 1);

              const yBuf = new Uint8Array(p.w * p.h).fill(110);
              const uvBuf = new Uint8Array((p.w * p.h) / 2).fill(128);
              const times = [];
              for (let i = 0; i < 60; i++) {
                yBuf[i * 17 % yBuf.length] = (16 + i) & 0xff;
                const t0 = performance.now();
                gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, yTex);
                gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, p.w, p.h, gl.RED, gl.UNSIGNED_BYTE, yBuf);
                gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, uvTex);
                gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, p.w/2, p.h/2, gl.RG, gl.UNSIGNED_BYTE, uvBuf);
                gl.viewport(0, 0, p.w, p.h);
                gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
                gl.finish();
                times.push(performance.now() - t0);
              }
              times.sort((a,b) => a - b);
              const avg = times.reduce((a,b)=>a+b,0) / times.length;
              const p95 = times[Math.min(times.length-1, Math.floor(times.length*0.95))];
              profiles.push({ profile: p.name, frames: 60, avgUploadRenderMs: Number(avg.toFixed(3)), p95UploadRenderMs: Number(p95.toFixed(3)) });
            }
          }
          return JSON.stringify({ userAgent: navigator.userAgent, webgl2Available: Boolean(gl), glRenderer, webCodecsAvailable: hasWebCodecs, h264HwSupported: h264Hw, h264AnySupported: h264Any, profiles }, null, 2);
        })();
        """
        webView.callAsyncJavaScript(js, arguments: [:], in: nil, in: .page) { result in
            switch result {
            case .success(let val):
                self.done(String(describing: val))
            case .failure(let err):
                self.done("JS_ERROR: \(err)")
            }
        }
    }
}

let app = NSApplication.shared
app.setActivationPolicy(.prohibited)
let config = WKWebViewConfiguration()
let webView = WKWebView(frame: NSRect(x: 0, y: 0, width: 800, height: 600), configuration: config)
let del = ProbeDelegate(webView: webView) { json in
    print(json)
    exit(0)
}
webView.navigationDelegate = del
webView.loadHTMLString("<!doctype html><html><body>probe</body></html>", baseURL: URL(string: "https://localhost/"))
DispatchQueue.main.asyncAfter(deadline: .now() + 15) {
    fputs("TIMED_OUT\n", stderr)
    exit(2)
}
app.run()

import React, { useEffect, useImperativeHandle, useRef, useState } from 'react';

export type VideoRendererTier = 'webcodecs' | 'webgl2-nv12' | 'unavailable';

export interface VideoPipelineTelemetry {
  captureMs?: number;
  encodeMs?: number;
  decodeMs?: number;
  renderMs?: number;
  fps?: number;
}

export interface RemoteVideoCanvasHandle {
  submitAnnexBH264Chunk: (
    data: Uint8Array,
    timestampUs: number,
    isKeyframe: boolean,
    avccDescription?: Uint8Array,
  ) => void;
  submitNv12Frame: (width: number, height: number, nv12Data: Uint8Array) => void;
  submitBinaryPacket: (packet: Uint8Array) => void;
}

export interface RemoteVideoCanvasProps {
  className?: string;
  telemetry?: VideoPipelineTelemetry;
  showTelemetryHud?: boolean;
  inputEnabled?: boolean;
  displayId?: number;
  onRendererSelected?: (tier: VideoRendererTier) => void;
  onInputEvent?: (event: Record<string, unknown>, reliable: boolean) => void;
  onDecoderFallback?: (reason: string) => void;
  onRequestKeyframe?: () => void;
}

const NV12_VERT_SRC = `
attribute vec2 a_pos;
varying vec2 v_uv;
void main() {
  v_uv = vec2((a_pos.x + 1.0) * 0.5, 1.0 - (a_pos.y + 1.0) * 0.5);
  gl_Position = vec4(a_pos, 0.0, 1.0);
}`;

const NV12_FRAG_SRC = `
precision mediump float;
varying vec2 v_uv;
uniform sampler2D u_y;
uniform sampler2D u_uv;
void main() {
  float y = (texture2D(u_y, v_uv).r - 0.062745) * 1.164383;
  vec2 uv = texture2D(u_uv, v_uv).rg - vec2(0.5, 0.5);
  // BT.709 limited-range NV12 -> RGB
  float r = y + 1.792741 * uv.g;
  float g = y - 0.213248 * uv.r - 0.532909 * uv.g;
  float b = y + 2.112402 * uv.r;
  gl_FragColor = vec4(clamp(vec3(r, g, b), 0.0, 1.0), 1.0);
}`;

const NV12_FRAG_SRC_GL1 = `
precision mediump float;
varying vec2 v_uv;
uniform sampler2D u_y;
uniform sampler2D u_uv;
void main() {
  float y = (texture2D(u_y, v_uv).r - 0.062745) * 1.164383;
  vec2 uv = texture2D(u_uv, v_uv).ra - vec2(0.5, 0.5);
  // BT.709 limited-range NV12 -> RGB (WebGL1 LUMINANCE + LUMINANCE_ALPHA)
  float r = y + 1.792741 * uv.g;
  float g = y - 0.213248 * uv.r - 0.532909 * uv.g;
  float b = y + 2.112402 * uv.r;
  gl_FragColor = vec4(clamp(vec3(r, g, b), 0.0, 1.0), 1.0);
}`;

function avccBytesEqual(a: Uint8Array | null, b: Uint8Array): boolean {
  if (!a || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

/**
 * Derives the exact RFC 6381 `avc1.PPCCLL` codec string from an
 * `AVCDecoderConfigurationRecord` so high-resolution Retina streams
 * (e.g. Level 5.0 / High profile) never fail WebCodecs `configure()`.
 */
export function avccCodecString(description: Uint8Array): string {
  if (description.length < 4) return 'avc1.4d002a';
  const hex = (v: number) => v.toString(16).padStart(2, '0');
  return `avc1.${hex(description[1] ?? 0x4d)}${hex(description[2] ?? 0x00)}${hex(
    description[3] ?? 0x2a,
  )}`;
}

export function detectVideoRendererTier(): VideoRendererTier {
  if (typeof window === 'undefined') return 'unavailable';
  if ('VideoDecoder' in window && typeof window.VideoDecoder === 'function') {
    return 'webcodecs';
  }
  try {
    const probe = document.createElement('canvas');
    if (probe.getContext('webgl2') || probe.getContext('webgl')) {
      return 'webgl2-nv12';
    }
  } catch {
    // Non-GPU / jsdom test environments fall through honestly.
  }
  return 'unavailable';
}

function mouseButtonName(button: number): string {
  switch (button) {
    case 1:
      return 'middle';
    case 2:
      return 'right';
    case 3:
      return 'back';
    case 4:
      return 'forward';
    default:
      return 'left';
  }
}

/**
 * Maps a viewport pointer position to normalized `[0, 1]` coordinates inside the
 * rendered video rectangle under `object-fit: contain`.
 *
 * When `clampOutside` is `false` (used for initial mouse-down clicks), clicks on
 * black letterbox/pillarbox bars return `null` so icons near edges are never mis-clicked.
 */
export function mapPointerToVideoRect(
  clientX: number,
  clientY: number,
  rect: { left: number; top: number; width: number; height: number },
  videoWidth: number,
  videoHeight: number,
  clampOutside = false,
): [number, number] | null {
  if (rect.width <= 0 || rect.height <= 0) return null;

  let drawLeft = rect.left;
  let drawTop = rect.top;
  let drawWidth = rect.width;
  let drawHeight = rect.height;

  if (videoWidth > 0 && videoHeight > 0) {
    const videoAspect = videoWidth / videoHeight;
    const containerAspect = rect.width / rect.height;
    if (videoAspect > containerAspect) {
      drawWidth = rect.width;
      drawHeight = rect.width / videoAspect;
      drawTop = rect.top + (rect.height - drawHeight) / 2;
    } else {
      drawHeight = rect.height;
      drawWidth = rect.height * videoAspect;
      drawLeft = rect.left + (rect.width - drawWidth) / 2;
    }
  }

  const rawX = (clientX - drawLeft) / drawWidth;
  const rawY = (clientY - drawTop) / drawHeight;
  if (!clampOutside && (rawX < 0 || rawX > 1 || rawY < 0 || rawY > 1)) {
    return null;
  }
  return [Math.min(1, Math.max(0, rawX)), Math.min(1, Math.max(0, rawY))];
}

/**
 * ADR-005 tiered cross-WebView remote video renderer with normalized input capture:
 * - Tier 1 (Primary): WebCodecs `VideoDecoder` (AVCC + `AVCDecoderConfigurationRecord`) -> `<canvas>`
 * - Tier 2 (Fallback): Rust VideoToolbox HW decode -> WebGL2 `R8`/`RG8` BT.709 NV12 shader
 */
export const RemoteVideoCanvas = React.forwardRef<RemoteVideoCanvasHandle, RemoteVideoCanvasProps>(
  function RemoteVideoCanvas(
    {
      className,
      telemetry,
      showTelemetryHud = true,
      inputEnabled = false,
      displayId = 0,
      onRendererSelected,
      onInputEvent,
      onDecoderFallback,
      onRequestKeyframe,
    },
    ref,
  ) {
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const decoderRef = useRef<VideoDecoder | null>(null);
    const lastAvccDescRef = useRef<Uint8Array | null>(null);
    const lastWebCodecsErrAtRef = useRef<number>(0);
    const webCodecsErrCountRef = useRef<number>(0);
    const webCodecsDecodedOnceRef = useRef<boolean>(false);
    const consecutiveWebCodecsErrsRef = useRef<number>(0);
    const lastQueueResetAtRef = useRef<number>(0);
    const lastInitKeyframeReqAtRef = useRef<number>(0);
    const pendingFrameRef = useRef<VideoFrame | null>(null);
    const renderRafRef = useRef<number | null>(null);
    const glStateRef = useRef<{
      gl: WebGL2RenderingContext | WebGLRenderingContext;
      isWebGl2: boolean;
      program: WebGLProgram;
      yTex: WebGLTexture;
      uvTex: WebGLTexture;
      uYLoc: WebGLUniformLocation | null;
      uUvLoc: WebGLUniformLocation | null;
      texW: number;
      texH: number;
    } | null>(null);
    const [tier, setTier] = useState<VideoRendererTier>(() => detectVideoRendererTier());
    const lastRenderMsRef = useRef<number>(0);
    const lastHudUpdateRef = useRef<number>(0);
    const hudRenderSpanRef = useRef<HTMLSpanElement | null>(null);
    const pendingMoveRef = useRef<[number, number] | null>(null);
    const moveRafRef = useRef<number | null>(null);
    const pendingScrollRef = useRef<[number, number]>([0, 0]);
    const scrollRafRef = useRef<number | null>(null);
    const heldKeysRef = useRef<Set<string>>(new Set());

    const recordRenderMs = (ms: number) => {
      lastRenderMsRef.current = ms;
      const now = performance.now();
      if (hudRenderSpanRef.current && now - lastHudUpdateRef.current >= 250) {
        lastHudUpdateRef.current = now;
        hudRenderSpanRef.current.textContent = ms.toFixed(1);
      }
    };
    const heldButtonsRef = useRef<Set<number>>(new Set());
    const lastPointerRef = useRef<[number, number]>([0.5, 0.5]);
    const onInputEventRef = useRef(onInputEvent);
    const displayIdRef = useRef(displayId);
    onInputEventRef.current = onInputEvent;
    displayIdRef.current = displayId;

    const releaseHeldInputs = () => {
      const emit = onInputEventRef.current;
      if (!emit) {
        heldKeysRef.current.clear();
        heldButtonsRef.current.clear();
        return;
      }
      const [nx, ny] = lastPointerRef.current;
      const targetDisplayId = displayIdRef.current;
      for (const btn of heldButtonsRef.current) {
        emit(
          {
            kind: 'pointer',
            display_id: targetDisplayId,
            nx,
            ny,
            button: mouseButtonName(btn),
            pressed: false,
          },
          true,
        );
      }
      heldButtonsRef.current.clear();

      for (const code of heldKeysRef.current) {
        emit(
          {
            kind: 'keyboard',
            code,
            pressed: false,
            ctrl: false,
            alt: false,
            shift: false,
            meta: false,
          },
          true,
        );
      }
      heldKeysRef.current.clear();
    };

    useEffect(() => {
      if (!inputEnabled) {
        releaseHeldInputs();
      }
    }, [inputEnabled]);

    useEffect(() => {
      const handleWindowBlur = () => releaseHeldInputs();
      window.addEventListener('blur', handleWindowBlur);
      return () => {
        window.removeEventListener('blur', handleWindowBlur);
        if (moveRafRef.current !== null) {
          cancelAnimationFrame(moveRafRef.current);
          moveRafRef.current = null;
        }
        pendingMoveRef.current = null;
        if (scrollRafRef.current !== null) {
          cancelAnimationFrame(scrollRafRef.current);
          scrollRafRef.current = null;
        }
        pendingScrollRef.current = [0, 0];
        releaseHeldInputs();
      };
    }, []);

    const initWebGl2 = (canvas: HTMLCanvasElement) => {
      if (glStateRef.current) return true;
      const gl2 = canvas.getContext('webgl2');
      const isWebGl2 = Boolean(gl2);
      const gl = gl2 ?? canvas.getContext('webgl');
      if (!gl) return false;
      const vs = gl.createShader(gl.VERTEX_SHADER);
      const fs = gl.createShader(gl.FRAGMENT_SHADER);
      const program = gl.createProgram();
      if (!vs || !fs || !program) return false;
      gl.shaderSource(vs, NV12_VERT_SRC);
      gl.compileShader(vs);
      gl.shaderSource(fs, isWebGl2 ? NV12_FRAG_SRC : NV12_FRAG_SRC_GL1);
      gl.compileShader(fs);
      gl.attachShader(program, vs);
      gl.attachShader(program, fs);
      gl.linkProgram(program);
      const buf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(
        gl.ARRAY_BUFFER,
        new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]),
        gl.STATIC_DRAW,
      );
      const posLoc = gl.getAttribLocation(program, 'a_pos');
      gl.enableVertexAttribArray(posLoc);
      gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 0, 0);
      const yTex = gl.createTexture();
      const uvTex = gl.createTexture();
      if (!yTex || !uvTex) return false;
      for (const tex of [yTex, uvTex]) {
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      }
      gl.useProgram(program);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      const uYLoc = gl.getUniformLocation(program, 'u_y');
      const uUvLoc = gl.getUniformLocation(program, 'u_uv');
      gl.uniform1i(uYLoc, 0);
      gl.uniform1i(uUvLoc, 1);
      glStateRef.current = { gl, isWebGl2, program, yTex, uvTex, uYLoc, uUvLoc, texW: 0, texH: 0 };
      return true;
    };

    useEffect(() => {
      const selected = detectVideoRendererTier();
      setTier(selected);
      onRendererSelected?.(selected);

      const canvas = canvasRef.current;
      if (canvas && selected === 'webgl2-nv12') {
        initWebGl2(canvas);
      }

      return () => {
        if (renderRafRef.current !== null) {
          cancelAnimationFrame(renderRafRef.current);
          renderRafRef.current = null;
        }
        if (pendingFrameRef.current) {
          pendingFrameRef.current.close();
          pendingFrameRef.current = null;
        }
        if (decoderRef.current) {
          try {
            decoderRef.current.close();
          } catch {
            // Ignore close errors on unmount.
          }
          decoderRef.current = null;
        }
        glStateRef.current = null;
      };
    }, [onRendererSelected]);

    const closeDecoderOnly = () => {
      if (renderRafRef.current !== null) {
        cancelAnimationFrame(renderRafRef.current);
        renderRafRef.current = null;
      }
      if (pendingFrameRef.current) {
        pendingFrameRef.current.close();
        pendingFrameRef.current = null;
      }
      if (decoderRef.current) {
        try {
          decoderRef.current.close();
        } catch {
          // Ignore close errors while resetting decoder.
        }
        decoderRef.current = null;
      }
      lastAvccDescRef.current = null;
    };

    const triggerFallback = (reason: string) => {
      closeDecoderOnly();
      // Clear stale WebGL2 state so the freshly mounted <canvas key={tier}> re-initializes cleanly.
      glStateRef.current = null;
      setTier('webgl2-nv12');
      onDecoderFallback?.(reason);
    };

    const handleTransientOrFallback = (reason: string) => {
      const now = performance.now();
      consecutiveWebCodecsErrsRef.current += 1;
      // Keep transient glitches in WebCodecs, but after 5 consecutive failures with zero
      // decoded frames allow fallback to WebGL2 NV12 instead of freezing permanently.
      if (webCodecsDecodedOnceRef.current && consecutiveWebCodecsErrsRef.current < 5) {
        closeDecoderOnly();
        if (onRequestKeyframe && now - lastWebCodecsErrAtRef.current > 250) {
          lastWebCodecsErrAtRef.current = now;
          onRequestKeyframe();
        }
        return;
      }
      if (consecutiveWebCodecsErrsRef.current >= 5) {
        webCodecsDecodedOnceRef.current = false;
        consecutiveWebCodecsErrsRef.current = 0;
        triggerFallback(reason);
        return;
      }
      if (now - lastWebCodecsErrAtRef.current > 5000) {
        webCodecsErrCountRef.current = 0;
      }
      if (
        onRequestKeyframe &&
        (now - lastWebCodecsErrAtRef.current > 1500 || webCodecsErrCountRef.current < 2)
      ) {
        lastWebCodecsErrAtRef.current = now;
        webCodecsErrCountRef.current += 1;
        closeDecoderOnly();
        onRequestKeyframe();
        return;
      }
      triggerFallback(reason);
    };

    const decodeAvccChunk = (
      data: Uint8Array,
      timestampUs: number,
      isKeyframe: boolean,
      avccDescription?: Uint8Array,
    ) => {
      if (typeof VideoDecoder === 'undefined') return;
      const canvas = canvasRef.current;
      if (!canvas) return;

      const hasValidDesc = Boolean(avccDescription && avccDescription.length >= 7);
      const needsReconfigure =
        Boolean(decoderRef.current) &&
        isKeyframe &&
        hasValidDesc &&
        !avccBytesEqual(lastAvccDescRef.current, avccDescription!);

      if (!decoderRef.current) {
        if (!isKeyframe || !hasValidDesc || !avccDescription) {
          const now = performance.now();
          if (onRequestKeyframe && now - lastInitKeyframeReqAtRef.current > 800) {
            lastInitKeyframeReqAtRef.current = now;
            onRequestKeyframe();
          }
          return;
        }
        try {
          const dec = new VideoDecoder({
            output(frame) {
              webCodecsDecodedOnceRef.current = true;
              consecutiveWebCodecsErrsRef.current = 0;
              if (pendingFrameRef.current) {
                pendingFrameRef.current.close();
              }
              pendingFrameRef.current = frame;
              if (renderRafRef.current === null) {
                renderRafRef.current = requestAnimationFrame(() => {
                  renderRafRef.current = null;
                  const f = pendingFrameRef.current;
                  pendingFrameRef.current = null;
                  if (!f) return;
                  const t0 = performance.now();
                  const activeCanvas = canvasRef.current;
                  if (activeCanvas) {
                    if (
                      activeCanvas.width !== f.displayWidth ||
                      activeCanvas.height !== f.displayHeight
                    ) {
                      activeCanvas.width = f.displayWidth;
                      activeCanvas.height = f.displayHeight;
                    }
                    const ctx = activeCanvas.getContext('2d', {
                      alpha: false,
                      desynchronized: true,
                    });
                    if (ctx) {
                      ctx.imageSmoothingEnabled = true;
                      ctx.imageSmoothingQuality = 'high';
                      ctx.drawImage(f, 0, 0, activeCanvas.width, activeCanvas.height);
                    }
                  }
                  f.close();
                  recordRenderMs(performance.now() - t0);
                });
              }
            },
            error(err) {
              handleTransientOrFallback(err.message || 'WebCodecs decode error');
            },
          });
          dec.configure({
            codec: avccCodecString(avccDescription),
            optimizeForLatency: true,
            description: avccDescription,
          });
          decoderRef.current = dec;
          lastAvccDescRef.current = avccDescription.slice();
        } catch (err) {
          triggerFallback(err instanceof Error ? err.message : 'WebCodecs configure failed');
          return;
        }
      } else if (needsReconfigure && avccDescription) {
        try {
          decoderRef.current.configure({
            codec: avccCodecString(avccDescription),
            optimizeForLatency: true,
            description: avccDescription,
          });
          lastAvccDescRef.current = avccDescription.slice();
        } catch (err) {
          triggerFallback(err instanceof Error ? err.message : 'WebCodecs reconfigure failed');
          return;
        }
      }

      if (decoderRef.current.decodeQueueSize >= 4 && !isKeyframe) {
        closeDecoderOnly();
        const now = performance.now();
        if (onRequestKeyframe && now - lastQueueResetAtRef.current > 1000) {
          lastQueueResetAtRef.current = now;
          onRequestKeyframe();
        }
        return;
      }

      try {
        const chunk = new EncodedVideoChunk({
          type: isKeyframe ? 'key' : 'delta',
          timestamp: timestampUs,
          data,
        });
        decoderRef.current.decode(chunk);
      } catch (err) {
        handleTransientOrFallback(err instanceof Error ? err.message : 'WebCodecs decode threw');
      }
    };

    const renderNv12 = (width: number, height: number, nv12Data: Uint8Array) => {
      const canvas = canvasRef.current;
      if (!canvas || width <= 0 || height <= 0) return;
      if (!glStateRef.current && !initWebGl2(canvas)) return;
      const state = glStateRef.current;
      if (!state) return;
      const t0 = performance.now();
      const { gl, program, yTex, uvTex } = state;
      const resized = state.texW !== width || state.texH !== height;
      if (resized) {
        canvas.width = width;
        canvas.height = height;
        gl.viewport(0, 0, width, height);
      }
      const yLen = width * height;
      const yView = nv12Data.subarray(0, yLen);
      const uvView = nv12Data.subarray(yLen, yLen + yLen / 2);

      gl.useProgram(program);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, yTex);
      if (state.isWebGl2) {
        const gl2 = gl as WebGL2RenderingContext;
        if (resized) {
          gl2.texImage2D(
            gl2.TEXTURE_2D,
            0,
            gl2.R8,
            width,
            height,
            0,
            gl2.RED,
            gl2.UNSIGNED_BYTE,
            yView,
          );
        } else {
          gl2.texSubImage2D(
            gl2.TEXTURE_2D,
            0,
            0,
            0,
            width,
            height,
            gl2.RED,
            gl2.UNSIGNED_BYTE,
            yView,
          );
        }

        gl2.activeTexture(gl2.TEXTURE1);
        gl2.bindTexture(gl2.TEXTURE_2D, uvTex);
        if (resized) {
          gl2.texImage2D(
            gl2.TEXTURE_2D,
            0,
            gl2.RG8,
            width / 2,
            height / 2,
            0,
            gl2.RG,
            gl2.UNSIGNED_BYTE,
            uvView,
          );
          state.texW = width;
          state.texH = height;
        } else {
          gl2.texSubImage2D(
            gl2.TEXTURE_2D,
            0,
            0,
            0,
            width / 2,
            height / 2,
            gl2.RG,
            gl2.UNSIGNED_BYTE,
            uvView,
          );
        }
      } else {
        if (resized) {
          gl.texImage2D(
            gl.TEXTURE_2D,
            0,
            gl.LUMINANCE,
            width,
            height,
            0,
            gl.LUMINANCE,
            gl.UNSIGNED_BYTE,
            yView,
          );
        } else {
          gl.texSubImage2D(
            gl.TEXTURE_2D,
            0,
            0,
            0,
            width,
            height,
            gl.LUMINANCE,
            gl.UNSIGNED_BYTE,
            yView,
          );
        }

        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D, uvTex);
        if (resized) {
          gl.texImage2D(
            gl.TEXTURE_2D,
            0,
            gl.LUMINANCE_ALPHA,
            width / 2,
            height / 2,
            0,
            gl.LUMINANCE_ALPHA,
            gl.UNSIGNED_BYTE,
            uvView,
          );
          state.texW = width;
          state.texH = height;
        } else {
          gl.texSubImage2D(
            gl.TEXTURE_2D,
            0,
            0,
            0,
            width / 2,
            height / 2,
            gl.LUMINANCE_ALPHA,
            gl.UNSIGNED_BYTE,
            uvView,
          );
        }
      }
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      recordRenderMs(performance.now() - t0);
    };

    useImperativeHandle(ref, () => ({
      submitAnnexBH264Chunk: decodeAvccChunk,
      submitNv12Frame: renderNv12,
      submitBinaryPacket(packet: Uint8Array) {
        if (packet.length < 10) return;
        // Magic "RXV1"
        if (packet[0] !== 0x52 || packet[1] !== 0x58 || packet[2] !== 0x56 || packet[3] !== 0x31) {
          return;
        }
        const kind = packet[4];
        const view = new DataView(packet.buffer, packet.byteOffset, packet.byteLength);
        if (kind === 1 && packet.length >= 20) {
          const isKey = packet[5] === 1;
          const tsUs = Number(view.getBigUint64(10, false));
          const extraLen = view.getUint16(18, false);
          const extraStart = 20;
          const vclStart = extraStart + extraLen;
          if (vclStart > packet.length) return;
          const extradata = extraLen > 0 ? packet.subarray(extraStart, vclStart) : undefined;
          const vcl = packet.subarray(vclStart);
          decodeAvccChunk(vcl, tsUs, isKey, extradata);
        } else if (kind === 2 && packet.length >= 14) {
          const width = view.getUint16(6, false);
          const height = view.getUint16(8, false);
          const nv12 = packet.subarray(14);
          renderNv12(width, height, nv12);
        }
      },
    }));

    const normalizeCoords = (
      e: React.MouseEvent<HTMLCanvasElement>,
      clampOutside: boolean,
    ): [number, number] | null => {
      const canvas = canvasRef.current;
      if (!canvas) return null;
      const rect = canvas.getBoundingClientRect();
      return mapPointerToVideoRect(
        e.clientX,
        e.clientY,
        rect,
        canvas.width,
        canvas.height,
        clampOutside,
      );
    };

    const flushPendingMove = () => {
      if (moveRafRef.current !== null) {
        cancelAnimationFrame(moveRafRef.current);
        moveRafRef.current = null;
      }
      const pending = pendingMoveRef.current;
      pendingMoveRef.current = null;
      const emit = onInputEventRef.current;
      if (!pending || !emit) return;
      emit(
        {
          kind: 'pointer',
          display_id: displayIdRef.current,
          nx: pending[0],
          ny: pending[1],
          button: null,
          pressed: null,
        },
        false,
      );
    };

    const handlePointer = (e: React.MouseEvent<HTMLCanvasElement>, pressed: boolean | null) => {
      if (!inputEnabled || !onInputEvent) return;
      const clampOutside =
        pressed === false || (pressed === null && heldButtonsRef.current.size > 0);
      const coords = normalizeCoords(e, clampOutside);
      if (!coords) return;
      const [nx, ny] = coords;
      lastPointerRef.current = [nx, ny];

      if (pressed === null) {
        // Coalesce high-frequency trackpad/mouse moves to 1 per display frame (~60Hz)
        // to cut IPC/WebRTC congestion while keeping cursor motion silky smooth.
        pendingMoveRef.current = [nx, ny];
        if (moveRafRef.current === null) {
          moveRafRef.current = requestAnimationFrame(flushPendingMove);
        }
        return;
      }

      // Flush latest queued move before clicking/releasing so clicks hit the exact pixel.
      flushPendingMove();
      if (pressed) {
        heldButtonsRef.current.add(e.button);
      } else {
        heldButtonsRef.current.delete(e.button);
      }
      onInputEvent(
        {
          kind: 'pointer',
          display_id: displayId,
          nx,
          ny,
          button: mouseButtonName(e.button),
          pressed,
        },
        true,
      );
    };

    const flushPendingScroll = () => {
      scrollRafRef.current = null;
      const emit = onInputEventRef.current;
      const [dx, dy] = pendingScrollRef.current;
      pendingScrollRef.current = [0, 0];
      if (!emit || (dx === 0 && dy === 0)) return;
      emit(
        {
          kind: 'scroll',
          display_id: displayIdRef.current,
          delta_x: Math.max(-500, Math.min(500, dx)),
          delta_y: Math.max(-500, Math.min(500, dy)),
        },
        true,
      );
    };

    const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
      if (!inputEnabled || !onInputEvent) return;
      e.preventDefault();
      pendingScrollRef.current = [
        pendingScrollRef.current[0] - e.deltaX,
        pendingScrollRef.current[1] - e.deltaY,
      ];
      if (scrollRafRef.current === null) {
        scrollRafRef.current = requestAnimationFrame(flushPendingScroll);
      }
    };

    const handleKey = (e: React.KeyboardEvent<HTMLCanvasElement>, pressed: boolean) => {
      if (!inputEnabled || !onInputEvent) return;
      e.preventDefault();
      if (pressed) {
        heldKeysRef.current.add(e.code);
      } else {
        heldKeysRef.current.delete(e.code);
      }
      onInputEvent(
        {
          kind: 'keyboard',
          code: e.code,
          pressed,
          ctrl: e.ctrlKey,
          alt: e.altKey,
          shift: e.shiftKey,
          meta: e.metaKey,
        },
        true,
      );
    };

    const renderMsDisplay = telemetry?.renderMs ?? lastRenderMsRef.current;

    return (
      <div
        className={className}
        style={{ position: 'relative', width: '100%', height: '100%', background: '#0f172a' }}
        data-renderer-tier={tier}
      >
        <canvas
          key={tier}
          ref={canvasRef}
          tabIndex={0}
          onBlur={releaseHeldInputs}
          onMouseMove={(e) => handlePointer(e, null)}
          onMouseDown={(e) => {
            e.currentTarget.focus();
            handlePointer(e, true);
          }}
          onMouseUp={(e) => handlePointer(e, false)}
          onContextMenu={(e) => {
            if (inputEnabled) e.preventDefault();
          }}
          onWheel={handleWheel}
          onKeyDown={(e) => handleKey(e, true)}
          onKeyUp={(e) => handleKey(e, false)}
          style={{
            width: '100%',
            height: '100%',
            objectFit: 'contain',
            display: 'block',
            outline: inputEnabled ? '2px solid #22c55e' : 'none',
            cursor: inputEnabled ? 'crosshair' : 'default',
          }}
          aria-label="Remote desktop video surface"
        />
        {showTelemetryHud && (
          <div
            style={{
              position: 'absolute',
              top: 8,
              right: 8,
              fontSize: 11,
              fontFamily: 'monospace',
              padding: '4px 8px',
              borderRadius: 6,
              background: 'rgba(15, 23, 42, 0.78)',
              color: '#e2e8f0',
              pointerEvents: 'none',
            }}
          >
            Tier: {tier} | cap:{(telemetry?.captureMs ?? 0).toFixed(1)}ms | enc:
            {(telemetry?.encodeMs ?? 0).toFixed(1)}ms | dec:{(telemetry?.decodeMs ?? 0).toFixed(1)}
            ms | rnd:<span ref={hudRenderSpanRef}>{renderMsDisplay.toFixed(1)}</span>ms
          </div>
        )}
      </div>
    );
  },
);

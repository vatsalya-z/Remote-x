'use client';

import { Canvas, useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';

function createSoftBokehTexture(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    grad.addColorStop(0, 'rgba(255, 255, 255, 1)');
    grad.addColorStop(0.28, 'rgba(147, 197, 253, 0.85)');
    grad.addColorStop(0.6, 'rgba(37, 99, 235, 0.25)');
    grad.addColorStop(1, 'rgba(37, 99, 235, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

interface InnerProps {
  variant: 'features' | 'home';
  compact: boolean;
  pointerRef: React.MutableRefObject<{ x: number; y: number }>;
  scrollProgressRef: React.MutableRefObject<number>;
}

function OrbitSceneInner({ variant, compact, pointerRef, scrollProgressRef }: InnerProps) {
  const rootRef = useRef<THREE.Group | null>(null);
  const arcGroup1Ref = useRef<THREE.Group | null>(null);
  const arcGroup2Ref = useRef<THREE.Group | null>(null);
  const pointsRef = useRef<THREE.Points | null>(null);
  const pulse1Ref = useRef<THREE.Mesh | null>(null);
  const pulse2Ref = useRef<THREE.Mesh | null>(null);
  const pulse3Ref = useRef<THREE.Mesh | null>(null);

  const bokehTex = useMemo(() => createSoftBokehTexture(), []);

  const particleCount = compact ? 32 : variant === 'features' ? 58 : 48;
  const arcRadius1 = variant === 'features' ? 2.85 : 3.05;
  const arcRadius2 = variant === 'features' ? 3.25 : 3.45;

  const { positions, colors } = useMemo(() => {
    const pos = new Float32Array(particleCount * 3);
    const col = new Float32Array(particleCount * 3);
    const palette = [
      new THREE.Color('#38BDF8'),
      new THREE.Color('#2563EB'),
      new THREE.Color('#93C5FD'),
      new THREE.Color('#1D4ED8'),
    ];
    for (let i = 0; i < particleCount; i++) {
      // Deterministic golden-ratio spiral scatter for clean balanced look
      const t = (i + 0.5) / particleCount;
      const angle = i * 2.3999632;
      const radius = 1.65 + t * (variant === 'features' ? 2.4 : 2.65);
      pos[i * 3] = Math.cos(angle) * radius * 1.15;
      pos[i * 3 + 1] = (Math.sin(i * 1.73) * 0.5 + (t - 0.5)) * 2.15;
      pos[i * 3 + 2] = Math.sin(angle) * radius * 0.45 - 0.4;

      const c = palette[i % palette.length]!;
      col[i * 3] = c.r;
      col[i * 3 + 1] = c.g;
      col[i * 3 + 2] = c.b;
    }
    return { positions: pos, colors: col };
  }, [particleCount, variant]);

  const particleGeometry = useMemo(() => {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    return geo;
  }, [positions, colors]);

  useEffect(() => {
    return () => {
      bokehTex.dispose();
      particleGeometry.dispose();
    };
  }, [bokehTex, particleGeometry]);

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);
    const t = state.clock.elapsedTime;
    const px = pointerRef.current.x;
    const py = pointerRef.current.y;
    const sp = scrollProgressRef.current;

    if (rootRef.current) {
      rootRef.current.rotation.y = THREE.MathUtils.lerp(
        rootRef.current.rotation.y,
        px * 0.16,
        dt * 3,
      );
      rootRef.current.rotation.x = THREE.MathUtils.lerp(
        rootRef.current.rotation.x,
        py * 0.08,
        dt * 3,
      );
      rootRef.current.position.y = THREE.MathUtils.lerp(
        rootRef.current.position.y,
        sp * 0.48,
        dt * 3.5,
      );
    }

    if (arcGroup1Ref.current) {
      arcGroup1Ref.current.rotation.z = t * 0.14;
    }
    if (arcGroup2Ref.current) {
      arcGroup2Ref.current.rotation.z = -t * 0.11;
    }

    if (pulse1Ref.current) {
      const a = t * 0.52;
      pulse1Ref.current.position.set(Math.cos(a) * arcRadius1, Math.sin(a) * arcRadius1, 0);
    }
    if (pulse2Ref.current) {
      const a = t * 0.52 + Math.PI;
      pulse2Ref.current.position.set(Math.cos(a) * arcRadius1, Math.sin(a) * arcRadius1, 0);
    }
    if (pulse3Ref.current) {
      const a = -t * 0.4 + 1.1;
      pulse3Ref.current.position.set(Math.cos(a) * arcRadius2, Math.sin(a) * arcRadius2, 0);
    }

    if (pointsRef.current) {
      pointsRef.current.rotation.y = t * 0.045;
      pointsRef.current.position.y = Math.sin(t * 0.45) * 0.08;
    }
  });

  return (
    <group ref={rootRef} position={[0, 0, -0.6]}>
      {/* Smooth anti-aliased glowing 3D orbital light arc 1 */}
      <group ref={arcGroup1Ref} rotation={[1.28, 0.24, 0]}>
        <mesh>
          <torusGeometry args={[arcRadius1, 0.014, 16, 128]} />
          <meshBasicMaterial color="#38BDF8" transparent opacity={0.34} />
        </mesh>
        <mesh ref={pulse1Ref}>
          <sphereGeometry args={[0.058, 16, 16]} />
          <meshBasicMaterial color="#0EA5E9" transparent opacity={0.9} />
        </mesh>
        <mesh ref={pulse2Ref}>
          <sphereGeometry args={[0.044, 16, 16]} />
          <meshBasicMaterial color="#2563EB" transparent opacity={0.78} />
        </mesh>
      </group>

      {/* Smooth anti-aliased glowing 3D orbital light arc 2 */}
      <group ref={arcGroup2Ref} rotation={[1.38, -0.22, 0.16]}>
        <mesh>
          <torusGeometry args={[arcRadius2, 0.01, 12, 128]} />
          <meshBasicMaterial color="#60A5FA" transparent opacity={0.22} />
        </mesh>
        <mesh ref={pulse3Ref}>
          <sphereGeometry args={[0.05, 16, 16]} />
          <meshBasicMaterial color="#38BDF8" transparent opacity={0.82} />
        </mesh>
      </group>

      {/* Soft volumetric starlight / bokeh particles */}
      <points ref={pointsRef} geometry={particleGeometry}>
        <pointsMaterial
          size={compact ? 0.24 : 0.28}
          map={bokehTex}
          vertexColors
          transparent
          opacity={0.72}
          depthWrite={false}
          blending={THREE.NormalBlending}
          sizeAttenuation
        />
      </points>
    </group>
  );
}

export interface Ambient3DOrbitCanvasProps {
  variant: 'features' | 'home';
  compact: boolean;
  pointerRef: React.MutableRefObject<{ x: number; y: number }>;
  scrollProgressRef: React.MutableRefObject<number>;
}

export default function Ambient3DOrbitCanvas(props: Ambient3DOrbitCanvasProps) {
  return (
    <Canvas
      dpr={[1, props.compact ? 1.5 : 2]}
      camera={{ position: [0, 0.4, 6.2], fov: 40 }}
      gl={{ antialias: true, alpha: true, powerPreference: 'high-performance' }}
      className="pointer-events-none h-full w-full"
      aria-hidden="true"
    >
      <OrbitSceneInner {...props} />
    </Canvas>
  );
}

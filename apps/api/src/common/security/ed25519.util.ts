import { createHash, createPublicKey, verify } from 'node:crypto';

// ASN.1 SPKI prefix for a 32-byte raw Ed25519 public key (RFC 8410)
const ED25519_SPKI_PREFIX = Buffer.from('302a300506032b6570032100', 'hex');

export const MAX_POP_SKEW_SECONDS = 300;

export function sha256Bytes(data: Buffer | Uint8Array | string): Buffer {
  return createHash('sha256').update(data).digest();
}

export function sha256Hex(data: Buffer | Uint8Array | string): string {
  return sha256Bytes(data).toString('hex');
}

export function parseEd25519PublicKeyB64(publicKeyB64: string): {
  rawBytes: Buffer;
  keyObject: ReturnType<typeof createPublicKey>;
  fingerprintHex: string;
} {
  const rawBytes = Buffer.from(publicKeyB64.trim(), 'base64');
  if (rawBytes.length !== 32) {
    throw new Error('Ed25519 public key must decode to exactly 32 bytes.');
  }
  const spkiDer = Buffer.concat([ED25519_SPKI_PREFIX, rawBytes]);
  const keyObject = createPublicKey({ key: spkiDer, format: 'der', type: 'spki' });
  const fingerprintHex = sha256Hex(rawBytes);
  return { rawBytes, keyObject, fingerprintHex };
}

export function verifyEd25519Raw(
  publicKeyB64: string,
  message: string | Buffer,
  signatureB64: string,
): boolean {
  try {
    const { keyObject } = parseEd25519PublicKeyB64(publicKeyB64);
    const sig = Buffer.from(signatureB64.trim(), 'base64');
    if (sig.length !== 64) {
      return false;
    }
    const payload = typeof message === 'string' ? Buffer.from(message, 'utf8') : message;
    return verify(null, payload, keyObject, sig);
  } catch {
    return false;
  }
}

/**
 * Matches Rust `crates/crypto` `canonical_auth_payload` verbatim.
 */
export function canonicalDevicePopPayload(params: {
  deviceId: string;
  keyId: string;
  purpose: string;
  timestampUnix: number;
  nonce: string;
}): string {
  return `REMOTEX_DEVICE_POP_V1|${params.deviceId}|${params.keyId}|${params.purpose}|${params.timestampUnix}|${params.nonce}`;
}

export function verifyDevicePopSignature(params: {
  publicKeyB64: string;
  deviceId: string;
  keyId: string;
  purpose: string;
  timestampUnix: number;
  nonce: string;
  signatureB64: string;
  nowUnixSeconds?: number;
  maxSkewSeconds?: number;
}): { valid: boolean; reason?: string } {
  const now = params.nowUnixSeconds ?? Math.floor(Date.now() / 1000);
  const skew = params.maxSkewSeconds ?? MAX_POP_SKEW_SECONDS;
  if (!Number.isFinite(params.timestampUnix) || Math.abs(now - params.timestampUnix) > skew) {
    return { valid: false, reason: 'Timestamp outside allowed proof-of-possession skew window.' };
  }
  if (!params.nonce || params.nonce.length < 8 || params.nonce.length > 128) {
    return { valid: false, reason: 'Invalid proof-of-possession nonce length.' };
  }
  const canonical = canonicalDevicePopPayload({
    deviceId: params.deviceId,
    keyId: params.keyId,
    purpose: params.purpose,
    timestampUnix: params.timestampUnix,
    nonce: params.nonce,
  });
  const ok = verifyEd25519Raw(params.publicKeyB64, canonical, params.signatureB64);
  return ok
    ? { valid: true }
    : { valid: false, reason: 'Ed25519 proof-of-possession signature verification failed.' };
}

/**
 * Matches Rust `crates/crypto` `canonical_sdp_attestation_payload` verbatim (ADR-007).
 */
export function canonicalSdpAttestationPayload(params: {
  sessionId: string;
  role: string;
  dtlsFingerprintSha256: string;
  sigNonce: string;
}): string {
  const normFp = params.dtlsFingerprintSha256.trim().toUpperCase();
  return `REMOTEX_ADR007_SDP_V1|${params.sessionId}|${params.role}|${normFp}|${params.sigNonce}`;
}

export function extractSdpDtlsFingerprint(sdp: string): string | null {
  for (const rawLine of sdp.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line.startsWith('a=fingerprint:')) {
      const rest = line.slice('a=fingerprint:'.length).trim();
      const [alg, fp] = rest.split(/\s+/);
      if (alg && fp && alg.toLowerCase() === 'sha-256') {
        return fp.toUpperCase();
      }
    }
  }
  return null;
}

export function verifySdpFingerprintAttestation(params: {
  publicKeyB64: string;
  sessionId: string;
  role: string;
  sdp: string;
  dtlsFingerprintSha256: string;
  sigNonce: string;
  signatureB64: string;
}): { valid: boolean; reason?: string } {
  const observedFp = extractSdpDtlsFingerprint(params.sdp);
  if (!observedFp) {
    return { valid: false, reason: 'SDP missing a=fingerprint:sha-256.' };
  }
  if (observedFp !== params.dtlsFingerprintSha256.trim().toUpperCase()) {
    return {
      valid: false,
      reason: 'SDP DTLS sha-256 fingerprint mismatch against signed attestation.',
    };
  }
  const canonical = canonicalSdpAttestationPayload({
    sessionId: params.sessionId,
    role: params.role,
    dtlsFingerprintSha256: observedFp,
    sigNonce: params.sigNonce,
  });
  const ok = verifyEd25519Raw(params.publicKeyB64, canonical, params.signatureB64);
  return ok
    ? { valid: true }
    : { valid: false, reason: 'ADR-007 Ed25519 SDP signature verification failed.' };
}

import { lookup as dnsLookupCb } from 'node:dns';
import { isIP } from 'node:net';
import { promisify } from 'node:util';
import { BadRequestException, ForbiddenException } from '@nestjs/common';

const dnsLookupAsync = promisify(dnsLookupCb);

export interface ResolvedAddress {
  address: string;
  family: number;
}

export type DnsLookupFn = (hostname: string) => Promise<ResolvedAddress[]>;

export const defaultDnsLookup: DnsLookupFn = async (hostname: string) => {
  const res = await dnsLookupAsync(hostname, { all: true, verbatim: true });
  return Array.isArray(res) ? res : [res];
};

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'metadata.google.internal',
]);

function parseIpv4ToUint32(ip: string): number | null {
  const parts = ip.split('.');
  if (parts.length !== 4) return null;
  let acc = 0;
  for (const part of parts) {
    if (!/^\d+$/.test(part)) return null;
    const n = Number(part);
    if (n < 0 || n > 255) return null;
    acc = ((acc << 8) | n) >>> 0;
  }
  return acc;
}

function isBlockedIpv4Int(n: number): boolean {
  const a = (n >>> 24) & 0xff;
  const b = (n >>> 16) & 0xff;
  const c = (n >>> 8) & 0xff;

  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
  if (a === 127) return true; // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local / cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 0 && c === 0) return true; // 192.0.0.0/24
  if (a === 192 && b === 0 && c === 2) return true; // 192.0.2.0/24 TEST-NET-1
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a === 198 && (b === 18 || b === 19)) return true; // 198.18.0.0/15
  if (a === 198 && b === 51 && c === 100) return true; // 198.51.100.0/24 TEST-NET-2
  if (a === 203 && b === 0 && c === 113) return true; // 203.0.113.0/24 TEST-NET-3
  if (a >= 224) return true; // multicast & reserved 224.0.0.0/4 + 240.0.0.0/4
  return false;
}

function expandIpv6ToHextets(raw: string): number[] | null {
  const withoutZone = raw.split('%')[0]!;
  let addr = withoutZone;
  const lastColon = addr.lastIndexOf(':');
  if (lastColon !== -1 && addr.slice(lastColon + 1).includes('.')) {
    const v4Int = parseIpv4ToUint32(addr.slice(lastColon + 1));
    if (v4Int === null) return null;
    const hi = ((v4Int >>> 16) & 0xffff).toString(16);
    const lo = (v4Int & 0xffff).toString(16);
    addr = `${addr.slice(0, lastColon)}:${hi}:${lo}`;
  }

  const halves = addr.split('::');
  if (halves.length > 2) return null;

  const parseSide = (side: string): number[] | null => {
    if (!side) return [];
    const groups = side.split(':');
    const out: number[] = [];
    for (const g of groups) {
      if (!/^[0-9a-fA-F]{1,4}$/.test(g)) return null;
      out.push(Number.parseInt(g, 16));
    }
    return out;
  };

  if (halves.length === 1) {
    const groups = parseSide(halves[0]!);
    return groups && groups.length === 8 ? groups : null;
  }

  const left = parseSide(halves[0]!);
  const right = parseSide(halves[1]!);
  if (!left || !right) return null;
  const missing = 8 - (left.length + right.length);
  if (missing < 1) return null;
  return [...left, ...new Array<number>(missing).fill(0), ...right];
}

export function isBlockedIpAddress(rawIp: string): boolean {
  const stripped = rawIp.trim().replace(/^\[/, '').replace(/\]$/, '');
  const version = isIP(stripped);
  if (version === 4) {
    const n = parseIpv4ToUint32(stripped);
    return n === null ? true : isBlockedIpv4Int(n);
  }
  if (version === 6) {
    const h = expandIpv6ToHextets(stripped);
    if (!h) return true;
    const allZeroHigh =
      h[0] === 0 && h[1] === 0 && h[2] === 0 && h[3] === 0 && h[4] === 0 && h[5] === 0;
    // :: and ::1
    if (allZeroHigh && h[6] === 0 && (h[7] === 0 || h[7] === 1)) return true;
    // ::ffff:0:0/96 (IPv4-mapped) or ::/96 (IPv4-compatible)
    if (
      h[0] === 0 &&
      h[1] === 0 &&
      h[2] === 0 &&
      h[3] === 0 &&
      h[4] === 0 &&
      (h[5] === 0xffff || h[5] === 0)
    ) {
      const v4 = ((h[6]! << 16) | h[7]!) >>> 0;
      return isBlockedIpv4Int(v4);
    }
    // NAT64 64:ff9b::/96 or 64:ff9b:1::/48
    if (h[0] === 0x0064 && h[1] === 0xff9b) return true;
    // fc00::/7 ULA
    if ((h[0]! & 0xfe00) === 0xfc00) return true;
    // fe80::/10 link-local & fec0::/10 deprecated site-local
    if ((h[0]! & 0xffc0) === 0xfe80 || (h[0]! & 0xffc0) === 0xfec0) return true;
    // ff00::/8 multicast
    if ((h[0]! & 0xff00) === 0xff00) return true;
    // 2001:db8::/32 documentation
    if (h[0] === 0x2001 && h[1] === 0x0db8) return true;
    return false;
  }
  return true;
}

export async function validateWebhookTargetUrl(
  rawUrl: string,
  lookupFn: DnsLookupFn = defaultDnsLookup,
): Promise<{ normalizedUrl: string; resolvedAddresses: ResolvedAddress[] }> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new BadRequestException({
      code: 'INVALID_WEBHOOK_URL',
      message: 'Webhook URL is invalid.',
    });
  }

  if (parsed.protocol !== 'https:') {
    throw new BadRequestException({
      code: 'WEBHOOK_HTTPS_REQUIRED',
      message: 'Webhook endpoints must use https://.',
    });
  }

  if (parsed.username || parsed.password) {
    throw new BadRequestException({
      code: 'WEBHOOK_URL_CREDENTIALS_FORBIDDEN',
      message: 'Webhook URLs must not embed credentials.',
    });
  }

  const host = parsed.hostname.toLowerCase().replace(/\.+$/, '');
  if (
    !host ||
    BLOCKED_HOSTNAMES.has(host) ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    throw new ForbiddenException({
      code: 'WEBHOOK_SSRF_BLOCKED_HOST',
      message: 'Webhook target host is blocked by SSRF policy.',
    });
  }

  const bareHost = host.replace(/^\[/, '').replace(/\]$/, '');
  if (isIP(bareHost) !== 0) {
    if (isBlockedIpAddress(bareHost)) {
      throw new ForbiddenException({
        code: 'WEBHOOK_SSRF_BLOCKED_IP',
        message: 'Webhook IP address falls inside a private or reserved range.',
      });
    }
    return {
      normalizedUrl: parsed.toString(),
      resolvedAddresses: [{ address: bareHost, family: isIP(bareHost) }],
    };
  }

  let resolved: ResolvedAddress[];
  try {
    resolved = await lookupFn(bareHost);
  } catch {
    throw new BadRequestException({
      code: 'WEBHOOK_DNS_RESOLUTION_FAILED',
      message: 'Unable to resolve webhook hostname.',
    });
  }

  if (!resolved || resolved.length === 0) {
    throw new BadRequestException({
      code: 'WEBHOOK_DNS_RESOLUTION_FAILED',
      message: 'Webhook hostname resolved to zero addresses.',
    });
  }

  for (const entry of resolved) {
    if (isBlockedIpAddress(entry.address)) {
      throw new ForbiddenException({
        code: 'WEBHOOK_SSRF_BLOCKED_IP',
        message: 'Webhook hostname resolved to a private or reserved IP address.',
      });
    }
  }

  return { normalizedUrl: parsed.toString(), resolvedAddresses: resolved };
}

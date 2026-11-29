import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { ProviderError } from './provider-error';

/**
 * SSRF guard for provider base URLs, checked on save and again before every call
 * (DNS answers can change). Only https to public addresses is allowed, except:
 * - an Ollama provider may use http on the loopback interface (it runs on the same machine);
 * - AI_ALLOW_PRIVATE_URLS=true allows private networks (self-hosted gateways, tests).
 */
export async function assertAllowedProviderUrl(raw: string, opts: { kind: string; allowPrivate: boolean }): Promise<URL> {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new ProviderError('BLOCKED_URL', 'Địa chỉ không hợp lệ');
  }
  if (url.username || url.password) throw new ProviderError('BLOCKED_URL', 'Địa chỉ không được chứa tài khoản');
  if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new ProviderError('BLOCKED_URL', 'Chỉ hỗ trợ http(s)');

  const host = url.hostname.replace(/^\[|\]$/g, '');
  const addresses = isIP(host) ? [host] : await resolveAll(host);
  const loopbackOnly = addresses.every(isLoopback);
  const anyPrivate = addresses.some(isPrivate);
  const ollamaLocal = opts.kind === 'ollama' && loopbackOnly;

  if (anyPrivate && !opts.allowPrivate && !ollamaLocal) {
    throw new ProviderError('BLOCKED_URL', 'Không cho phép gọi tới địa chỉ mạng nội bộ');
  }
  if (url.protocol === 'http:' && !opts.allowPrivate && !ollamaLocal) {
    throw new ProviderError('BLOCKED_URL', 'Phải dùng https');
  }
  return url;
}

async function resolveAll(host: string): Promise<string[]> {
  try {
    const res = await lookup(host, { all: true, verbatim: true });
    if (!res.length) throw new Error('no address');
    return res.map((r) => r.address);
  } catch {
    throw new ProviderError('NETWORK', `Không phân giải được tên miền ${host}`);
  }
}

function v4(addr: string): number[] | null {
  const m = /^(?:::ffff:)?(\d+)\.(\d+)\.(\d+)\.(\d+)$/i.exec(addr);
  return m ? m.slice(1).map(Number) : null;
}

/** The eight 16-bit groups of an IPv6 address (dotted IPv4 tail included), or null. */
function v6(addr: string): number[] | null {
  let a = addr.toLowerCase().replace(/%.*$/, '');
  if (isIP(a) !== 6) return null;
  const dotted = /(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(a);
  if (dotted) {
    const [w, x, y, z] = dotted.slice(1).map(Number) as [number, number, number, number];
    a = a.slice(0, dotted.index) + ((w << 8) | x).toString(16) + ':' + ((y << 8) | z).toString(16);
  }
  const [head, tail] = a.includes('::') ? a.split('::') : [a, undefined];
  const h = head ? head.split(':') : [];
  const t = tail === undefined ? [] : tail ? tail.split(':') : [];
  const groups = tail === undefined ? h : [...h, ...Array(8 - h.length - t.length).fill('0'), ...t];
  return groups.length === 8 ? groups.map((g) => parseInt(g, 16)) : null;
}

/**
 * An IPv4 address carried inside an IPv6 one: mapped (::ffff:a.b.c.d, which URL parsing writes as
 * ::ffff:7f00:1), compatible (::a.b.c.d), NAT64 (64:ff9b::/96) and 6to4 (2002:a.b.c.d::/48).
 */
function embeddedV4(g: number[]): number[] | null {
  const four = (hi: number, lo: number) => [hi >> 8, hi & 255, lo >> 8, lo & 255];
  const zeros = (n: number) => g.slice(0, n).every((x) => x === 0);
  if (zeros(5) && g[5] === 0xffff) return four(g[6]!, g[7]!);
  if (zeros(6) && (g[6] !== 0 || g[7]! > 1)) return four(g[6]!, g[7]!);
  if (g[0] === 0x64 && g[1] === 0xff9b && g.slice(2, 6).every((x) => x === 0)) return four(g[6]!, g[7]!);
  if (g[0] === 0x2002) return four(g[1]!, g[2]!);
  return null;
}

export function isLoopback(addr: string): boolean {
  const p = v4(addr);
  if (p) return p[0] === 127;
  const g = v6(addr);
  if (!g) return false;
  const e = embeddedV4(g);
  if (e) return e[0] === 127;
  return g.slice(0, 7).every((x) => x === 0) && g[7] === 1;
}

function privateV4([a, b, c]: number[]): boolean {
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b! >= 64 && b! <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b! >= 16 && b! <= 31) ||
    (a === 192 && b === 168) ||
    (a === 192 && b === 0 && (c === 0 || c === 2)) ||
    (a === 198 && (b === 18 || b === 19)) ||
    (a === 198 && b === 51 && c === 100) ||
    (a === 203 && b === 0 && c === 113) ||
    a! >= 224
  );
}

export function isPrivate(addr: string): boolean {
  const p = v4(addr);
  if (p) return privateV4(p);
  const g = v6(addr);
  // Not an address we can read: refuse rather than guess.
  if (!g) return true;
  const e = embeddedV4(g);
  if (e) return privateV4(e);
  const [first] = g as [number];
  return (
    g.slice(0, 7).every((x) => x === 0) || // :: and ::1
    (first & 0xfe00) === 0xfc00 || // fc00::/7 unique local
    (first & 0xffc0) === 0xfe80 || // fe80::/10 link local
    (first & 0xffc0) === 0xfec0 || // fec0::/10 site local (deprecated)
    (first & 0xff00) === 0xff00 || // multicast
    first === 0x2001 && g[1] === 0x0db8 // documentation
  );
}

import { isIP } from 'node:net';

export interface ClientIpRequest {
  ip?: string;
  socket?: { remoteAddress?: string };
}

/**
 * Resolve the client address from the trusted proxy chain.
 *
 * `req.ip` is populated by Fastify from `X-Forwarded-For` using the
 * `trustProxy` policy, so raw forwarded headers must never be read directly:
 * a client that can choose its own source IP can also choose a fresh
 * rate-limit bucket. See `trustProxyPeer` for that policy.
 */
export function resolveClientIp(req: ClientIpRequest): string {
  if (typeof req.ip === 'string' && req.ip.length > 0) {
    return req.ip;
  }
  const remote = req.socket?.remoteAddress;
  if (typeof remote === 'string' && remote.length > 0) {
    return remote;
  }
  return 'unknown';
}

function ipv4FromMappedIpv6(address: string): string | undefined {
  const dotted = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i.exec(address);
  if (dotted && isIP(dotted[1]) === 4) {
    return dotted[1];
  }
  const hex = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i.exec(address);
  if (hex) {
    const hi = Number.parseInt(hex[1], 16);
    const lo = Number.parseInt(hex[2], 16);
    return `${hi >> 8}.${hi & 0xff}.${lo >> 8}.${lo & 0xff}`;
  }
  return undefined;
}

function isPrivateIpv4(address: string): boolean {
  const octets = address.split('.').map((part) => Number.parseInt(part, 10));
  const [first, second] = octets;
  return (
    first === 10 ||
    first === 127 ||
    (first === 100 && second >= 64 && second <= 127) ||
    (first === 169 && second === 254) ||
    (first === 172 && second >= 16 && second <= 31) ||
    (first === 192 && second === 168)
  );
}

/**
 * True when the address belongs to a loopback, link-local, CGNAT, or private
 * range — the addresses a same-host or same-network reverse proxy connects from.
 */
export function isProxyPeerAddress(address: string | undefined): boolean {
  if (!address) return false;
  const withoutZone = address.split('%')[0].trim().toLowerCase();
  const mapped = ipv4FromMappedIpv6(withoutZone);
  if (mapped) return isPrivateIpv4(mapped);

  const version = isIP(withoutZone);
  if (version === 4) return isPrivateIpv4(withoutZone);
  if (version === 6) {
    return (
      withoutZone === '::1' ||
      // fc00::/7 unique-local and fe80::/10 link-local.
      /^f[cd][0-9a-f]{2}:/.test(withoutZone) ||
      /^fe[89ab][0-9a-f]:/.test(withoutZone)
    );
  }
  return false;
}

/**
 * Fastify `trustProxy` policy: trust X-Forwarded-For only when the immediate
 * peer is a local/private reverse proxy, and never trust a forwarded entry as
 * a proxy itself.
 *
 * Hop 0 is the socket peer, which a direct client cannot forge. Trusting it
 * when it is private makes Fastify return the last header entry appended by
 * that proxy. A direct public client is not trusted at all, so a spoofed
 * `X-Forwarded-For` cannot select its own rate-limit bucket.
 */
export function trustProxyPeer(
  address: string | undefined,
  hop: number,
): boolean {
  return hop === 0 && isProxyPeerAddress(address);
}

function ipv6Prefix64(address: string): string | undefined {
  const parts = address.split('::');
  if (parts.length > 2) return undefined;

  const head = parts[0] ? parts[0].split(':') : [];
  const tail = parts.length === 2 && parts[1] ? parts[1].split(':') : [];
  const missing = 8 - head.length - tail.length;
  if (missing < 0) return undefined;

  const groups = [
    ...head,
    ...Array.from({ length: missing }, () => '0'),
    ...tail,
  ];
  if (groups.length !== 8) return undefined;

  const prefix = groups.slice(0, 4).map((group) => {
    const value = Number.parseInt(group, 16);
    return Number.isNaN(value) ? undefined : value.toString(16);
  });
  if (prefix.some((group) => group === undefined)) return undefined;

  return `${prefix.join(':')}::/64`;
}

/**
 * Collapse IPv6 addresses to their /64 prefix before they are used as a
 * rate-limit key. A single customer usually controls a whole /64, so counting
 * each address separately would let them rotate around an IP-based limit.
 * IPv4 and IPv4-mapped addresses are used as-is.
 */
export function normalizeClientIp(address: string): string {
  const trimmed = address.trim();
  if (!trimmed) return 'unknown';

  const withoutZone = trimmed.split('%')[0];
  const mapped = ipv4FromMappedIpv6(withoutZone);
  if (mapped) return mapped;

  if (isIP(withoutZone) !== 6) return withoutZone;
  return ipv6Prefix64(withoutZone) ?? withoutZone;
}

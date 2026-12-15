import { describe, expect, it } from 'vitest';
import {
  isProxyPeerAddress,
  normalizeClientIp,
  resolveClientIp,
  trustProxyPeer,
} from './client-ip.js';

describe('resolveClientIp', () => {
  it('prefers the proxy-aware request IP', () => {
    expect(
      resolveClientIp({
        ip: '203.0.113.9',
        socket: { remoteAddress: '10.0.0.1' },
      }),
    ).toBe('203.0.113.9');
  });

  it('falls back to the socket and then to a sentinel', () => {
    expect(resolveClientIp({ socket: { remoteAddress: '10.0.0.1' } })).toBe(
      '10.0.0.1',
    );
    expect(resolveClientIp({})).toBe('unknown');
  });
});

describe('isProxyPeerAddress', () => {
  it('trusts loopback, link-local, and private peers', () => {
    for (const address of [
      '127.0.0.1',
      '127.10.20.30',
      '::1',
      '10.1.2.3',
      '100.64.0.1',
      '100.127.255.254',
      '172.16.0.1',
      '172.31.255.255',
      '192.168.1.1',
      '169.254.10.1',
      'fd00::1',
      'fe80::1',
      '::ffff:127.0.0.1',
      'fe80::1%eth0',
    ]) {
      expect(isProxyPeerAddress(address), address).toBe(true);
    }
  });

  it('rejects public and malformed peers', () => {
    for (const address of [
      '8.8.8.8',
      '100.63.255.255',
      '100.128.0.1',
      '172.32.0.1',
      '203.0.113.9',
      '2001:db8::1',
      'not-an-ip',
      '',
      undefined,
    ]) {
      expect(isProxyPeerAddress(address), String(address)).toBe(false);
    }
  });
});

describe('trustProxyPeer', () => {
  it('trusts only the immediate socket peer', () => {
    expect(trustProxyPeer('127.0.0.1', 0)).toBe(true);
    expect(trustProxyPeer('127.0.0.1', 1)).toBe(false);
  });

  it('does not trust a direct public client', () => {
    expect(trustProxyPeer('203.0.113.9', 0)).toBe(false);
  });
});

describe('normalizeClientIp', () => {
  it('leaves IPv4 and IPv4-mapped addresses as-is', () => {
    expect(normalizeClientIp('203.0.113.9')).toBe('203.0.113.9');
    expect(normalizeClientIp('::ffff:203.0.113.9')).toBe('203.0.113.9');
    expect(normalizeClientIp('::ffff:cb00:7109')).toBe('203.0.113.9');
  });

  it('collapses IPv6 addresses to their /64 prefix', () => {
    expect(normalizeClientIp('2001:db8:1:2:aaaa::1')).toBe('2001:db8:1:2::/64');
    expect(normalizeClientIp('2001:DB8:0:0:ffff::1')).toBe('2001:db8:0:0::/64');
    expect(normalizeClientIp('fe80::1%eth0')).toBe('fe80:0:0:0::/64');
    expect(normalizeClientIp('::1')).toBe('0:0:0:0::/64');
  });

  it('keeps different IPv6 /64s in different buckets', () => {
    expect(normalizeClientIp('2001:db8:1:2::1')).not.toBe(
      normalizeClientIp('2001:db8:1:3::1'),
    );
  });

  it('returns a sentinel for empty input and leaves unknown values alone', () => {
    expect(normalizeClientIp('   ')).toBe('unknown');
    expect(normalizeClientIp('unknown')).toBe('unknown');
  });
});

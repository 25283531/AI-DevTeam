'use strict';
// Network guard: block private / loopback / link-local / reserved targets.
//
// Literal-host checks run synchronously in hostAllowed (platforms.js) for
// create / navigate / will-navigate / will-redirect / window-open, and again
// in session webRequest for subresources. For the custom platform we also
// resolve the hostname before loading and reject if ANY resolved address is
// non-public (DNS-rebinding style public-name -> private-address). Residual
// TOCTOU between our lookup and Chromium's own resolution cannot be fully
// closed from the main process; the literal + webRequest layers still apply
// to every request Chromium actually makes.
const net = require('node:net');
const dns = require('node:dns');

function ipv4ToInt(ip) {
  const parts = ip.split('.');
  if (parts.length !== 4) return null;
  let n = 0;
  for (const p of parts) {
    if (!/^\d{1,3}$/.test(p)) return null;
    const v = Number(p);
    if (v > 255) return null;
    n = n * 256 + v;
  }
  return n >>> 0;
}

function inV4(ipInt, base, prefix) {
  const baseInt = ipv4ToInt(base);
  const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
  return (ipInt & mask) === (baseInt & mask);
}

// Non-public IPv4 ranges (RFC 6890 / special-purpose registry).
const BLOCKED_V4 = [
  ['0.0.0.0', 8],        // "this host on this network"
  ['10.0.0.0', 8],       // private
  ['100.64.0.0', 10],    // CGNAT shared address space
  ['127.0.0.0', 8],      // loopback
  ['169.254.0.0', 16],   // link-local
  ['172.16.0.0', 12],    // private
  ['192.0.0.0', 24],     // IETF protocol assignments
  ['192.0.2.0', 24],     // TEST-NET-1
  ['192.88.99.0', 24],   // 6to4 relay (deprecated)
  ['192.168.0.0', 16],   // private
  ['198.18.0.0', 15],    // benchmarking
  ['198.51.100.0', 24],  // TEST-NET-2
  ['203.0.113.0', 24],   // TEST-NET-3
  ['224.0.0.0', 4],      // multicast
  ['240.0.0.0', 4],      // reserved (incl. 255.255.255.255)
];

function isBlockedIPv4(ip) {
  const n = ipv4ToInt(ip);
  if (n === null) return true; // unparseable: fail closed
  return BLOCKED_V4.some(([base, prefix]) => inV4(n, base, prefix));
}

// Expand an IPv6 literal to 8 16-bit groups, or null if unparseable.
function expandIPv6(ip) {
  let s = ip.toLowerCase().split('%')[0]; // strip zone id
  // Embedded IPv4 tail, e.g. ::ffff:127.0.0.1 (URL parser usually rewrites
  // this to hex, but DNS results may not).
  const v4Tail = s.match(/(\d+\.\d+\.\d+\.\d+)$/);
  if (v4Tail) {
    const n = ipv4ToInt(v4Tail[1]);
    if (n === null) return null;
    s = s.slice(0, -v4Tail[1].length) +
      ((n >>> 16) & 0xffff).toString(16) + ':' + (n & 0xffff).toString(16);
  }
  const halves = s.split('::');
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(':') : [];
  const tail = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
  let groups;
  if (halves.length === 2) {
    const missing = 8 - head.length - tail.length;
    if (missing < 1) return null;
    groups = [...head, ...Array(missing).fill('0'), ...tail];
  } else {
    groups = head;
  }
  if (groups.length !== 8) return null;
  const out = [];
  for (const g of groups) {
    if (!/^[0-9a-f]{1,4}$/.test(g)) return null;
    out.push(parseInt(g, 16));
  }
  return out;
}

function isBlockedIPv6(ip) {
  const g = expandIPv6(ip);
  if (!g) return true; // fail closed
  const [a, b] = g;
  if (g.every((x) => x === 0)) return true;                    // :: unspecified
  if (g.slice(0, 7).every((x) => x === 0) && g[7] === 1) return true; // ::1 loopback
  if ((a & 0xfe00) === 0xfc00) return true;                    // fc00::/7 unique-local
  if ((a & 0xffc0) === 0xfe80) return true;                    // fe80::/10 link-local
  if ((a & 0xff00) === 0xff00) return true;                    // ff00::/8 multicast
  if (a === 0x2001 && b === 0x0db8) return true;               // 2001:db8::/32 documentation
  if (a === 0x0100 && (b & 0xffc0) === 0) return true;         // 100::/64 discard-only (approx /64 head)
  // IPv4-mapped ::ffff:a.b.c.d and 6to4 2002::/16 embedding a blocked IPv4.
  if (g.slice(0, 5).every((x) => x === 0) && g[5] === 0xffff) {
    return isBlockedIPv4(`${g[6] >> 8}.${g[6] & 0xff}.${g[7] >> 8}.${g[7] & 0xff}`);
  }
  if (a === 0x2002) {
    return isBlockedIPv4(`${b >> 8}.${b & 0xff}.${g[2] >> 8}.${g[2] & 0xff}`);
  }
  // NAT64 well-known prefix 64:ff9b::/96 embedding a blocked IPv4.
  if (a === 0x0064 && b === 0xff9b && g.slice(2, 6).every((x) => x === 0)) {
    return isBlockedIPv4(`${g[6] >> 8}.${g[6] & 0xff}.${g[7] >> 8}.${g[7] & 0xff}`);
  }
  return false;
}

const BLOCKED_HOST_SUFFIXES = [
  '.localhost', '.local', '.internal', '.lan', '.home', '.corp', '.intranet',
  '.home.arpa',
];

// True if the hostname (as it appears in a URL, brackets allowed) is a
// private / loopback / link-local / reserved / local-name target.
function isBlockedHost(rawHost) {
  if (typeof rawHost !== 'string' || !rawHost) return true;
  let host = rawHost.trim().toLowerCase();
  if (host.startsWith('[') && host.endsWith(']')) host = host.slice(1, -1);
  host = host.replace(/\.$/, ''); // trailing root dot: localhost. == localhost
  if (!host) return true;
  if (host === 'localhost') return true;
  if (BLOCKED_HOST_SUFFIXES.some((s) => host.endsWith(s))) return true;
  const kind = net.isIP(host);
  if (kind === 4) return isBlockedIPv4(host);
  if (kind === 6) return isBlockedIPv6(host);
  return false; // ordinary DNS name: literal check passes, resolution checked separately
}

function isBlockedAddress(address) {
  const kind = net.isIP(address || '');
  if (kind === 4) return isBlockedIPv4(address);
  if (kind === 6) return isBlockedIPv6(address);
  return true; // unknown shape: fail closed
}

// Resolve a custom-platform URL's hostname and reject if resolution fails or
// any answer is non-public. IP literals are already covered by isBlockedHost.
async function assertResolvesPublic(urlStr, resolver) {
  const u = new URL(urlStr);
  const host = u.hostname.replace(/^\[|\]$/g, '');
  if (net.isIP(host)) {
    if (isBlockedAddress(host)) throw new Error(`blocked non-public address: ${host}`);
    return;
  }
  const lookup = resolver || ((h) => dns.promises.lookup(h, { all: true, verbatim: true }));
  let answers;
  try {
    answers = await lookup(host);
  } catch (e) {
    throw new Error(`blocked: cannot resolve ${host} (${e.code || e.message})`);
  }
  if (!answers || !answers.length) throw new Error(`blocked: cannot resolve ${host}`);
  for (const ans of answers) {
    const addr = typeof ans === 'string' ? ans : ans.address;
    if (isBlockedAddress(addr)) {
      throw new Error(`blocked: ${host} resolves to non-public address ${addr}`);
    }
  }
}

module.exports = { isBlockedHost, isBlockedAddress, assertResolvesPublic };

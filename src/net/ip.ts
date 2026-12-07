/**
 * Structural IP classification used by the infra builder and runtime signals.
 * Reserved / non-global addresses must never enter or match the fingerprint.
 */

function ipv4ToInt(ip: string): number | null {
  const parts = ip.split('.').map(Number)
  if (parts.length !== 4 || parts.some((p) => !Number.isInteger(p) || p < 0 || p > 255)) {
    return null
  }
  return ((parts[0]! << 24) >>> 0) + (parts[1]! << 16) + (parts[2]! << 8) + parts[3]!
}

function inCidr(ipInt: number, base: string, bits: number): boolean {
  const baseInt = ipv4ToInt(base)
  if (baseInt === null || !Number.isFinite(bits) || bits < 0 || bits > 32) return false
  const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0
  return (ipInt & mask) === (baseInt & mask)
}

/** IPv4 loopback, private, link-local, CGNAT, multicast, reserved. */
const RESERVED_V4: Array<[string, number]> = [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
]

export function isReservedIp(ip: string): boolean {
  const raw = ip.trim().toLowerCase()
  if (!raw) return true
  if (raw === '::1' || raw === '0:0:0:0:0:0:0:1') return true
  if (raw.includes(':')) {
    // Treat all IPv6 uniquely-local / link-local / loopback as reserved for fingerprinting.
    if (
      raw.startsWith('fc') ||
      raw.startsWith('fd') ||
      raw.startsWith('fe8') ||
      raw.startsWith('fe9') ||
      raw.startsWith('fea') ||
      raw.startsWith('feb')
    ) {
      return true
    }
    if (raw === '::' || raw.startsWith('::ffff:127.')) return true
    // Only use IPv4 fingerprinting for now; ignore other IPv6 as non-matching by treating as reserved.
    return true
  }
  const ipInt = ipv4ToInt(raw)
  if (ipInt === null) return true
  for (const [base, bits] of RESERVED_V4) {
    if (inCidr(ipInt, base, bits)) return true
  }
  return false
}

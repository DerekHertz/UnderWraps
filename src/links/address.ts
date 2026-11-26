import { isIPv4, isIPv6 } from "node:net";

// Which IP addresses the link preview may connect to. Anything that isn't plainly a public unicast
// address is refused: private, loopback, link-local (cloud metadata lives at 169.254.169.254),
// CGNAT, multicast, documentation and reserved ranges. IPv6 is allowlisted rather than denylisted:
// only global unicast (2000::/3) passes, so IPv4-mapped (::ffff:127.0.0.1), IPv4-compatible,
// NAT64, unique-local (fc00::/7, incl. AWS's fd00:ec2::254 metadata) and link-local can't slip by.

type Range = { base: bigint; bits: number; width: 32 | 128 };

const V4_BLOCKED = [
  "0.0.0.0/8", // "this network"
  "10.0.0.0/8", // private
  "100.64.0.0/10", // CGNAT (Alibaba's metadata service is 100.100.100.200)
  "127.0.0.0/8", // loopback
  "169.254.0.0/16", // link-local, incl. cloud metadata 169.254.169.254
  "172.16.0.0/12", // private
  "192.0.0.0/24", // IETF protocol assignments
  "192.0.2.0/24", // documentation
  "192.88.99.0/24", // 6to4 relay anycast
  "192.168.0.0/16", // private
  "198.18.0.0/15", // benchmarking
  "198.51.100.0/24", // documentation
  "203.0.113.0/24", // documentation
  "224.0.0.0/4", // multicast
  "240.0.0.0/4", // reserved, incl. broadcast 255.255.255.255
].map((cidr) => range(cidr, 32));

const V6_GLOBAL_UNICAST = range("2000::/3", 128);
const V6_BLOCKED = [
  "2001::/23", // IETF protocol assignments: Teredo (embeds IPv4), benchmarking, ORCHID
  "2001:db8::/32", // documentation
  "2002::/16", // 6to4 (embeds an IPv4 address)
  "3fff::/20", // documentation
].map((cidr) => range(cidr, 128));

/** True only for a public unicast IPv4 or IPv6 address. Hostnames and junk are false. */
export function isPublicAddress(address: string): boolean {
  if (isIPv4(address)) {
    const value = v4Value(address);
    return !V4_BLOCKED.some((r) => inRange(value, r));
  }
  if (isIPv6(address) && !address.includes("%")) {
    const value = v6Value(address);
    if (value === null || !inRange(value, V6_GLOBAL_UNICAST)) return false;
    return !V6_BLOCKED.some((r) => inRange(value, r));
  }
  return false;
}

function range(cidr: string, width: 32 | 128): Range {
  const [ip, bits] = cidr.split("/");
  const base = width === 32 ? v4Value(ip) : v6Value(ip);
  if (base === null) throw new Error(`Bad range ${cidr}`);
  return { base, bits: Number(bits), width };
}

function inRange(value: bigint, { base, bits, width }: Range): boolean {
  const shift = BigInt(width - bits);
  return value >> shift === base >> shift;
}

function v4Value(address: string): bigint {
  return address
    .split(".")
    .reduce((acc, part) => (acc << BigInt(8)) | BigInt(Number(part)), BigInt(0));
}

/** The 128-bit value of an IPv6 address (`::` and a dotted IPv4 tail allowed), or null. */
function v6Value(address: string): bigint | null {
  let text = address;
  const groups: number[] = [];
  // A dotted IPv4 tail ("::ffff:127.0.0.1") is the last two groups.
  const tail = /(\d+\.\d+\.\d+\.\d+)$/.exec(text);
  let tailGroups: number[] = [];
  if (tail) {
    if (!isIPv4(tail[1])) return null;
    const v4 = Number(v4Value(tail[1]));
    tailGroups = [Math.floor(v4 / 65536), v4 % 65536];
    text = text.slice(0, -tail[1].length) + "0:0";
  }
  const halves = text.split("::");
  if (halves.length > 2) return null;
  const parse = (part: string) => (part ? part.split(":").map((g) => parseInt(g, 16)) : []);
  const head = parse(halves[0]);
  const rest = halves.length === 2 ? parse(halves[1]) : [];
  const missing = 8 - head.length - rest.length;
  if (halves.length === 1 ? missing !== 0 : missing < 1) return null;
  groups.push(...head, ...Array<number>(halves.length === 2 ? missing : 0).fill(0), ...rest);
  if (tail) groups.splice(6, 2, ...tailGroups);
  if (groups.length !== 8 || groups.some((g) => !Number.isInteger(g) || g < 0 || g > 0xffff)) {
    return null;
  }
  return groups.reduce((acc, g) => (acc << BigInt(16)) | BigInt(g), BigInt(0));
}

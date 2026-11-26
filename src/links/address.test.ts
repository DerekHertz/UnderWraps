import { describe, expect, it } from "vitest";
import { isPublicAddress } from "./address";

describe("isPublicAddress", () => {
  it.each([
    "0.0.0.0",
    "10.0.0.1",
    "10.255.255.255",
    "100.64.0.1", // CGNAT
    "100.100.100.200", // Alibaba metadata
    "127.0.0.1",
    "127.8.9.10",
    "169.254.169.254", // AWS/GCP/Azure metadata
    "172.16.0.1",
    "172.31.255.255",
    "192.0.0.170",
    "192.0.2.1",
    "192.168.1.1",
    "198.18.0.1",
    "198.51.100.7",
    "203.0.113.9",
    "224.0.0.251", // multicast
    "239.255.255.250",
    "240.0.0.1",
    "255.255.255.255",
  ])("refuses IPv4 %s", (ip) => {
    expect(isPublicAddress(ip)).toBe(false);
  });

  it.each([
    "::",
    "::1",
    "::ffff:127.0.0.1", // IPv4-mapped loopback
    "::ffff:7f00:1", // the same, in hex
    "::ffff:10.0.0.1",
    "::ffff:169.254.169.254",
    "::ffff:8.8.8.8", // mapped, even when the IPv4 is public
    "::127.0.0.1", // IPv4-compatible
    "64:ff9b::a9fe:a9fe", // NAT64 of 169.254.169.254
    "fe80::1", // link-local
    "fc00::1", // unique local
    "fd00:ec2::254", // AWS IPv6 metadata
    "ff02::1", // multicast
    "2001::1", // Teredo
    "2001:db8::1", // documentation
    "2002:7f00:1::1", // 6to4 of 127.0.0.1
    "fe80::1%eth0", // zone id
  ])("refuses IPv6 %s", (ip) => {
    expect(isPublicAddress(ip)).toBe(false);
  });

  it.each([
    "8.8.8.8",
    "93.184.215.14",
    "172.32.0.1",
    "100.128.0.1",
    "2606:4700::1111",
    "2a00:1450::1",
  ])("allows public %s", (ip) => {
    expect(isPublicAddress(ip)).toBe(true);
  });

  it.each(["localhost", "example.com", "", "1.2.3", "::ffff:999.0.0.1", "[::1]"])(
    "refuses non-addresses %j",
    (value) => {
      expect(isPublicAddress(value)).toBe(false);
    },
  );
});

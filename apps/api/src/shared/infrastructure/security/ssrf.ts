import { lookup } from "dns";
import { BlockList, isIP } from "net";

import type { LookupAddress } from "dns";
import type { LookupFunction } from "net";

const INSIDE_IPV4: [network: string, bits: number][] = [
  ["0.0.0.0", 8], // this host
  ["10.0.0.0", 8], // private
  ["100.64.0.0", 10], // CGNAT
  ["127.0.0.0", 8], // loopback
  ["169.254.0.0", 16], // link-local, with the metadata of cloud providers
  ["172.16.0.0", 12], // private
  ["192.168.0.0", 16], // private
  ["224.0.0.0", 3], // multicast and reserved
];
const INSIDE_IPV6: [network: string, bits: number][] = [
  ["::", 96], // unspecified, loopback and the old form of IPv4
  ["2002::", 16], // 6to4, which wraps an IPv4
  ["fc00::", 7], // private
  ["fe80::", 10], // link-local
  ["ff00::", 8], // multicast
];

/** It also takes an IPv4 written as `::ffff:a.b.c.d` for what it is. */
const inside = new BlockList();
for (const [network, bits] of INSIDE_IPV4) {
  inside.addSubnet(network, bits, "ipv4");
  // NAT64: the public ones are how a server with only IPv6 reaches IPv4.
  inside.addSubnet(`64:ff9b::${network}`, 96 + bits, "ipv6");
}
for (const [network, bits] of INSIDE_IPV6) inside.addSubnet(network, bits, "ipv6");

const isPublicAddress = (address: string): boolean => {
  const version = isIP(address);
  return version !== 0 && !inside.check(address, version === 6 ? "ipv6" : "ipv4");
};

/**
 * What can be told without asking what a name means. That is `lookupPublic`'s:
 * to call an address somebody else wrote, use `safeFetch`, which does both.
 */
const assertPublicUrl = (raw: string): URL => {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error("Invalid URL");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error("Only http(s) URLs are allowed");
  }
  const host = url.hostname.replace(/^\[|\]$/g, "");
  const isLocal = /(^|\.)localhost\.?$/.test(host);
  if (isLocal || (isIP(host) && !isPublicAddress(host))) {
    throw new Error("URL points to a non-public address");
  }
  return url;
};

const isLiterallyPublicUrl = (raw: string): boolean => {
  try {
    assertPublicUrl(raw);
    return true;
  } catch {
    return false;
  }
};

/**
 * For a connection to resolve its own name with. It has to be the one that
 * connects who checks: between a check and a later connection, whoever controls
 * the name can change what it means (DNS rebinding). It is not called for an
 * address that is already an IP.
 */
const lookupPublic: LookupFunction = (host, options, done) => {
  lookup(host, { ...options, all: true }, (err, found: LookupAddress[]) => {
    if (err || found.length === 0) return done(new Error("Could not resolve URL host"), "");
    if (!found.every(({ address }) => isPublicAddress(address))) {
      return done(new Error("URL resolves to a non-public address"), "");
    }
    if (options.all) return done(null, found);
    done(null, found[0]!.address, found[0]!.family);
  });
};

export { assertPublicUrl, isLiterallyPublicUrl, lookupPublic };

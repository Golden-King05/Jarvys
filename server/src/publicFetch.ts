// Fetching a user-supplied URL from the server must never reach the server
// itself or its private network. The address is checked inside the
// connection's own DNS lookup, so a name can't resolve to something else
// between the check and the connect.
import dns from "node:dns";
import http from "node:http";
import https from "node:https";
import net from "node:net";

const BLOCKED_MESSAGE = "that address isn't on the public internet";

const privateV4 = new net.BlockList();
for (const [address, prefix] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
] as const) {
  privateV4.addSubnet(address, prefix, "ipv4");
}

// Only global unicast is allowed for IPv6, minus the ranges that wrap other addresses.
const globalV6 = new net.BlockList();
globalV6.addSubnet("2000::", 3, "ipv6");
const specialV6 = new net.BlockList();
specialV6.addSubnet("2001::", 32, "ipv6");
specialV6.addSubnet("2001:db8::", 32, "ipv6");
specialV6.addSubnet("2002::", 16, "ipv6");

export function isPublicAddress(address: string): boolean {
  const family = net.isIP(address);
  if (family === 4) return !privateV4.check(address, "ipv4");
  if (family === 6) return globalV6.check(address, "ipv6") && !specialV6.check(address, "ipv6");
  return false;
}

const publicOnlyLookup: net.LookupFunction = (hostname, options, callback) => {
  dns.lookup(hostname, { ...options, all: true }, (err, addresses) => {
    if (err) return callback(err, "", 0);
    if (!addresses.every((a) => isPublicAddress(a.address))) return callback(new Error(BLOCKED_MESSAGE), "", 0);
    if (options.all) return callback(null, addresses);
    callback(null, addresses[0].address, addresses[0].family);
  });
};

interface PageResponse {
  status: number;
  location?: string;
  text: string;
}

function requestOnce(url: URL, userAgent: string, signal: AbortSignal, maxBytes: number): Promise<PageResponse> {
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    return Promise.reject(new Error("only http and https links work"));
  }
  // A literal IP skips DNS lookup, so it has to be checked here.
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (net.isIP(host) && !isPublicAddress(host)) return Promise.reject(new Error(BLOCKED_MESSAGE));

  return new Promise((resolve, reject) => {
    const client = url.protocol === "https:" ? https : http;
    const req = client.request(
      url,
      {
        agent: false,
        lookup: publicOnlyLookup,
        signal,
        headers: { "User-Agent": userAgent, "Accept-Encoding": "identity" },
      },
      (res) => {
        const chunks: Buffer[] = [];
        let size = 0;
        const done = () =>
          resolve({
            status: res.statusCode ?? 0,
            location: res.headers.location,
            text: Buffer.concat(chunks).toString("utf8"),
          });
        res.on("data", (chunk: Buffer) => {
          chunks.push(chunk);
          size += chunk.length;
          if (size >= maxBytes) {
            done();
            req.destroy();
          }
        });
        res.on("end", done);
        res.on("error", reject);
      }
    );
    req.on("error", reject);
    req.end();
  });
}

export async function fetchPublicPage(
  url: string,
  userAgent: string,
  { timeoutMs = 10_000, maxBytes = 1_000_000, maxRedirects = 5 } = {}
): Promise<{ status: number; text: string }> {
  const signal = AbortSignal.timeout(timeoutMs);
  let current = new URL(url);
  for (let hop = 0; hop <= maxRedirects; hop++) {
    const res = await requestOnce(current, userAgent, signal, maxBytes);
    if (res.status < 300 || res.status >= 400 || !res.location) return res;
    current = new URL(res.location, current);
  }
  throw new Error("too many redirects");
}

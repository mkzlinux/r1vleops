import dns from "node:dns";
import { afterEach, describe, expect, test, vi } from "vitest";
import { ProbeBlocked, scanSite, SiteNotFound } from "@/server/siteProbe";

type LookupCb = (err: NodeJS.ErrnoException | null, addresses: dns.LookupAddress[]) => void;

function resolveTo(...addresses: string[]) {
  vi.spyOn(dns, "lookup").mockImplementation(((_host: string, _opts: unknown, cb: LookupCb) => {
    cb(null, addresses.map((address) => ({ address, family: address.includes(":") ? 6 : 4 })));
  }) as unknown as typeof dns.lookup);
  // Email lookups are irrelevant here; keep them offline.
  vi.spyOn(dns.promises, "resolveTxt").mockResolvedValue([]);
  vi.spyOn(dns.promises, "resolveMx").mockResolvedValue([]);
}

afterEach(() => vi.restoreAllMocks());

describe("scanSite refuses to reach private networks", () => {
  test.each([["10.0.0.7"], ["169.254.169.254"], ["127.0.0.1"], ["::1"], ["fd00::1"]])("a name resolving to %s is blocked", async (ip) => {
    resolveTo(ip);
    await expect(scanSite("internal.example-corp.com")).rejects.toBeInstanceOf(ProbeBlocked);
  });

  test("a name that doesn't exist is reported as not found, not graded", async () => {
    vi.spyOn(dns, "lookup").mockImplementation(((_h: string, _o: unknown, cb: LookupCb) => {
      cb(Object.assign(new Error("getaddrinfo ENOTFOUND"), { code: "ENOTFOUND" }), []);
    }) as unknown as typeof dns.lookup);
    vi.spyOn(dns.promises, "resolveTxt").mockResolvedValue([]);
    vi.spyOn(dns.promises, "resolveMx").mockResolvedValue([]);
    await expect(scanSite("no-such-site-r1vle.com")).rejects.toBeInstanceOf(SiteNotFound);
  });

  test("one private address among public ones is enough to block (rebinding)", async () => {
    resolveTo("140.82.112.3", "192.168.1.10");
    await expect(scanSite("mixed.example-corp.com")).rejects.toBeInstanceOf(ProbeBlocked);
  });
});

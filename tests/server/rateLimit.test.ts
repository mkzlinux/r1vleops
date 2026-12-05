import { describe, expect, it } from "vitest";
import { hitRateLimit, ipRateKey } from "@/server/rateLimit";
import { sqliteClient } from "./helpers";

describe("rate limit", () => {
  it("allows up to the limit per window, then blocks, then resets next window", async () => {
    const sql = sqliteClient();
    const at = (iso: string) => new Date(iso);
    const opts = { limit: 3, windowMs: 60_000 };
    const results = [];
    for (let i = 0; i < 4; i += 1) results.push(await hitRateLimit(sql, "order:1.2.3.4", opts, at("2026-11-26T10:00:10Z")));
    expect(results).toEqual([true, true, true, false]);
    expect(await hitRateLimit(sql, "order:5.6.7.8", opts, at("2026-11-26T10:00:20Z"))).toBe(true);
    expect(await hitRateLimit(sql, "order:1.2.3.4", opts, at("2026-11-26T10:01:05Z"))).toBe(true);
  });
});

describe("ipRateKey (IPv6 /64 collapse)", () => {
  it("leaves IPv4 and unknown untouched", () => {
    expect(ipRateKey("1.2.3.4")).toBe("1.2.3.4");
    expect(ipRateKey("unknown")).toBe("unknown");
  });

  it("collapses a full IPv6 address to its /64 prefix", () => {
    expect(ipRateKey("2001:db8:1234:5678:aaaa:bbbb:cccc:dddd")).toBe("2001:db8:1234:5678::/64");
  });

  it("maps every address in one /64 to the same bucket (rotation can't reset the limit)", () => {
    const a = ipRateKey("2001:db8:1234:5678:1:2:3:4");
    const b = ipRateKey("2001:db8:1234:5678:ffff:ffff:ffff:ffff");
    expect(a).toBe(b);
    expect(a).toBe("2001:db8:1234:5678::/64");
  });

  it("expands :: compression before taking the prefix", () => {
    expect(ipRateKey("2001:db8::1")).toBe("2001:db8:0:0::/64");
    expect(ipRateKey("::1")).toBe("0:0:0:0::/64");
    expect(ipRateKey("fe80::1%eth0")).toBe("fe80:0:0:0::/64"); // zone id stripped
  });

  it("returns an unparseable value as-is rather than widening the bucket", () => {
    expect(ipRateKey("2001:db8:::::::::::bad")).toBe("2001:db8:::::::::::bad");
  });
});

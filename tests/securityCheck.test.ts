import { describe, expect, test } from "vitest";
import {
  analyzeCookies,
  analyzeEmail,
  analyzeHeaders,
  analyzeHttpRedirect,
  analyzeSecurityTxt,
  analyzeTls,
  emailDomain,
  grade,
  isPublicIp,
  normalizeTarget,
  type Check,
} from "@/lib/securityCheck";

const byId = (checks: readonly Check[], id: string): Check => {
  const c = checks.find((x) => x.id === id);
  if (!c) throw new Error(`missing check ${id}`);
  return c;
};

describe("normalizeTarget", () => {
  test("accepts bare domains and full URLs, returning the lowercase host", () => {
    expect(normalizeTarget("Example.co.zw")).toEqual({ ok: true, host: "example.co.zw" });
    expect(normalizeTarget(" https://www.Example.com/path?q=1 ")).toEqual({ ok: true, host: "www.example.com" });
    expect(normalizeTarget("http://example.com.")).toEqual({ ok: true, host: "example.com" });
  });

  test("converts international domain names to their ASCII form", () => {
    expect(normalizeTarget("bücher.de")).toEqual({ ok: true, host: "xn--bcher-kva.de" });
  });

  test("rejects IP addresses, internal names and custom ports", () => {
    for (const bad of ["127.0.0.1", "http://10.0.0.5", "[::1]", "localhost", "intranet", "printer.local", "db.internal", "router.lan", "example.com:8080", "user:pass@example.com", ""]) {
      expect(normalizeTarget(bad).ok, bad).toBe(false);
    }
  });

  test("rejects malformed and oversized names", () => {
    expect(normalizeTarget("exa mple.com").ok).toBe(false);
    expect(normalizeTarget(`${"a".repeat(64)}.com`).ok).toBe(false);
    expect(normalizeTarget(`${"a.".repeat(130)}com`).ok).toBe(false);
  });
});

describe("isPublicIp", () => {
  test("allows ordinary public addresses", () => {
    for (const ip of ["8.8.8.8", "41.191.232.10", "2606:4700:4700::1111", "2a00:1450:4001:80b::200e"]) expect(isPublicIp(ip), ip).toBe(true);
  });

  test("blocks private, loopback, link-local, metadata and reserved ranges", () => {
    for (const ip of [
      "10.1.2.3", "172.16.0.1", "172.31.255.255", "192.168.1.1", "127.0.0.1", "0.0.0.0", "169.254.169.254",
      "100.64.0.1", "192.0.2.1", "198.18.0.1", "224.0.0.1", "255.255.255.255",
      "::1", "::", "fe80::1", "fc00::1", "fd12:3456::1", "ff02::1", "::ffff:10.0.0.1", "::ffff:127.0.0.1",
      "2001:db8::1", "64:ff9b::a00:1", "2002:a00:1::1", "not-an-ip",
    ]) expect(isPublicIp(ip), ip).toBe(false);
  });
});

describe("emailDomain", () => {
  test("checks mail records on the domain, not the www host", () => {
    expect(emailDomain("www.example.co.zw")).toBe("example.co.zw");
    expect(emailDomain("shop.example.com")).toBe("shop.example.com");
  });
});

describe("analyzeHeaders", () => {
  const strong = {
    "strict-transport-security": "max-age=63072000; includeSubDomains",
    "content-security-policy": "default-src 'self'; frame-ancestors 'none'",
    "x-content-type-options": "nosniff",
    "referrer-policy": "strict-origin-when-cross-origin",
    "permissions-policy": "camera=()",
    server: "cloudflare",
  };

  test("a well-configured site passes every header check", () => {
    const checks = analyzeHeaders(strong);
    expect(checks.filter((c) => c.status !== "pass")).toEqual([]);
  });

  test("missing protections fail with a fix", () => {
    const checks = analyzeHeaders({});
    for (const id of ["hsts", "csp", "framing", "nosniff"]) {
      expect(byId(checks, id).status, id).toBe("fail");
      expect(byId(checks, id).fix, id).toBeTruthy();
    }
    expect(byId(checks, "referrer").status).toBe("warn");
  });

  test("a short HSTS lifetime is a warning", () => {
    expect(byId(analyzeHeaders({ ...strong, "strict-transport-security": "max-age=3600" }), "hsts").status).toBe("warn");
  });

  test("X-Frame-Options alone protects against framing", () => {
    expect(byId(analyzeHeaders({ "x-frame-options": "SAMEORIGIN" }), "framing").status).toBe("pass");
  });

  test("software versions in headers are flagged", () => {
    expect(byId(analyzeHeaders({ ...strong, server: "Apache/2.4.41 (Ubuntu)" }), "disclosure").status).toBe("warn");
    expect(byId(analyzeHeaders({ ...strong, "x-powered-by": "PHP/7.4.3" }), "disclosure").status).toBe("warn");
  });
});

describe("analyzeTls", () => {
  const now = new Date("2026-12-04T00:00:00Z");

  test("a trusted certificate with time left passes", () => {
    const c = analyzeTls({ reachable: true, authorized: true, protocol: "TLSv1.3", validTo: "2027-03-01T00:00:00Z" }, now);
    expect(byId(c, "https").status).toBe("pass");
    expect(byId(c, "certificate").status).toBe("pass");
  });

  test("a certificate expiring within 14 days warns", () => {
    expect(byId(analyzeTls({ reachable: true, authorized: true, protocol: "TLSv1.3", validTo: "2026-12-10T00:00:00Z" }, now), "certificate").status).toBe("warn");
  });

  test("an untrusted certificate or old protocol fails", () => {
    expect(byId(analyzeTls({ reachable: true, authorized: false, protocol: "TLSv1.3", validTo: "2027-03-01T00:00:00Z", error: "CERT_HAS_EXPIRED" }, now), "certificate").status).toBe("fail");
    expect(byId(analyzeTls({ reachable: true, authorized: true, protocol: "TLSv1", validTo: "2027-03-01T00:00:00Z" }, now), "https").status).toBe("fail");
  });

  test("no HTTPS at all fails", () => {
    expect(byId(analyzeTls({ reachable: false }, now), "https").status).toBe("fail");
  });
});

describe("analyzeHttpRedirect", () => {
  test("plain HTTP that redirects to HTTPS passes", () => {
    expect(analyzeHttpRedirect({ status: 301, location: "https://example.com/" }).status).toBe("pass");
  });

  test("plain HTTP served without redirect fails", () => {
    expect(analyzeHttpRedirect({ status: 200 }).status).toBe("fail");
    expect(analyzeHttpRedirect({ status: 302, location: "http://example.com/home" }).status).toBe("fail");
  });

  test("port 80 closed is fine", () => {
    expect(analyzeHttpRedirect(null).status).toBe("pass");
  });
});

describe("analyzeCookies", () => {
  test("cookies without Secure warn", () => {
    expect(analyzeCookies(["sid=1; Path=/; HttpOnly"]).status).toBe("warn");
  });

  test("secure cookies or none pass", () => {
    expect(analyzeCookies(["sid=1; Path=/; Secure; HttpOnly; SameSite=Lax"]).status).toBe("pass");
    expect(analyzeCookies([]).status).toBe("pass");
  });
});

describe("analyzeEmail", () => {
  test("strict SPF and an enforcing DMARC pass", () => {
    const c = analyzeEmail({ txt: ["v=spf1 include:_spf.google.com -all"], dmarc: ["v=DMARC1; p=reject; rua=mailto:d@example.com"], mx: 1 });
    expect(byId(c, "spf").status).toBe("pass");
    expect(byId(c, "dmarc").status).toBe("pass");
  });

  test("missing records fail; a monitoring-only DMARC warns", () => {
    const c = analyzeEmail({ txt: ["google-site-verification=abc"], dmarc: ["v=DMARC1; p=none"], mx: 1 });
    expect(byId(c, "spf").status).toBe("fail");
    expect(byId(c, "dmarc").status).toBe("warn");
    expect(byId(analyzeEmail({ txt: [], dmarc: [], mx: 0 }), "dmarc").status).toBe("fail");
  });

  test("a failed DNS lookup is reported as unknown, not as missing records", () => {
    const c = analyzeEmail({ txt: [], dmarc: [], mx: 0, failed: true });
    expect(c.every((x) => x.status === "info")).toBe(true);
    expect(grade(c).score).toBe(0);
    expect(byId(c, "email-dns").detail).toMatch(/couldn't/i);
  });

  test("a permissive SPF fails and a duplicated one warns", () => {
    expect(byId(analyzeEmail({ txt: ["v=spf1 +all"], dmarc: ["v=DMARC1; p=reject"], mx: 1 }), "spf").status).toBe("fail");
    expect(byId(analyzeEmail({ txt: ["v=spf1 -all", "v=spf1 ~all"], dmarc: ["v=DMARC1; p=reject"], mx: 1 }), "spf").status).toBe("warn");
  });
});

describe("analyzeSecurityTxt", () => {
  test("a published contact passes, absence warns", () => {
    expect(analyzeSecurityTxt(true).status).toBe("pass");
    expect(analyzeSecurityTxt(false).status).toBe("warn");
  });
});

describe("grade", () => {
  let n = 0;
  const mk = (status: Check["status"], weight = 1): Check => ({ id: `c${n++}`, group: "connection", title: "", status, detail: "", weight });

  test("all passing scores 100 and grade A", () => {
    expect(grade([mk("pass"), mk("pass", 3)])).toEqual({ score: 100, letter: "A" });
  });

  test("warnings count half, failures nothing, info is ignored", () => {
    expect(grade([mk("pass"), mk("warn"), mk("fail"), mk("info", 5)]).score).toBe(50);
  });

  test("grades step down with the score", () => {
    expect(grade([mk("fail")])).toEqual({ score: 0, letter: "F" });
    expect(grade([mk("pass", 8), mk("fail", 2)]).letter).toBe("B");
  });
});

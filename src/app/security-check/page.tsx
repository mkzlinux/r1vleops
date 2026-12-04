import "@/components/site/site.css";
import "@/components/about/about.css";
import "@/components/scan/scan.css";
import { ScanForm } from "@/components/scan/ScanForm";
import { SiteFooter, SiteNav, WhatsAppFab } from "@/components/site/SiteChrome";

export const metadata = {
  title: "Free website security check",
  description: "Grade your website's security in ten seconds: HTTPS, certificate, browser protections and email spoofing defences. Free, passive, no sign-up.",
  alternates: { canonical: "/security-check" },
};

const WHAT = [
  { t: "Connection", d: "HTTPS, certificate trust and expiry, HSTS, and whether plain HTTP redirects." },
  { t: "Browser protections", d: "Content Security Policy, clickjacking, MIME sniffing, referrer and cookie flags." },
  { t: "Email spoofing", d: "SPF and DMARC: can someone send email that looks like it came from you?" },
  { t: "Disclosure", d: "Software versions your server announces, and whether researchers can reach you." },
];

export default function SecurityCheckPage() {
  return (
    <>
      <SiteNav />
      <main className="sc-page">
        <section className="ab-hero sc-hero">
          <div className="wrap">
            <span className="ab-eyebrow">Free tool</span>
            <h1>How exposed is <span className="accent">your website?</span></h1>
            <p className="ab-lede">Type your address and get a grade in seconds, with plain-language fixes for everything we find.</p>
            <ScanForm />
          </div>
        </section>

        <section className="sc-what">
          <div className="wrap">
            <p className="ab-kicker">What we check</p>
            <ol>
              {WHAT.map((w, i) => (
                <li key={w.t}>
                  <span className="mono">0{i + 1}</span>
                  <h3>{w.t}</h3>
                  <p>{w.d}</p>
                </li>
              ))}
            </ol>
            <p className="sc-fine">
              The check is passive: it loads your home page and one public file, and reads your public DNS records, the same as any visitor or mail server.
              It never logs in, submits forms or tries to break anything. We don&apos;t store the results.
            </p>
          </div>
        </section>
      </main>
      <SiteFooter />
      <WhatsAppFab />
    </>
  );
}

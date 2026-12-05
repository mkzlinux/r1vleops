<!-- /founder:pricing-strategy · 2026-12-05 · input: R1VLE studio (security, software, creative), ZW and international USD price lists, 50% deposit, public prices; is current pricing right and how to structure tiers, retainers, launch vs scale -->

# R1VLE pricing strategy

Assumption: R1VLE is a small team delivering from Zimbabwe, so labour is the main cost for both price lists.
Assumption: the fixed monthly costs (tools, hosting, data, transport) are about $1,000. Replace with the real figure.
Assumption: the goal is more recurring revenue, not more one-off projects.

## Verdict on the current pricing

Three parts are wrong today.

1. **Zimbabwe creative prices undercut the brand.** Logo design costs $20 in Zimbabwe and $243 internationally. A Harare vendor lists a logo package at $150 ([liver-digital](https://liver-digital.pages.dev/pricing), checked 2026-12-05). A $20 logo reads as a side hustle, not a company with three departments. Move the Zimbabwe logo to $120, and set a $25 floor on single designs (flyer, post, card), because price is the first signal of size.
2. **Managed Monitoring is priced against nothing.** It costs $484 a month internationally. Sucuri sells per-site protection at $199.99 to $499.99 a **year** ([Capterra](https://www.capterra.com/p/141158/Sucuri-Website-Security/pricing/)). An international buyer will compare, so rebuild it as the retainer tiers below, which sell people, not alerts.
3. **Precise prices are the right tactic, but these three cancel each other out.** The odd numbers are deliberate. Buyers read a precise price as lower and better calculated, and push back less on it (Thomas, Simon and Kadiyali, Marketing Science, 2010; Janiszewski and Uy, Psychological Science, 2008). The problem is that $1,482, $1,471 and $1,463 are three very different services within $19 of each other, which reads as a currency conversion. Keep precise prices for Security and Intelligence, where buyers reason about risk and cost. Spread them so each reflects its scope, and print the working next to each one, for example "$1,482: 7 days, 2 testers, OWASP Top 10, retest included". Creative is a feeling-led purchase, where round prices fit better (Wadhwa and Zhang, Journal of Consumer Research, 2015), so $1,450 there is fine.

Everything else holds. Keep the regional split, the public prices, the 50% deposit and the fixed-price projects.

## 1. Pricing model analysis

| Model | Fit score | Pros | Cons |
|-------|-----------|------|------|
| Flat subscription (retainer) | 5 | Predictable revenue; fits ongoing security care | Needs clear limits or it becomes unlimited work |
| Usage-based | 2 | Fair for AI agents (messages, documents) | Bills feel unpredictable to SMEs paying in USD |
| Per-seat | 1 | Simple | Clients buy outcomes, not logins |
| Freemium | 4 | The free security check already does this | Costs support time if it isn't gated |
| Credits | 3 | Works for creative (10 designs a month) | Unused credits cause disputes |
| One-time purchase (fixed project) | 4 | Current model; clear scope; the deposit funds the work | Revenue resets to zero every month |

**Recommendation:** keep fixed-price projects, and add flat monthly security retainers on top, with the free security check as the entry point. Projects bring clients in, retainers keep them, and security is the department where the need never ends.

## 2. Tier design (security retainers)

Annual billing gives two months free (17% off).

### Watch (starter)
- **Price:** Zimbabwe $49/mo or $490/yr. International $149/mo or $1,490/yr.
- **Includes:**
  - Automated weekly scan of 1 site (the security check, scheduled)
  - Uptime alerts by WhatsApp, checked every 5 minutes
  - One-time SPF and DMARC setup
  - Monthly 1-page grade report
  - Email support with a 2 business day response
- **Upgrade trigger:** the first finding they can't fix themselves, or a second site.

### Guard (growth, the target tier)
- **Price:** Zimbabwe $149/mo or $1,490/yr. International $449/mo or $4,490/yr.
- **Includes everything in Watch, plus:**
  - Up to 3 sites
  - 2 hours of fixes a month (headers, plugins, certificates)
  - One Web Security Audit a year (worth $344 in Zimbabwe, $1,490 internationally)
  - Monthly human review and a patch advisory call
  - Incident line with a 4 hour response
- **Upgrade trigger:** a regulator, bank or enterprise customer asks for a pentest report, or they run more than 3 systems.

### Shield (scale, sales-led)
- **Price:** Zimbabwe $449/mo or $4,490/yr. International $1,450/mo or $14,500/yr.
- **Includes everything in Guard, plus:**
  - Up to 10 sites or apps
  - One full Penetration Test a year, with a retest
  - 8 hours of fixes a month
  - Incident line with a 1 hour response, 24/7
  - Quarterly executive briefing for the board or owner
  - A named security lead
- **Sales:** sold on a call, not online, because scope varies.

Projects stay on the current list, with one change: retainer clients get 10% off any project, because it turns a one-off buyer into a retainer.

## 3. Competitive pricing context

All checked 2026-12-05. Several are third-party listings that may be older than the date checked.

| Competitor | Price | What's included | Where R1VLE sits |
|---|---|---|---|
| [Sucuri](https://www.capterra.com/p/141158/Sucuri-Website-Security/pricing/) | $199.99 to $499.99 per site per year | Firewall, malware removal, monitoring | Above. Watch is software plus a human, and Guard includes a yearly audit. |
| [Affordable Pentesting](https://capterra.com/p/10056849/Affordable-Pentesting) | $1,600/yr per web app, 4 tests | Continuous testing package | Between. The international Pentest from $2,450 and Shield sit above it, with a human-led report. |
| [Astra pentest cost guide](https://www.getastra.com/blog/penetration-testing/cost/) | $5,000 to $50,000 per web app test | Typical market range for one test | Below. The international Pentest from $2,450 is the low-cost entry, priced per scope. |
| [Fanadoh (Harare)](https://fanadoh.com/?p=3801) | $300 to $500 for a 5-page site (2022 article) | Local web design packages | Business Website: move the Zimbabwe price from $278 to $450, just under the top of the local range, because R1VLE adds SEO, hosting setup and support. |
| [Zimhero (listing)](https://www.whtop.com/plans/zimhero.com/120996) | $250 for 1 to 5 pages | Static responsive site | Above. A budget comparison, not R1VLE's market. |

## 4. Unit economics check

Estimate: team cost of $15/hour, the low end of the $15 to $35/hr rates Harare freelancers list on [Upwork](https://www.upwork.com/hire/graphic-designers/zw/). The same cost applies to both price lists, which is the advantage of the international list.

| Tier | Monthly hours (estimate) | Cost per client per month | Zimbabwe margin | International margin |
|---|---|---|---|---|
| Watch | 0.5 h review + $2 tooling | $7.50 + $2 = $9.50 | ($49 − $9.50) / $49 = 81% | ($149 − $9.50) / $149 = 94% |
| Guard | 1 h review + 2 h fixes + 1 h audit spread over the year = 4 h, + $5 tooling | $60 + $5 = $65 | 56% | 86% |
| Shield | 8 h fixes + 3.3 h pentest spread over the year + 2 h briefings = 13.3 h, + $10 tooling | $200 + $10 = $210 | 53% | 86% |

Break-even on the assumed $1,000/mo fixed costs. Contribution is price minus cost.

- **Zimbabwe:** 26 Watch ($39.50 each), or 12 Guard ($84), or 5 Shield ($239).
- **International:** 8 Watch ($139.50), or 3 Guard ($384), or 1 Shield ($1,240).

Target blended ARPU, at a 50% Watch, 35% Guard and 15% Shield mix:
- **Zimbabwe:** 0.5 × 49 + 0.35 × 149 + 0.15 × 449 = **$144/mo**
- **International:** 0.5 × 149 + 0.35 × 449 + 0.15 × 1,450 = **$449/mo**

For the same 4 hours, one international Guard client brings 3 times the revenue of a Zimbabwe Guard client and 4.6 times the contribution ($384 against $84). International sales come first.

## 5. Pricing psychology

- **Anchor:** list Shield first on the page, as "from $1,450/mo". Guard at $449 then reads as reasonable, because the eye compares it to Shield, not to zero.
- **Decoy:** Watch exists to make Guard obvious. Guard costs $100 more a month in Zimbabwe but includes an audit worth $344, so it pays for itself in 3.4 months. Say that on the page in those words.
- **Annual framing:** write "2 months free" next to the annual price, not "17% off", because months are easier to picture than a percentage.

## 6. Launch pricing vs. scale pricing

- **Launch price (first 90 days):** a "Founding client" Guard at $99/mo in Zimbabwe ($299 internationally), limited to the first 10 clients and locked for 12 months. In return, each client gives a written review and permission to publish their before-and-after grade. Price is not the bottleneck for R1VLE; proof is.
- **Grandfathering:** founding clients keep their rate for 12 months. Then they move to list price minus 10% for as long as they stay, with 60 days' written notice.
- **Price increases:** raise list prices 15% when any one of these happens:
  - All 10 founding slots are filled.
  - More than 50% of quotes close, measured over 20 quotes.
  - More than 25% of Watch clients upgrade to Guard within 6 months.
  - Team hours on retainers pass 70% of capacity.

Announce each increase 30 days ahead on WhatsApp, because a notice period also works as a deadline that pulls in fence-sitters.

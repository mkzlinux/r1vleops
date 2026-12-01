# R1VLE handoff (for the next session)

Branch: `claude/relaxed-tesla-2zdo8e` (deployed to Vercel production by hand, project `r1vleops`).
Live: https://r1vleops.vercel.app. Ops dashboard: `/ops` (password + optional 2FA in `/ops/settings`).

## Done

- Site: pricing with Zimbabwe/international prices by visitor location, bucket, negotiation tickets, custom requests, invoices with tracking codes, client order history, About page (products: ZiFarmChain, Fasta), sticky nav with phone menu.
- Payments: **Paynow live** (EcoCash/OneMoney/InnBucks; cards need Paynow merchant verification). Background checker: Cloudflare Worker `r1vleops-payment-sweeper`. **USDC paused** (code kept; only on with `USDC_PAYMENTS=on`).
- Legal: `/legal` Terms, Privacy, NDA and Authorization to Test (signable online, stored in D1 `agreements`), Terms checkbox enforced at checkout.
- Security: CSP and headers, rate limits, same-origin checks, ops 2FA (TOTP).
- WhatsApp (Meta Cloud API) built but **off until env vars exist** (see README, "WhatsApp alerts" sections):
  - stage 1 operator alerts (`OPS_WHATSAPP_TO`, template `r1vle_ops_alert`)
  - stage 2 client updates for opted-in clients (`WHATSAPP_CLIENT_UPDATES=on` after templates approved)
  - webhook `/api/whatsapp/webhook` (`WHATSAPP_VERIFY_TOKEN`, `WHATSAPP_APP_SECRET`) and Ops inbox `/ops/whatsapp` (D1 `wa_messages`)
- Catalogue images: `public/catalog/<service-id>.jpg` (no prices; footer says r1vle.co.zw, regenerate after the domain change).

## In progress / next steps

1. **Domain**: owner is buying `r1vle.studio` on Vercel (renews ~$45/yr). Then: add to project as primary, redirect `www.r1vle.studio`, `r1vle.co.zw`, `www.r1vle.co.zw` (and `r1vle.com` if bought) to it; set `SITE_URL` and `NEXT_PUBLIC_SITE_URL` to `https://r1vle.studio`; update `SITE_ORIGINS` in `src/app/api/ops/login/route.ts`; regenerate catalogue images. `r1vle.co.zw` nameservers point at Vercel but Vercel had not activated the zone (needed a Refresh in the dashboard).
2. **Email**: Proton Mail Plus account created by the owner. After the domain is bought: add `r1vle.studio` in Proton, add its TXT/MX/SPF/DKIM/DMARC records in Vercel DNS, create hello@, security@, billing@. Then replace `r1vle@pm.me` (`COMPANY.email` in `src/lib/catalog.ts`; legal docs: bump their versions).
3. **WhatsApp**: Meta app setup by the owner; possibly a US virtual number (Twilio) as the business sender. Owner is adding Meta's WhatsApp Business MCP connector in claude.ai so templates can be submitted from a session. Submit the 5 templates in README, then the owner sets the env vars in Vercel; redeploy and test from `/ops/settings`.
4. **Paynow verification** needs company documents (owner locating them / may register via ZimConnect).
5. Waiting on owner: Fasta details/link, confirm "Harare" wording, AI assistant (needs Anthropic API key).

## Conventions

- Tests: `npx vitest run` (165 passing), typecheck `npx tsc --noEmit`.
- Never put secrets in chat or code; the owner adds them in Vercel env vars.
- Commit messages end with the Claude-Session line; deploy with the Vercel MCP `create_deployment` (gitSource ref = branch, sha = HEAD).

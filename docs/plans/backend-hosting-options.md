# Putting the backend online for testers: options (plan only)

Status: **decided 2026-12-21 (D-04): an Azure for Students VM with a free student domain,
Cloudflare DNS and Docker Compose, for a short test, then the resource group is deleted (a student
credit VM, option B's last row). Tunnels (C1 to C3) and Oracle are not used. The deployment plan is
[deploy-azure.md](deploy-azure.md).** The comparison below is kept as the record of the choice. Written 2026-12-21 during
A1.00. Vendor facts come from web searches on 2026-12-21, mostly secondary sources that do not
always agree; each one is marked "verify" and must be checked on the vendor's own pricing page
before any account is created. No account, tool or file outside the repository was created.

## 1. What has to run

From system_design §3, §10, §16 and `compose.yaml`:

| Part | Need |
|---|---|
| API | FastAPI on Uvicorn, REST and the `/ws/me` WebSocket (1 h read timeout) |
| PostgreSQL 16 | with PostGIS, btree_gist, pg_trgm, pg_stat_statements (`database/init/01_extensions.sql`) |
| Redis 7 | `noeviction`; Celery broker, pub/sub for the socket hub, WS tickets, rate limits |
| Celery | one worker (queues default, notifications, compute, email) and **exactly one** Beat, always on: offer expiry, reminders, outbox |
| SMTP | real mail for verification and reset. Today mail goes to Mailpit only, and an unverified tester cannot create or join (`EMAIL_NOT_VERIFIED`, §15.1) |
| Media | a persistent volume for avatars and banners (ADR 0023) |
| HTTPS | required: the release APK refuses cleartext (section 4), and the web's `__Host-` cookies need a secure origin |

The free platform tiers are built for a single web process that may sleep. GatherX needs four
long-running processes and PostGIS, which rules most of them out.

## 2. Options

### A. Free platform tiers (Render, Railway, Fly.io, Koyeb, with Neon, Supabase, Upstash)

| Service | Free offer as reported (verify) | Fit |
|---|---|---|
| Render web service | 512 MB, 0.1 CPU, 750 h a month, sleeps after 15 min idle; SMTP ports blocked on free | Sleeping drops `/ws/me` and stops timers; cold start on the first request |
| Render background worker, cron | no free plan (about USD 7 a month) | Celery worker and Beat cannot run free |
| Render Postgres | free database expires 30 days after creation, about 1 GB, no backups | not for a test period |
| Render Key Value | 25 MB, not persisted | broker loses state on restart |
| Railway | USD 5 trial, then about USD 1 of credit a month (sources differ) | not enough for always-on processes |
| Fly.io, Koyeb | sources conflict: trial only, or a small plan that needs a card (Koyeb: USD 29 pre-authorisation hold reported) | uncertain; cards needed |
| Neon (Postgres) | about 0.5 to 1 GB, compute suspends after 5 idle min; PostGIS: verify | the database part could fit |
| Supabase (Postgres) | 500 MB, project pauses after a week idle; PostGIS available as an extension (verify on free) | the database part could fit, with the pause risk |
| Upstash (Redis) | about 256 MB, about 500K commands a month (stated two ways on its own pages) | Celery's polling, Beat and pub/sub would likely use the quota up in days |

**Verdict: not workable without code changes.** No free tier runs an always-on Celery worker and
Beat, and the sleeping web service breaks sockets and timers. Running Celery inside the API process
would break "exactly one Beat" and is not approved.

### B. A free virtual machine (one VM, the whole Compose stack)

This is the shape system_design §16.1 already plans: one VM, `compose.prod.yaml` with nginx, api,
worker, beat, postgres and redis.

| Service | Free offer as reported (verify) | Notes |
|---|---|---|
| **Oracle Cloud Always Free, Ampere A1 (Arm)** | 2 OCPU and 12 GB in total since Oracle enforced new limits on 2026-08-18 (was 4 and 24); 200 GB block storage; 10 TB a month egress | Enough for the whole stack. Risks: idle instances can be reclaimed (7 days with 95th-percentile CPU, network and memory all under 20%); signup needs a card and region capacity can be short; one report of account bans in Nov 2026. **Arm64:** the official `postgis/postgis` image is amd64 only, so the database needs a community multi-arch image (for example `imresamu/postgis`) or one built from the official Dockerfile with `buildx`. The backend image must be built for arm64 too |
| Oracle AMD micro (x86) | 1/8 OCPU, 1 GB, two instances | too small for PostgreSQL, Redis, API and Celery together |
| Google Cloud e2-micro | 2 vCPU burst, 1 GB, only us-west1, us-central1, us-east1; an external IPv4 address is billed (about USD 3.65 a month reported) | 1 GB is too tight, about 200 ms from Malaysia, and not fully free |
| Student credit (Azure for Students, GitHub Student Developer Pack offers) | not checked in this search | an x86 VM for a year, with the same Compose files; check eligibility and that no card is charged afterwards |

A VM still needs an HTTPS hostname: a free DuckDNS subdomain with Let's Encrypt (§16.6), or a
Cloudflare named tunnel from the VM (option C2) if the owner has a domain on Cloudflare.

### C. A tunnel from the owner's PC (the PC must stay on)

The local stack (Docker for PostgreSQL, Redis, Mailpit, worker and Beat; Uvicorn for the API) is
published through an outbound tunnel. No port is opened on the router.

| Tunnel | Free offer as reported (verify) | Fit |
|---|---|---|
| C1. Cloudflare quick tunnel (`trycloudflare.com`) | no account, no domain; random hostname that **changes every run**; 200 in-flight requests; no SSE; no SLA, "for testing and development" | The release APK has its API address built in (section 4), so a new hostname means a new APK for every tester: unworkable for the app |
| C2. Cloudflare named tunnel | free with a Cloudflare account and **a domain on Cloudflare** (a domain usually costs money a year); stable hostname; Cloudflare proxies WebSockets on all plans (test `/ws/me` through it) | Works if the owner has or buys a domain |
| C3. Tailscale Funnel | free Personal plan; a stable `https://<machine>.<tailnet>.ts.net` address with a certificate and no domain; Funnel's bandwidth and WebSocket limits were not found: verify | Possibly the only stable free address without a domain |

Costs of every tunnel option:

- The PC is the server: tests stop when it sleeps, restarts for updates or loses network; Windows
  power settings must keep it awake while testers are active.
- Participant data (accounts, emails, chat) sits on a personal laptop. The ethics application and
  PDPA notes (D-05) must allow that, or testers use made-up details only.
- Docker and the API run in the background during tests, so tests and Android builds on the same PC
  compete for CPU (the e2e runs in this session already showed timing failures under load).
- `cloudflared` or Tailscale is a new tool on the machine: approval needed (AGENTS.md).
- Real SMTP is still needed for verification mail, or the owner verifies testers by hand.

### D. Bringing T-W8.06 forward

T-W8.06 (pilot readiness) is the planned production deployment: prod Compose, Nginx, TLS, `/share/`
and `/media/` forwarding, production SMTP, backup and restore drill, monitoring and runbook. It also
holds pilot-only items: consent dry run, frozen configs, end-of-study deletion (the badge catalogue went with ADR 0026).

- **Blocked today:** it needs T-9.01 to T-9.04, T-W8.07 (real-stack e2e, including a CI job, while CI
  minutes are exhausted until 2027-01-01) and T-W8.08 (ethics-approved consent text).
- **To bring it forward** it would be split: a "deploy" part now (prod Compose, Nginx, TLS, SMTP,
  backups, monitoring, runbook) and the pilot items left for when the pilot resumes (D-25). That is a
  roadmap change and needs the owner's decision; T-W8.07 would also move ahead of A1 work.
- **Gain:** the hosting decision (D-04), the domain and real SMTP happen once, and they also unblock
  App Links, the web download QR code (`/download/`), real share previews and the final Reno 13
  check. A1 does not need it until the final check: development keeps using the emulator and local
  API.
- **Cost:** several tasks of work before testers can start; a public server must be secured before
  W7's security tasks (MFA, session revocation, hardening audit T-W7.05) are done, or the testers'
  accounts and data are exposed on a server with known open findings.

## 3. Comparison

| | A. Free platforms | B. Free VM (Oracle A1) | C2/C3. Tunnel from the PC | D. T-W8.06 early |
|---|---|---|---|---|
| Runs Celery and Beat | no | yes | yes | yes (on B or a student VM) |
| PostGIS | only on Neon or Supabase | yes (arm64 image to choose) | yes (as today) | yes |
| WebSocket | drops when the service sleeps | yes (Nginx) | yes (verify through the tunnel) | yes |
| Stable HTTPS address | yes | with DuckDNS or a domain | C2 needs a domain; C3 free | yes |
| Works with the PC off | yes | yes | **no** | yes |
| Money | 0, but does not fit | 0 (card for signup) | 0, or a domain | 0, or a domain |
| Work before testers | high (code changes) | medium | low | high |

**Recommendation for discussion:** for a short, informal round with a few testers, C3 (or C2 if a
domain is available) from the PC, with made-up tester details, accepts the PC-on limit and costs no
code. For anything longer or with real participants, B on Oracle's free Arm VM as the deploy half of
T-W8.06, after the W7 security work. A is not recommended.

## 4. The release APK's API address and HTTPS

- The app reads `process.env.EXPO_PUBLIC_API_URL` (`frontend/mobile/src/features/auth/session.ts`),
  with `http://127.0.0.1:8000` as the fallback. Expo inlines `EXPO_PUBLIC_*` variables into the
  JavaScript bundle **when the bundle is built**, so for a release build the variable is set in the
  terminal before `gradlew assembleRelease` (A1.08), for example
  `$env:EXPO_PUBLIC_API_URL = "https://<host>"`. Changing the address later means a new release APK,
  signed with the same key, installed over the old one.
- The fallback must not survive into a release: A1.08 should fail the release build when the
  variable is missing or does not start with `https://` (a small check, part of A1.08's scope).
- **HTTPS is required.** The generated release manifest does not set `usesCleartextTraffic`, and
  with target SDK 36 Android then blocks every plain `http://` request; the socket must use
  `wss://`. The certificate must be publicly trusted (Let's Encrypt, Cloudflare or Tailscale):
  Android does not trust user-installed or self-signed certificates for apps by default. Cleartext
  is never turned on for release.
- The debug build is different: the `debug` and `debugOptimized` manifests set
  `usesCleartextTraffic="true"`, which is why the emulator reaches `http://127.0.0.1:8000` through
  `adb reverse tcp:8000 tcp:8000`.
- Backend settings for an online server: `WEB_ORIGIN` set to the public web address (email links,
  share links, the cookie Origin check), a new `JWT_SECRET` and `POSTGRES_PASSWORD`, SMTP host and
  credentials, and the push secrets when A1.06 lands. A1.05's `/ws/me` Bearer tickets skip the
  Origin check (D-28), so the app does not depend on `WEB_ORIGIN`.

## 5. Questions for the owner

1. Who are the first testers and how long is the test (days or weeks)? Is the test informal app
   testing outside the research pilot, and does the project lead (D-41) or the ethics route (D-05) allow it
   before approval, with real or made-up personal details?
2. Is a domain available (university, existing, or one you would buy)? This decides C2 against C3 and
   the HTTPS route for B.
3. May the PC stay on and act as the server while testers are active (option C)?
4. Would you create an Oracle Cloud account (card needed for signup) or use student credit (option
   B)? Which region?
5. Bring T-W8.06 forward as a "deploy" half (option D), and if so before or after W7's security tasks?
6. Verification mail for testers: a free SMTP service (which one, T-W8.06 compares them), or you
   verify testers by hand for an informal round?
7. Approval to install `cloudflared` or Tailscale when a tunnel is chosen.

## Sources (searched 2026-12-21)

Render: [render free tier, 2026](https://justinmckelvey.com/blog/is-render-free),
[Render pricing 2026](https://temps.sh/blog/render-pricing-2026).
Railway, Fly.io, Koyeb: [free tiers compared](https://dev.to/abhijais1/railway-render-and-flyio-free-tiers-compared-what-you-get-in-2026-29bf),
[PaaS pricing 2026](https://ondelva.com/blog/2026/05/railway-vs-render-vs-fly-vs-koyeb-2026).
Oracle: [Always Free after the cut](https://hanoo.io/blog/free-vps-hosting-oracle-always-free),
[limits: 2 OCPU, 12 GB](https://leanopstech.com/blog/oracle-cloud-always-free-limits/),
[reclamation and bans, Nov 2026](https://dev.to/yuanqiang_leng_79a0c309a2/oracle-cloud-free-tier-reclamation-sudden-account-bans-nov-2026-the-15-minute-zero-data-loss-oh).
Google Cloud: [e2-micro billing](https://dev.to/controlcloud/gcps-free-vm-still-bills-usd-365-a-month-of-ipv4-usd-300-of-balanced-disk-and-the-wrong-region-iod).
Databases: [free Postgres compared](https://fastero.com/blog/free-postgres-database),
[free databases 2026](https://stackwrite.com/blog/free-tier-databases-2026/).
Cloudflare: [Quick Tunnels](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/do-more-with-tunnels/trycloudflare/),
[WebSockets](https://developers.cloudflare.com/network/websockets/).
Tailscale: [pricing](https://tailscale.com/pricing?plan=personal).
PostGIS arm64: [docker-postgis](https://github.com/postgis/docker-postgis),
[imresamu/postgis](https://github.com/ImreSamu/docker-postgis/blob/32eeb6f20e999857fbc806834c28fd111052a7bd/README.md).

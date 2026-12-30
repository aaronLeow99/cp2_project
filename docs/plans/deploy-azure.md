# Short-term test deployment on Azure (plan only)

> **Record of a finished plan.** It shows how this part was planned and built. The current state is in
> `docs/architecture/system_design.md` and `PLAN.md`. PR numbers and commit ids refer to the original private repository.

Status: **plan, decisions recorded, nothing implemented** (2026-12-21). Owner decision D-04
(2026-12-21): an Azure for Students Linux virtual machine, a free student domain, Cloudflare DNS
and Docker Compose, for a short test of one week to one month; the whole resource group is deleted
afterwards. The owner answered the open questions on 2026-12-21; the decisions are in section 11
and are already applied in the sections below. Tunnels and Oracle are not used. Vendor figures come from searches on 2026-12-21, mostly
secondary sources; each is marked "verify" where it matters and must be checked on the vendor's own
page (the Azure pricing calculator for prices) before anything is created.

## 1. Scope and order

1. A1 is done first, continuously: A1.01 to A1.08, with no W7 task in between (owner, 2026-12-21).
2. The pre-deploy security tasks (section 7): the security part of T-W7.05, merged before deploy, and
   a recheck of the immediate refusal (INV-30), which is built earlier with the account deletion
   (D-40 step 4, amended 2026-12-24).
3. **Deploy** (the deploy half of T-W8.06, brought forward; section 9): the files in section 2,
   the VM, domain, Cloudflare and mail (sections 3 to 6).
4. Build the release APK with `EXPO_PUBLIC_API_URL=https://<domain>` (A1.08's signing runbook,
   `docs/plans/a1.md` section 9).
5. The owner tests on the OPPO Reno 13 as a tester (a1.md section 3, final check).
6. The APK and the web address go to the testers (iPhone users can use only the web address).
7. After the test: stop the VM and delete the resource group (section 10).

T-W8.06's pilot items (consent dry run, frozen configs, end-of-study
deletion of research snapshots) stay with the pilot (D-25). The deploy half does not wait for
T-W8.07's CI job or the Actions quota: its checks run locally and against the server (section 9).

## 2. What runs on the VM

One domain serves everything, as system_design §16.2 plans: `https://<domain>/` the web app,
`/api/v1/` and `/ws/` the API, `/media/` images, `/share/` share pages.

```
Internet -> Cloudflare (proxy, TLS) -> VM :443 only, Nginx (Cloudflare Origin Certificate)
                                         |- /            web static files (SPA fallback)
                                         |- /api/v1 /ws  api (Uvicorn)
                                         |- /media/ /share/  api
            Docker network (not published): api, worker, beat, postgres (PostGIS), redis
```

Files the deploy task adds (none exist yet; approved by the owner on 2026-12-21 as part of the
deploy task's scope):

| File | Content |
|---|---|
| `compose.prod.yaml` | nginx, api, worker, beat, postgres (`postgis/postgis:16-3.7`, amd64), redis; pinned images, healthchecks, `restart: unless-stopped`, memory limits (section 3), log rotation (`max-size: 10m`, `max-file: 3`). Only Nginx publishes a port (443; port 80 is not opened). No Mailpit. Volumes: `postgres-data`, `media`. |
| `infra/nginx/gatherx.conf` | TLS with the Cloudflare origin certificate; SPA fallback; `/ws/` upgrade with a 1 h read timeout (§16.2); real client IP from `CF-Connecting-IP` only for Cloudflare's address ranges (`set_real_ip_from`, `real_ip_header`), so per-IP rate limits see the tester, not Cloudflare; `limit_req` on `/api/v1/auth/`; security headers and the web CSP (T-W7.05 checks them). |
| `infra/deploy/runbook.md` | the commands of sections 3 to 6 and 10, with no secret values. |
| Backend: SMTP login and TLS | `integrations/smtp.py` today opens plain `smtplib.SMTP(host, port)` with no login: add `SMTP_USER`, `SMTP_PASSWORD` and STARTTLS on port 587 (both names are already in `.env.example`), with tests. |
| Backend: no API docs in production | FastAPI serves `/docs` and `/openapi.json` by default; system_design §16.2 says development only. Turn them off when `APP_ENV=production`, with a test. |

Nginx, not Caddy: system_design §3 and §16 name Nginx, and with a Cloudflare origin certificate
Caddy's automatic certificates bring nothing; switching would need an ADR.

## 3. Virtual machine

### Size, region and cost (verify every price in the Azure pricing calculator)

| Item | Choice | Price reported for Southeast Asia | Per day | Per month (730 h) |
|---|---|---|---|---|
| VM | **Standard_B2s**, 2 vCPU, 4 GiB, Linux | about USD 0.0528 an hour | about 1.27 | about 38.5 |
| OS disk | Standard SSD, 64 GiB (E6) | about USD 5 a month | about 0.16 | about 5 |
| Public IP | Standard, static | about USD 0.005 an hour | about 0.12 | about 3.7 |
| Outbound data | first 100 GB a month free (verify) | 0 for a small test | 0 | 0 |
| **Total, running all the time** | | | **about 1.55** | **about 47** |

- One week costs about USD 11, one month about USD 47: inside the USD 100 credit with room for a
  second week or a slip in the dates. **The VM runs all the time during the test** (owner,
  2026-12-21): no night shutdown, because the scheduled reminders need the worker and beat
  running. It is stopped only when the test ends, just before the resource group is deleted.
- **Not B2ms** (8 GiB, about USD 0.106 an hour, about USD 77 a month plus disk and IP): a month
  would use about 87 of the 100.
- Memory on 4 GiB: PostgreSQL about 1 GiB (`shared_buffers=256MB`), Redis 128 MiB cap, API about
  400 MiB, Celery worker with concurrency 2 about 600 MiB (the `compute` queue loads the ML code),
  Beat about 150 MiB, Nginx small; plus a 2 GiB swap file. A check after deploy (`docker stats`,
  `free -m`) records the real numbers.
- Region: **Southeast Asia** (Singapore), the nearest to Malaysia. Azure for Students limits the
  regions and the vCPU quota of the subscription (a policy error `RequestDisallowedByAzure` names
  it); if Southeast Asia is refused, pick the nearest region the error or the region list allows
  (for example East Asia) and record it.
- Credit: no card is on file, so when the credit or the 12 months run out the subscription is
  disabled, not charged (verify on the student offer page). Watch the balance at
  `https://www.microsoftazuresponsorships.com/balance` and, if the subscription offers it, set a
  Cost Management budget of USD 60 with an email alert.

### Create the VM in the Azure portal (owner)

1. On the PC, make an SSH key once (it never goes into the repository):
   `ssh-keygen -t ed25519 -f $env:USERPROFILE\.ssh\gatherx-key -C gatherx-test`. Give it a
   passphrase. The `.pub` file is the public key.
2. `portal.azure.com`, sign in with the student account. **Resource groups, Create**: subscription
   "Azure for Students", name `rg-gatherx-prod`, region Southeast Asia. Review + create.
3. **Virtual machines, Create, Azure virtual machine.**
   - Basics: resource group `rg-gatherx-prod`; name `vm-gatherx`; region Southeast Asia;
     availability options "No infrastructure redundancy required"; security type "Trusted launch";
     image **Ubuntu Server 24.04 LTS, x64 Gen2**; size **Standard_B2s** ("See all sizes" if not
     listed); authentication **SSH public key**, username `azureuser`, "Use existing public key",
     paste the `.pub` content; inbound ports **None** (rules come in step 5).
   - Disks: OS disk **Standard SSD**, 64 GiB, "Delete with VM" on.
   - Networking: new virtual network; public IP new, **Standard, Static**; NIC network security
     group **Advanced**, a new group `gatherx-test-nsg` with no inbound rules yet; tick "Delete
     public IP and NIC when VM is deleted".
   - Management: boot diagnostics with a managed storage account; **auto-shutdown off** (the VM
     runs all the time during the test).
   - Monitoring: no extra agents. Tags: `project=gatherx-test`.
   - Review + create, Create. Note the public IP address.
4. If creation fails on the region or quota, see the region note above.
5. **Network security group `gatherx-test-nsg`, Inbound security rules** (section 4 explains why):
   - `allow-https`: port 443, TCP, source **the Cloudflare IPv4 ranges** (pasted from
     `https://www.cloudflare.com/ips-v4`, comma separated), priority 100. Port 80 gets no rule.
   - `allow-ssh-owner`: port 22, TCP, source **My IP address**, priority 120. When the home IP
     changes, edit this rule.
   - Nothing else. The default rules deny all other inbound traffic.

### Stop at the end, restart, delete

- **During the test the VM is never stopped** (section 3, cost). After a crash or an Azure
  maintenance restart, Docker restarts the containers by their restart policy; check
  `https://<domain>/health/ready`.
- **Stop (deallocate) at the end:** Virtual machines, `vm-gatherx`, **Stop**, confirm. The status
  must read "Stopped (deallocated)"; a shutdown from inside Linux leaves it "Stopped" and still
  billed. Then delete (below). **Start** on the same page brings it back if the test is extended
  before deletion.
- **Delete at the end (section 10):** Resource groups, `rg-gatherx-prod`, **Delete resource group**,
  type the name, Delete. Then check Resource groups again: if Azure created `NetworkWatcherRG` for
  this region, delete it too. Nothing of GatherX's then remains in Azure.

## 4. Security

- **Ports:** only **443** is open, and only to Cloudflare's address ranges, so nobody can reach
  the VM around Cloudflare. **Port 80 is not opened** (owner, 2026-12-21); Cloudflare's "Always Use
  HTTPS" redirects at the edge. SSH 22 only from the owner's IP.
- **Docker and the firewall:** a published Docker port bypasses `ufw`, so only Nginx publishes
  ports; PostgreSQL and Redis have no `ports:` entry in `compose.prod.yaml` and are reachable only on
  the Docker network. `ufw` still allows only 22 and 443 as a second layer.
- **SSH:** key only, and only from the owner's IP (the NSG rule). Azure creates key-only logins; the runbook also sets in
  `/etc/ssh/sshd_config.d/90-gatherx.conf`: `PasswordAuthentication no`,
  `KbdInteractiveAuthentication no`, `PermitRootLogin no`, `AllowUsers azureuser`, then
  `sudo sshd -t && sudo systemctl reload ssh` (confirm login in a new terminal before closing the
  current session).
- **Secrets only on the server:** `/opt/gatherx/.env` (mode 600, owner `azureuser`) holds
  `POSTGRES_PASSWORD` and `JWT_SECRET` (each `openssl rand -base64 48`, generated on the server),
  `WEB_ORIGIN=https://<domain>`, `MAIL_FROM`, `SMTP_HOST`, `SMTP_PORT=587` and, once the deploy
  task adds them, `SMTP_USER`, `SMTP_PASSWORD` and `APP_ENV=production` (section 2). `DATABASE_URL`
  and `REDIS_URL` point at the Compose services, as in `compose.yaml`. The Cloudflare origin certificate key lives in `/opt/gatherx/certs/` (mode 600). The
  SSH private key stays on the owner's PC. None of these enter the repository, an issue, a chat or
  a PR; `.gitignore` already blocks `.env` and `/secrets/`.
- **Automatic security updates:** `sudo apt install unattended-upgrades`,
  `sudo dpkg-reconfigure -plow unattended-upgrades`; in `/etc/apt/apt.conf.d/50unattended-upgrades`
  set `Unattended-Upgrade::Automatic-Reboot "true";` and `Automatic-Reboot-Time "04:00";` (UTC+8
  set with `timedatectl set-timezone Asia/Kuala_Lumpur`). Containers restart after the reboot.
  Docker images are updated by hand (pinned versions, `docker compose pull` then `up -d`).
- **Application:** `APP_ENV=production` turns off `/docs` (section 2); no SQLAdmin route is exposed;
  rate limits work on real client IPs (Nginx real IP from Cloudflare only); logs keep no tokens or
  precise locations (INV-16, checked in T-W7.05).
- **Accounts:** there is one user type (ADR 0026); the owner's own account uses a long unique
  password, and account and activity actions go through the server CLI over SSH (T-W8.05).
- **Backups:** only the first deployment skips the backup, because its database is still empty.
  From then on, whenever the database holds data, it is dumped before every migration (section 9,
  step 1; owner, 2026-12-23). The dump stays on the VM only until the migrated stack passes its
  checks, then it is deleted. No other backup is kept (owner, 2026-12-21): the data is throwaway,
  every extra copy is one more thing to delete, and all data is deleted when the test ends.

## 5. Domain, Cloudflare and HTTPS

### A free student domain

**Decision (owner, 2026-12-21): the free Namecheap `.me` from the GitHub Student Developer Pack;
the name is chosen at deploy time.** The pack (`education.github.com/pack`, verified with the
university email or student ID) has offered, as reported for 2026 (verify on the pack page):

| Registrar | Offer | Note |
|---|---|---|
| Namecheap | a free `.me` domain for one year (claimed through `nc.me`) | widely used; nameservers easy to change |
| get.tech | a free `.tech` domain for one year | renewal is expensive; fine for a short test |
| Name.com | one domain for one year from 25+ endings (`.dev`, `.app`, `.live`, ...) | `.dev` and `.app` force HTTPS in browsers, which suits this setup |

Steps: open the pack, claim the Namecheap offer (through `nc.me`), register the name chosen at
deploy time, then **turn off auto-renew** for the domain in the Namecheap dashboard (Domain List,
Manage, Auto-Renew off) and check that it shows off, so the domain can expire after the test
without a charge. In the domain settings choose **Custom DNS** and enter the two Cloudflare
nameservers from the next step.

### Cloudflare (free plan)

1. `dash.cloudflare.com`, **Add a domain**, the domain, Free plan. Cloudflare shows two nameservers;
   put them at the registrar. Wait until Cloudflare says the domain is active.
2. **DNS, Records:** `A`, name `@`, the VM's public IP, **Proxied** (orange cloud). Delete any
   records the import created that are not needed. Mail records (section 6) are **DNS only**.
3. **SSL/TLS, Overview:** encryption mode **Full (strict)**.
4. **SSL/TLS, Origin Server, Create Certificate:** RSA 2048, hostnames `<domain>` and `*.<domain>`,
   validity 15 years. Copy the certificate and the private key into
   `/opt/gatherx/certs/origin.pem` and `origin.key` on the VM (via SSH; the key is shown once).
   Nginx uses them. The origin certificate is trusted only by Cloudflare, which is enough because
   every visitor reaches the VM through Cloudflare; browsers and the app see Cloudflare's public
   certificate, which Android trusts. Let's Encrypt is the alternative (certbot with the DNS
   challenge and a Cloudflare API token, renewed every 90 days); the origin certificate needs no
   renewal during the test.
5. **SSL/TLS, Edge Certificates:** Always Use HTTPS on; Minimum TLS 1.2; HSTS off during the test
   (it is sticky in browsers for the max-age; turn it on only if the domain stays).
6. **Network:** WebSockets on (the default on every plan). Proxied connections that send nothing
   for 100 s are closed by Cloudflare; the web socket and A1.05's client ping every 20 s, so this
   does not bite. Nginx keeps `proxy_read_timeout 3600s` for `/ws/`.
7. **Security:** leave Bot Fight Mode off (it can challenge the app's API calls, which cannot solve
   a challenge). Caching: Cloudflare does not cache `/api/` responses by default; add a Cache Rule
   "bypass cache" for `/api/*` and `/ws/*` to be explicit.
8. **Checks after deploy:** `curl -I https://<domain>/health/ready` returns 200 with
   `server: cloudflare`; `curl -I http://<VM IP>` from a non-Cloudflare address times out (NSG); in
   the web app, the browser developer tools show `/ws/me` as `101 Switching Protocols` and live
   events arrive; the app's socket (A1.05) connects over `wss://<domain>/ws/me`.

## 6. Email

| | Brevo (free) | Resend (free) | Gmail SMTP |
|---|---|---|---|
| Volume (as reported, verify) | 300 a day, shared with any marketing sends | 3,000 a month and 100 a day; sends fail past the limit | 500 a day on a personal account |
| From address | your domain, after domain authentication | your domain, after DNS verification | the Gmail address only; a custom-domain From fails DMARC |
| Requirements | account activation (Brevo may review new accounts and ask for details); SMTP key | API key used as the SMTP password (user `resend`); 1 to 3 domains on free (sources differ) | 2-step verification and an app password on a personal Google account |
| SMTP | `smtp-relay.brevo.com:587`, STARTTLS | `smtp.resend.com:587`, STARTTLS | `smtp.gmail.com:587`, STARTTLS |
| Risk | activation can take time | low daily cap | uses a personal account; Google may block automated sending; poor branding |

Azure blocks outbound port 25 but not 587, so all three work from the VM once the backend speaks
STARTTLS with a login (section 2).

**Decision (owner, 2026-12-21): Brevo.** GatherX sends mail not only for verification and reset but also for
reminders (the T-24h reminder and the reminders a person set, `notifications/rules.py`; since
2026-12-30 no offer, change, removal or cancellation is emailed). At the time of the decision those
were emailed too, and 20 to 30 active testers could pass Resend's 100 a day on a busy day; Brevo's
300 gives room. Resend is the fallback if Brevo's activation stalls (it would
need the owner's say first). Gmail is not recommended.

DNS records in Cloudflare (all **DNS only**; copy the exact values from the provider's domain page,
the shapes are):

| Record | Brevo | Resend |
|---|---|---|
| Ownership | `TXT @ "brevo-code:<value>"` | none |
| DKIM | `CNAME brevo1._domainkey -> b1.<domain>.dkim.brevo.com` and `brevo2._domainkey` likewise (older accounts: one `TXT mail._domainkey`) | `TXT resend._domainkey "p=<public key>"` |
| SPF | `TXT @ "v=spf1 include:spf.brevo.com ~all"` if Brevo's page asks for it (one SPF record per name; merge includes) | on the `send` subdomain: `TXT send "v=spf1 include:amazonses.com ~all"` and `MX send feedback-smtp.<region>.amazonses.com` (priority 10) |
| DMARC | `TXT _dmarc "v=DMARC1; p=none; rua=mailto:<owner address>"` | the same |

- Start DMARC at `p=none` (reports only) for the test; `p=quarantine` would be the next step if the
  domain were kept.
- `MAIL_FROM` = `GatherX <no-reply@<domain>>`. The domain has no mailbox; replies and DMARC reports
  can go to the owner's own address through Cloudflare Email Routing (free), or simply to the
  owner's existing address in `rua`.
- Check: register a test account and confirm the mail arrives in Gmail with SPF, DKIM and DMARC
  "PASS" (Gmail, Show original).

## 7. W7 tasks before going public

Decided by the owner (2026-12-21, amended 2026-12-24 by D-40): the first row is done **before deploy
and after A1**. The immediate refusal in the second row is built before A1 and only rechecked before
deploy. The other tasks do not block it.

| Task | Blocks going public? | Reason |
|---|---|---|
| **T-W7.05 Hardening audit** (security part) | **Yes, before deploy, after A1** | A public server needs: the authorization matrix reviewed, security headers and CSP set behind Nginx, rate limits working on real client IPs, `pnpm audit` and `pip-audit` with no high findings, log redaction of tokens and locations checked (INV-16), and the f-string SQL review (deferred from T-W0.06). The roadmap's W7 exit is "no open high findings". Its other parts (outbox migration to the API, axe and Lighthouse on every route, the share-click limit) follow after deploy; the split is approved. |
| **T-W7.02 Sessions and account** | **Partly: the immediate refusal (INV-30), built in D-40 step 4 and rechecked before deploy** | Today a revoked session, a password reset or a disabled account keeps its access token for up to 15 minutes (PLAN.md Known issues, W3 follow-up). The immediate revocation lets an abused account be stopped at once. Account deletion (ADR 0028) and the password change come in the same step, so they exist before the deployment. The rest (the session list and the email change) is not needed for the test because all data is deleted afterwards. |
| T-W7.01 MFA | No | Every account is an ordinary user (ADR 0026); the owner's account uses a long unique password. If it lands first, A1.02 adds the MFA step (a1.md section 1). |
| T-W7.03 Privacy | No | `profile_visibility` is already enforced server-side in the profiles module (T-W6.01); the rest of the task can follow, testers being a known group. |
| T-W7.04 Translation | No | Machine-drafted zh-CN and ms are acceptable in a test that says so; human review stays open. |
| T-W7.06 Google sign-in | No | Optional (P2); email sign-in is enough. |

## 8. Data during the test

- **No research data is collected or analysed.** Recommendation requests, candidates and
  impressions, and notification snapshots, are stored only for users with active research consent
  (`recommend/service.py` checks `lock_research_consent`; ADR 0014, D-21), and no endpoint or screen
  can grant that consent yet (T-W8.08 is not built). The pilot parts of W8 (experiment arms,
  interventions, research exports) are paused (D-25) and are not deployed. Nothing is exported from
  the server. Ordinary product data (accounts, activities, RSVPs, chat, notifications, attendance)
  is stored because the app needs it, and is deleted with the VM.
- Testers are told in writing: a short test, what is stored, that everything is deleted on a stated
  date, and to use details they are happy to have stored (a real email is needed for verification).
- Whether this informal test needs ethics approval: the project lead decides (D-05, D-41)
  before inviting testers.

## 9. The deploy task (T-W8.06, deploy half)

Scope approved by the owner on 2026-12-21; the task starts when A1 and the two security tasks of
section 7 are merged:

1. The files of section 2 and the two backend changes (SMTP login and TLS, no API docs in
   production), with tests.
2. Local rehearsal: `docker compose -f compose.prod.yaml up` on the PC with a self-signed
   certificate, the full backend and web checks (the CI-minutes rule), the W3 to W6 real-stack
   journeys against it.
3. Owner steps: sections 3 to 6. Command-line steps on the VM over SSH, with the owner's go-ahead:
   Docker install, `ufw`, `unattended-upgrades`, the `.env` and certificates, `compose up`,
   `alembic upgrade head` as a one-off job (§16.3), the checks in sections 5 and 6.
   Every migration, the first one and each later one, keeps this order (found at 0034,
   2026-12-22; the same order as README "Run locally", which has the local commands):
   1. back up the database whenever it holds data (owner, 2026-12-23); on the test VM the dump
      stays on the VM only until step 7 passes, then it is deleted (section 4);
   2. build or pull the new backend image from the latest `main`, starting nothing;
   3. stop the API and Celery Beat, so nothing new is queued;
   4. let the worker finish every task still queued (no task the new code no longer registers may
      be left: every queue is empty and `celery inspect active` is empty), then stop the worker;
   5. run `alembic upgrade head` as the one-off job with the new image;
   6. start the new worker and Beat;
   7. start the API last; check `/health/ready` and that the worker log has no unregistered-task
      error.
   An old worker or API left running against the new schema can fail, as the 0033 worker image
   did when 0034 dropped `user_roles`.
   Migration 0036 (PR 5, twelve broad categories) and PR 6 (levels) are deployed together, never
   0036 alone, and the service is not open to anyone between them (owner, 2026-12-23): 0036
   merges each user's interests at the higher self-rated level, which then applies to every
   activity of the broad category, while joins still check the old `skill_min` and `skill_max`
   range until PR 6 removes that check (PLAN.md D-34).
4. Release APK with `EXPO_PUBLIC_API_URL=https://<domain>` (a1.md section 9); A1.08 adds a build
   check that refuses a release without an `https://` address.
5. Smoke test: register through the app and the web, verify the email, join an activity, chat
   between two accounts, receive a notification; then the owner's Reno 13 check.

## 10. Deleting everything after the test

1. Tell the testers the test is over and to uninstall the app.
2. Nothing is exported and no backup is kept (section 8, section 4; the temporary dumps of
   section 9 were deleted after each migration): all data is deleted.
3. Azure: stop (deallocate) the VM (`vm-gatherx`), then delete `rg-gatherx-prod` (section 3) and
   `NetworkWatcherRG` if created. This removes the VM, its disk (the database, media, logs and
   `.env`), the IP and the network.
4. Brevo (or Resend): delete the sending domain, the contacts list and the SMTP key or API key;
   delete the transactional logs if the account allows it, or close the account.
5. Cloudflare: revoke the origin certificate (SSL/TLS, Origin Server), delete the DNS records or the
   whole zone. Turn off Email Routing if used.
6. Expo (once push exists, A1.06): revoke the access token; Expo keeps no message content beyond
   its short receipt period.
7. The owner's PC: delete any downloaded logs or dumps; remove the SSH key `gatherx-key` if not
   reused. The domain is left to expire (auto-renew was turned off in section 5).
8. Record the deletion date and steps in PLAN.md.

## 11. Decisions of the owner (2026-12-21)

The nine questions of the first draft were answered; the answers are applied above.

1. **Domain:** the free Namecheap `.me` from the GitHub Student Developer Pack; the name is chosen
   at deploy time. The steps say to turn auto-renew off (section 5).
2. **Mail:** Brevo (section 6).
3. **Testers and duration:** decided at deploy time. **The VM runs all the time during the test**,
   with no night auto-shutdown, because the scheduled reminders need the worker and beat running.
   After the test, stop the VM and delete the resource group (sections 3 and 10).
4. **Ports:** only 443, and only from Cloudflare's IP ranges, with a Cloudflare Origin Certificate;
   port 80 is not opened. SSH is key-only and limited to the owner's IP (section 4).
5. **Security before deploy:** the security part of T-W7.05 is done before deploy, after A1. The
   immediate refusal (INV-30) is built in D-40 step 4 and rechecked here (section 7; amended
   2026-12-24).
6. **Deploy task scope:** approved, including SMTP login and TLS, no API docs in production, and
   the new `compose.prod.yaml` and Nginx configuration (sections 2 and 9).
7. **Testers** get the web address as well as the APK; iPhone users can use only the web.
8. **Backups:** only the first deployment, on an empty database, has no backup. Once the database
   holds data, it is dumped before every migration and the dump is deleted once the migration is
   checked (section 9; amended 2026-12-23). Nothing else is kept, and all data is deleted at the
   end of the test.
9. **Ethics:** the project lead decides whether the test needs approval, before
   inviting testers (section 8).

## Sources (searched 2026-12-21; verify before use)

Azure for Students: [offer page](https://azure.microsoft.com/en-in/free/students),
[renewal question](https://learn.microsoft.com/en-in/answers/questions/1704167/i-cannot-renew-my-student-subscription).
VM prices: [B2s](https://azurehub.org/tools/vm-pricing/Standard_B2s/),
[B2ms](https://www.azurespeed.com/AzureVmPricing/Standard_B2ms).
Student domains: [student free domains](https://domainoffer.net/blog/student-free-domains),
[GitHub pack stack](https://www.santoshpaudel.me/blog/github-student-pack-stack-free-domain-hosting).
Mail: [Brevo free SMTP](https://www.brevo.com/free-smtp-server/),
[Resend free tier](https://resend.com/blog/new-free-tier),
[Gmail SMTP settings](https://www.nylas.com/blog/gmail-smtp-settings/).
Cloudflare: [WebSockets](https://developers.cloudflare.com/network/websockets/).

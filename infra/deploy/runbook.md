# GatherX Tester Deployment Runbook

Production-like short-term deployment for `gatherx.me` on Azure for Students, following
[docs/plans/deploy-azure.md](../../docs/plans/deploy-azure.md) (owner decision D-04). Keep all
secrets, private keys, and `.env` files on the server only; never copy them into Git, PRs, or chat.

## Server directory layout

| Path | Owner / Mode | Purpose |
|---|---|---|
| `/opt/gatherx/app` | `azureuser:azureuser` `755` | Git checkout of this repository |
| `/opt/gatherx/.env` | `azureuser:azureuser` `600` | Production environment variables and secrets |
| `/opt/gatherx/certs` | `azureuser:azureuser` `700` | Cloudflare Origin Certificate (`origin.pem`, `origin.key` mode `600`) |
| `/opt/gatherx/web/<commit>` | `azureuser:azureuser` `755` | Built Web static files per release commit (keep previous commit for rollback) |
| `/opt/gatherx/download` | `azureuser:azureuser` `755` | Versioned Android APKs (e.g. `GatherX-1.0.0-2.apk`) and `latest.conf` (mounted read-only into Nginx, separate from Web releases) |
| `/opt/gatherx/backups` | `azureuser:azureuser` `700` | Temporary pre-migration DB dumps; deleted once the migrated release passes checks |

The Linux VM login and file owner is `azureuser`. The PostgreSQL database role remains `gatherx`
(and the non-root container UID inside the backend image remains `gatherx`, uid `10001`).

Run every `docker compose` command below from `/opt/gatherx/app` with
`--env-file /opt/gatherx/.env`.

## 1. Host setup (VM already provisioned — do not redo)

> **Already completed on the live VM — do not recreate.** Azure resource group `rg-gatherx-prod`,
> VM `vm-gatherx` (login `azureuser`, SSH key `gatherx-key`), a **4 GiB swap file**, and **Docker
> Engine + Compose plugin** are already set up on the server. Do **not** recreate the VM, add a
> second swap file, or add Docker's `apt` repository again.

Connect over SSH (`ssh -i ~/.ssh/gatherx-key azureuser@<VM_IP>`), check each remaining host item
before changing it, and run only what is not yet configured:

1. **Timezone (`Asia/Kuala_Lumpur`):**

   ```sh
   timedatectl show -p Timezone --value
   # Run only if not already Asia/Kuala_Lumpur:
   sudo timedatectl set-timezone Asia/Kuala_Lumpur
   ```

2. **Confirm 4 GiB swap and Docker group membership (read-only check first):**

   ```sh
   swapon --show
   docker --version && docker compose version
   id -nG azureuser
   # Run only if `docker` is missing from `azureuser`'s groups (then log out and back in):
   sudo usermod -aG docker azureuser
   ```

3. **Key-only SSH for `azureuser` only:**

   ```sh
   sudo ls -la /etc/ssh/sshd_config.d/
   sudo cat /etc/ssh/sshd_config.d/90-gatherx.conf 2>/dev/null || echo "not configured yet"
   ```

   If `/etc/ssh/sshd_config.d/90-gatherx.conf` is missing, write it (never `AllowUsers gatherx`,
   which would lock `azureuser` out):

   ```sh
   sudo tee /etc/ssh/sshd_config.d/90-gatherx.conf >/dev/null <<'EOF'
   PasswordAuthentication no
   KbdInteractiveAuthentication no
   PermitRootLogin no
   AllowUsers azureuser
   EOF
   sudo sshd -t && sudo systemctl reload ssh
   ```

   **Important:** Before closing the current SSH terminal, open a second terminal and confirm
   `ssh -i ~/.ssh/gatherx-key azureuser@<VM_IP>` succeeds.

4. **Host firewall (`ufw`, second layer behind the Azure NSG; only Nginx publishes port 443):**

   ```sh
   sudo ufw status verbose
   # Run only if ufw is inactive or missing the 22/443 rules:
   sudo ufw default deny incoming
   sudo ufw default allow outgoing
   sudo ufw allow 22/tcp
   sudo ufw allow 443/tcp
   sudo ufw --force enable
   ```

5. **Automatic security updates (`04:00` MYT reboot window):**

   ```sh
   dpkg -s unattended-upgrades >/dev/null 2>&1 && echo "installed" || echo "not installed"
   ls -la /etc/apt/apt.conf.d/51gatherx-unattended 2>/dev/null || echo "reboot window not set"
   # Run only the missing steps:
   sudo apt-get update && sudo apt-get install -y unattended-upgrades
   sudo dpkg-reconfigure -plow unattended-upgrades
   sudo tee /etc/apt/apt.conf.d/51gatherx-unattended >/dev/null <<'EOF'
   Unattended-Upgrade::Automatic-Reboot "true";
   Unattended-Upgrade::Automatic-Reboot-Time "04:00";
   EOF
   ```

6. **Create `/opt/gatherx` directories (safe to check first):**

   ```sh
   ls -ld /opt/gatherx /opt/gatherx/web /opt/gatherx/download /opt/gatherx/certs /opt/gatherx/backups 2>/dev/null || true
   sudo install -d -o azureuser -g azureuser -m 755 /opt/gatherx /opt/gatherx/web /opt/gatherx/download
   sudo install -d -o azureuser -g azureuser -m 700 /opt/gatherx/certs /opt/gatherx/backups
   ```

7. **Clone the public repository over HTTPS.** No key is needed (only if `/opt/gatherx/app` does not
   exist yet):

   ```sh
   git clone https://github.com/aaronLeow99/cp2_project.git /opt/gatherx/app
   ```

   A server that still has a clone of the earlier private repository: keep the old folder until the new
   release works. Only the code is in it; the database, `.env`, certificates, web files and APKs are
   elsewhere.

   ```sh
   mv /opt/gatherx/app /opt/gatherx/app-old
   git clone https://github.com/aaronLeow99/cp2_project.git /opt/gatherx/app
   cd /opt/gatherx/app && docker compose -f compose.prod.yaml --env-file /opt/gatherx/.env ps
   ```

   `ps` must list the running containers. If it lists none, the project name differs: stop and compare
   it with `docker compose ls` before going on. To roll back to a release from before the move, use
   `/opt/gatherx/app-old`. Delete that folder, `~/.ssh/github_deploy*` and the deploy key on GitHub
   once the new release has passed Section 8.

## 2. Domain, Cloudflare, and TLS certificates

1. Confirm `gatherx.me` has **Auto-Renew off** in Namecheap and uses the two Cloudflare
   nameservers.
2. In Cloudflare (`gatherx.me`):
   - **DNS:** `A` record `@` -> `<VM_IP>`, **Proxied** (orange cloud). If `www` is also proxied to
     the VM, Nginx redirects `https://www.gatherx.me/...` to `https://gatherx.me/...` (`301`,
     preserving path and query) so browser `Origin` checks always match `https://gatherx.me`.
   - **SSL/TLS -> Overview:** **Full (strict)**.
   - **SSL/TLS -> Edge Certificates:** Always Use HTTPS on; Minimum TLS 1.2; HSTS off for the short
     test.
   - **Network:** WebSockets on.
   - **Security:** Bot Fight Mode off (avoid challenging Android API calls).
   - **Caching -> Cache Rules:** Bypass cache for `/api/*`, `/ws/*`, `/media/*`, `/download`, and
     `/download/` (origin verifies media authorization on every request, including conditional
     requests, and `/download/` redirects to the latest versioned APK so the redirect must never be
     cached by Cloudflare; Nginx also sends `Cache-Control: no-store`, `CDN-Cache-Control: no-store`,
     and `Cloudflare-CDN-Cache-Control: no-store` on `/download/`).
3. **Copy the existing Cloudflare Origin Certificate into `/opt/gatherx/certs`** (the live certs
   are already at `/home/azureuser/placeholder/certs`; copy them and do **not** delete the originals
   so the placeholder can still be restored):

   ```sh
   ls -la /home/azureuser/placeholder/certs
   cp /home/azureuser/placeholder/certs/origin.pem /opt/gatherx/certs/origin.pem
   cp /home/azureuser/placeholder/certs/origin.key /opt/gatherx/certs/origin.key
   chmod 644 /opt/gatherx/certs/origin.pem
   chmod 600 /opt/gatherx/certs/origin.key
   ls -la /opt/gatherx/certs
   ```

   If the files under `/home/azureuser/placeholder/certs` use different filenames, copy them to
   `/opt/gatherx/certs/origin.pem` (certificate) and `/opt/gatherx/certs/origin.key` (private key)
   with those exact permissions.
4. Before opening traffic, verify `infra/nginx/gatherx.conf` `set_real_ip_from` ranges still match
   `https://www.cloudflare.com/ips-v4` and `https://www.cloudflare.com/ips-v6`.

## 3. Email and `/opt/gatherx/.env`

The steps show Brevo. The live site has used Resend since 2026-12-24 (`smtp.resend.com:587`, STARTTLS, user
`resend`, an API key as the password; DNS records in `docs/plans/deploy-azure.md` section 6). The
variables are the same.

1. Add Brevo's domain authentication DNS records in Cloudflare as **DNS only** (grey cloud):
   ownership `TXT @`, DKIM `CNAME` records (`brevo1._domainkey`, `brevo2._domainkey`), `SPF TXT @`
   (if requested by Brevo), and DMARC `TXT _dmarc` (`v=DMARC1; p=none; rua=mailto:<owner>`).
2. Brevo SMTP relay values to set in `/opt/gatherx/.env`:
   - `SMTP_HOST=smtp-relay.brevo.com`
   - `SMTP_PORT=587`
   - `SMTP_STARTTLS=true`
   - `SMTP_USER=<brevo-smtp-login>` (from Brevo -> SMTP & API -> SMTP)
   - `SMTP_PASSWORD=<brevo-smtp-key>` (SMTP key, not account password)
   - `MAIL_FROM=GatherX <no-reply@gatherx.me>`
3. On the VM, generate strong secrets and create `/opt/gatherx/.env` (`chmod 600`):

   ```sh
   # Generate random values on the server (never commit or paste into chat)
   openssl rand -hex 32   # POSTGRES_PASSWORD (hex avoids URL-encoding issues in DATABASE_URL)
   openssl rand -base64 48 # JWT_SECRET
   ```

   Populate `/opt/gatherx/.env` with these keys (no example secret values):

   ```env
   APP_ENV=production
   POSTGRES_PASSWORD=<generated-postgres-password>
   DATABASE_URL=postgresql+psycopg://gatherx:<url-encoded-postgres-password>@postgres:5432/gatherx
   REDIS_URL=redis://redis:6379/0
   JWT_SECRET=<generated-jwt-secret>
   EXPO_ACCESS_TOKEN=<optional-expo-token>
   SMTP_HOST=smtp-relay.brevo.com
   SMTP_PORT=587
   SMTP_STARTTLS=true
   SMTP_USER=<brevo-smtp-login>
   SMTP_PASSWORD=<brevo-smtp-key>
   MAIL_FROM=GatherX <no-reply@gatherx.me>
   GATHERX_IMAGE_TAG=<release-short-commit>
   GATHERX_WEB_ROOT=/opt/gatherx/web/<release-short-commit>
   GATHERX_CERTS_DIR=/opt/gatherx/certs
   GATHERX_DOWNLOAD_DIR=/opt/gatherx/download
   ```

   Confirm permissions:

   ```sh
   chmod 600 /opt/gatherx/.env /opt/gatherx/certs/origin.key
   ```

## 4. Build and upload Web static files

Build the Web bundle locally at the release commit `<TAG>` and upload it into a commit-tagged
directory on the VM (keeping the previous `<PREV_TAG>` directory for rollback):

```powershell
# On the owner's PC, from the repository root at commit <TAG>
pnpm --filter web build
ssh -i $env:USERPROFILE\.ssh\gatherx-key azureuser@<VM_IP> "mkdir -p /opt/gatherx/web/<TAG>"
scp -i $env:USERPROFILE\.ssh\gatherx-key -r frontend/web/dist/* azureuser@<VM_IP>:/opt/gatherx/web/<TAG>/
```

## 4A. Publish or replace the Android APK

Android APKs are stored in `/opt/gatherx/download` on the VM (mounted read-only into Nginx,
independent of `/opt/gatherx/web/<commit>` so Web updates never remove the APK). **Never commit
`.apk` files to Git** (`.gitignore` ignores `*.apk`).

Each APK filename must include its version and build number and use only ASCII letters, digits,
`.`, `_`, and `-` ending in `.apk` (for example `GatherX-1.0.0-2.apk`). The login QR code points to
`https://gatherx.me/download/`, which returns an uncached `302` redirect to the versioned filename
configured in `/opt/gatherx/download/latest.conf` (or `404` when no APK is published).

1. **Ensure `/opt/gatherx/download` exists on the VM** (safe to re-run):

   ```sh
   sudo install -d -o azureuser -g azureuser -m 755 /opt/gatherx/download
   ```

2. **Upload the new versioned APK from the owner's PC** (do not overwrite or delete the previous
   APK until the new one passes verification):

   ```powershell
   # Example filename: GatherX-1.0.0-2.apk
   scp -i $env:USERPROFILE\.ssh\gatherx-key .\GatherX-1.0.0-2.apk azureuser@<VM_IP>:/opt/gatherx/download/GatherX-1.0.0-2.apk
   ```

3. **On the VM, set readable permissions, atomically update `/opt/gatherx/download/latest.conf`,
   and reload Nginx (zero downtime):**

   ```sh
   APK_FILE="GatherX-1.0.0-2.apk"
   chmod 644 "/opt/gatherx/download/${APK_FILE}"
   printf 'set $gatherx_latest_apk "%s";\n' "$APK_FILE" > /opt/gatherx/download/latest.conf.tmp
   chmod 644 /opt/gatherx/download/latest.conf.tmp
   mv /opt/gatherx/download/latest.conf.tmp /opt/gatherx/download/latest.conf

   cd /opt/gatherx/app
   docker compose -f compose.prod.yaml --env-file /opt/gatherx/.env exec -T nginx nginx -t
   docker compose -f compose.prod.yaml --env-file /opt/gatherx/.env exec -T nginx nginx -s reload
   ```

4. **Verify the redirect, headers, and APK download:**

   ```sh
   # 1. /download/ redirects (302) to the new versioned APK with no-store headers
   curl -I https://gatherx.me/download/
   # Expect: HTTP/2 302, location: /download/GatherX-1.0.0-2.apk,
   #         cache-control: no-store, no-cache, must-revalidate,
   #         cdn-cache-control: no-store, cloudflare-cdn-cache-control: no-store

   # 2. The versioned APK returns 200 with the Android package MIME type
   curl -I "https://gatherx.me/download/${APK_FILE}"
   # Expect: HTTP/2 200, content-type: application/vnd.android.package-archive

   # 3. Internal config and missing APKs return 404 (never index.html)
   curl -I https://gatherx.me/download/latest.conf
   curl -I https://gatherx.me/download/does-not-exist.apk
   ```

5. **Clean up older APKs (optional) or roll back:**
   - Once the new APK installs and launches cleanly on a test phone, old APKs can be removed from
     `/opt/gatherx/download/` (`rm /opt/gatherx/download/GatherX-1.0.0-1.apk`).
   - To roll back to an earlier APK still in `/opt/gatherx/download/`, repeat step 3 with the
     previous `APK_FILE`.
   - To take downloads offline temporarily, remove `/opt/gatherx/download/latest.conf` and reload
     Nginx; `/download/` will return `404`.

## 5. Stop the placeholder page

The live placeholder runs as container `placeholder-web-1` from
`/home/azureuser/placeholder/compose.yaml` and binds TCP port `443` (host system Nginx is not
running). Do **not** delete any files under `/home/azureuser/placeholder/`.

Use `down` (not `stop`) so a server reboot does not restart the placeholder and reclaim port `443`.
Run this **only after** `postgres`, `redis`, `worker`, `beat`, and `api` are already healthy (see
Section 6):

```sh
docker compose -f /home/azureuser/placeholder/compose.yaml down
sudo ss -tulpn | grep ':443' || echo "port 443 is free"
```

## 6. First release (empty database)

From `/opt/gatherx/app` on the VM (checked out at `<TAG>`, with `GATHERX_IMAGE_TAG=<TAG>` and
`GATHERX_WEB_ROOT=/opt/gatherx/web/<TAG>` in `/opt/gatherx/.env`), bring the entire backend stack up
and confirm `api` is healthy **before** touching port `443`:

```sh
cd /opt/gatherx/app
docker compose -f compose.prod.yaml --env-file /opt/gatherx/.env up -d --wait postgres redis
docker compose -f compose.prod.yaml --env-file /opt/gatherx/.env build api
docker compose -f compose.prod.yaml --env-file /opt/gatherx/.env run --rm api \
  alembic -c /app/backend/alembic.ini upgrade head
docker compose -f compose.prod.yaml --env-file /opt/gatherx/.env up -d --no-build --wait worker beat api
docker compose -f compose.prod.yaml --env-file /opt/gatherx/.env ps
```

Only once `api` is `healthy`, stop the placeholder page (Section 5) and start production `nginx`:

```sh
docker compose -f /home/azureuser/placeholder/compose.yaml down
sudo ss -tulpn | grep ':443' || echo "port 443 is free"
docker compose -f compose.prod.yaml --env-file /opt/gatherx/.env up -d --no-build --wait nginx
```

If production `nginx` fails to start or Section 8 checks fail, follow Section 9C to stop `nginx`
and restore the placeholder page.

## 7. Later releases (with existing data)

Follow the strict migration order in `deploy-azure.md` §9 so an old worker or API never runs
against a migrated schema. Record the current release first so rollback knows what to restore:

```sh
cd /opt/gatherx/app
PREV_COMMIT=$(git rev-parse --short HEAD)
docker compose -f compose.prod.yaml --env-file /opt/gatherx/.env exec -T api \
  alembic -c /app/backend/alembic.ini current
```

1. **Back up the database** (stays on the VM only until step 7 checks pass):

   ```sh
   umask 077
   docker compose -f compose.prod.yaml --env-file /opt/gatherx/.env exec -T postgres \
     pg_dump -U gatherx -d gatherx -Fc > "/opt/gatherx/backups/pre-${PREV_COMMIT}.dump"
   ls -lh "/opt/gatherx/backups/pre-${PREV_COMMIT}.dump"
   ```

2. **Pull the new commit, upload Web assets (Section 4), update `GATHERX_IMAGE_TAG` and
   `GATHERX_WEB_ROOT` in `/opt/gatherx/.env`, and build the new image** (leave the previous image
   tag and previous Web directory intact for rollback):

   ```sh
   git fetch origin
   git checkout <NEW_TAG>
   docker compose -f compose.prod.yaml --env-file /opt/gatherx/.env build api
   ```

3. **Stop API and Beat** so no new tasks are queued:

   ```sh
   docker compose -f compose.prod.yaml --env-file /opt/gatherx/.env stop api beat
   ```

4. **Drain Celery queues and active tasks, then stop the worker:**

   ```sh
   # Wait until all four queues report 0 and active tasks are empty
   for q in default notifications compute email; do
     echo -n "$q: "
     docker compose -f compose.prod.yaml --env-file /opt/gatherx/.env exec -T redis \
       redis-cli LLEN "$q"
   done
   docker compose -f compose.prod.yaml --env-file /opt/gatherx/.env exec -T worker \
     celery -A gatherx.worker.celery_app inspect active
   docker compose -f compose.prod.yaml --env-file /opt/gatherx/.env stop worker
   ```

5. **Run migrations as a one-off job with the new image:**

   ```sh
   docker compose -f compose.prod.yaml --env-file /opt/gatherx/.env run --rm api \
     alembic -c /app/backend/alembic.ini upgrade head
   ```

6. **Start the new worker and Beat:**

   ```sh
   docker compose -f compose.prod.yaml --env-file /opt/gatherx/.env up -d --no-build --wait worker beat
   ```

7. **Start API and Nginx, run Section 8 checks, then delete the temporary dump:**

   ```sh
   docker compose -f compose.prod.yaml --env-file /opt/gatherx/.env up -d --no-build --wait api nginx
   docker compose -f compose.prod.yaml --env-file /opt/gatherx/.env logs --tail=50 worker
   ```

   Only after Section 8 passes and worker logs show no unregistered-task errors:

   ```sh
   rm -f "/opt/gatherx/backups/pre-${PREV_COMMIT}.dump"
   ```

## 8. Post-release verification checklist

Run these checks after every release (and against the local rehearsal stack before deploying):

- [ ] **Health & Cloudflare edge:** `curl -I https://gatherx.me/health/ready` returns `200` (with
      `server: cloudflare` on live). `curl -I "https://www.gatherx.me/login?next=%2F"` returns
      `301` with `Location: https://gatherx.me/login?next=%2F`. From a non-Cloudflare IP,
      `curl -I --max-time 5 http://<VM_IP>` and `https://<VM_IP>` time out (NSG check on live).
- [ ] **SPA fallback & static assets:** `GET /login` and `GET /status` return `200` (`index.html`);
      `GET /assets/does-not-exist.js` returns `404`.
- [ ] **Android APK download (`/download/`):** When no APK is published, `GET /download/` and
      `GET /download/missing.apk` return `404` (never `index.html`). When an APK is published (see
      Section 4A), `GET /download/` returns `302` to `/download/<versioned>.apk` with
      `Cache-Control: no-store, no-cache, must-revalidate`, `CDN-Cache-Control: no-store`, and
      `Cloudflare-CDN-Cache-Control: no-store`; `GET /download/<versioned>.apk` returns `200` with
      `Content-Type: application/vnd.android.package-archive`; `GET /download/latest.conf` returns
      `404`.
- [ ] **API docs disabled:** `/docs`, `/docs/oauth2-redirect`, `/redoc`, and `/openapi.json` all
      return `404` both through Nginx and directly against the `api` container.
- [ ] **Security headers & CSP:** HTML responses carry `X-Content-Type-Options: nosniff`,
      `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, and the production
      `Content-Security-Policy`; `/media/` returns `Content-Security-Policy: default-src 'none'; frame-ancestors 'none'`
      without duplicate headers; `/share/` returns one `Referrer-Policy: no-referrer`.
- [ ] **Auth rate limit & client IP:** Bursting `/api/v1/auth/csrf` past the Nginx limit returns
      `429` with JSON error code `RATE_LIMITED`.
- [ ] **Non-root media volume:** `api` runs as `uid=10001 (gatherx)`, can upload an avatar/banner
      into `/app/media`, serves it via `/media/...` with `200`, and returns `404` for unauthorized
      or missing files.
- [ ] **Share preview:** `GET /share/activity/<slug>` returns Open Graph HTML without venue
      address, coordinates, or participants.
- [ ] **Email via STARTTLS + SMTP AUTH:** Register a test account, confirm the worker delivers the
      verification email and password reset email over STARTTLS with login (on live, confirm Gmail
      "Show original" shows SPF, DKIM, and DMARC `PASS`).
- [ ] **WebSocket & INV-30:** Connect `/ws/me` with both a browser cookie ticket (`Origin:
      https://gatherx.me`) and an App Bearer ticket; confirm `ping` -> `{"type":"pong"}`, and
      confirm logout/revocation closes the socket immediately with code `1008`.
- [ ] **Worker & resources:** `docker compose -f compose.prod.yaml --env-file /opt/gatherx/.env ps`
      shows all six services healthy; worker logs show no unregistered-task errors; record
      `docker stats --no-stream` and `free -m` on the VM.

## 9. Rollback on failure

### 9A. Rollback when no migration ran

Use this if a build, container start, or smoke check failed before `alembic upgrade head` ran (or
the release contained no migration):

```sh
cd /opt/gatherx/app
git checkout <PREV_COMMIT>
# Edit /opt/gatherx/.env: restore GATHERX_IMAGE_TAG=<PREV_COMMIT> and GATHERX_WEB_ROOT=/opt/gatherx/web/<PREV_COMMIT>
docker compose -f compose.prod.yaml --env-file /opt/gatherx/.env up -d --no-build --wait worker beat
docker compose -f compose.prod.yaml --env-file /opt/gatherx/.env up -d --no-build --wait api nginx
```

Re-verify `/health/ready`, then delete the unused pre-migration dump if one was taken.

### 9B. Rollback after a migration ran

Do not rely on `alembic downgrade` alone when a migration may have altered data; restore the
pre-migration dump taken in Section 7 step 1:

```sh
cd /opt/gatherx/app

# 1. Stop application containers while keeping postgres and redis up
docker compose -f compose.prod.yaml --env-file /opt/gatherx/.env stop nginx api beat worker

# 2. Terminate remaining DB sessions and restore the pre-migration dump
docker compose -f compose.prod.yaml --env-file /opt/gatherx/.env exec -T postgres \
  psql -U gatherx -d postgres -c \
  "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = 'gatherx' AND pid <> pg_backend_pid();"

docker compose -f compose.prod.yaml --env-file /opt/gatherx/.env exec -T postgres \
  pg_restore --clean --if-exists --no-owner -U gatherx -d gatherx \
  < "/opt/gatherx/backups/pre-${PREV_COMMIT}.dump"

# 3. Only if the failed release queued tasks unknown to the old worker, clear Redis broker DB 0
# docker compose -f compose.prod.yaml --env-file /opt/gatherx/.env exec -T redis redis-cli FLUSHDB

# 4. Restore previous code, image tag, and Web directory
git checkout <PREV_COMMIT>
# Edit /opt/gatherx/.env: restore GATHERX_IMAGE_TAG=<PREV_COMMIT> and GATHERX_WEB_ROOT=/opt/gatherx/web/<PREV_COMMIT>

# 5. Start the previous release in order
docker compose -f compose.prod.yaml --env-file /opt/gatherx/.env up -d --no-build --wait worker beat
docker compose -f compose.prod.yaml --env-file /opt/gatherx/.env up -d --no-build --wait api nginx

# 6. Verify revision and health before deleting the dump
docker compose -f compose.prod.yaml --env-file /opt/gatherx/.env exec -T api \
  alembic -c /app/backend/alembic.ini current
curl -fsS https://gatherx.me/health/ready
```

Once the restored release is verified healthy, remove `/opt/gatherx/backups/pre-${PREV_COMMIT}.dump`.

### 9C. Restore the placeholder page (first-release failure)

If production `nginx` fails to start or the initial cutover fails, stop production `nginx` first,
confirm port `443` is free, then bring the placeholder container (`placeholder-web-1`) back up.
Never delete `/home/azureuser/placeholder/`:

```sh
cd /opt/gatherx/app
docker compose -f compose.prod.yaml --env-file /opt/gatherx/.env stop nginx
sudo ss -tulpn | grep ':443' || echo "port 443 is free"
docker compose -f /home/azureuser/placeholder/compose.yaml up -d
```

Then verify the placeholder responds again:

```sh
curl -I https://gatherx.me/
```

## 10. Local rehearsal

To rehearse `compose.prod.yaml` locally without touching the development `gatherx` stack or `.env`:

1. Build the Web bundle (`pnpm --filter web build`).
2. Generate a temporary rehearsal CA, a `gatherx.me` TLS certificate for Nginx, a `mailpit` TLS
   certificate (SAN `DNS:mailpit`) for Mailpit STARTTLS, an `smtp-auth` file (`rehearsal:<pw>`),
   an empty temporary directory for `GATHERX_DOWNLOAD_DIR`, and a temporary rehearsal env file with
   random passwords.
3. Run with an isolated project name (`gatherx-rehearsal`) and the rehearsal override
   `infra/deploy/compose.rehearsal.yaml` (publishes Nginx on `127.0.0.1:8443` and Mailpit UI on
   `127.0.0.1:18025`, and mounts the rehearsal CA via `SSL_CERT_FILE` so full STARTTLS verification
   runs):

   ```sh
   docker compose -p gatherx-rehearsal -f compose.prod.yaml -f infra/deploy/compose.rehearsal.yaml \
     --env-file <rehearsal-env> up -d --wait postgres redis mailpit
   docker compose -p gatherx-rehearsal -f compose.prod.yaml -f infra/deploy/compose.rehearsal.yaml \
     --env-file <rehearsal-env> build api
   docker compose -p gatherx-rehearsal -f compose.prod.yaml -f infra/deploy/compose.rehearsal.yaml \
     --env-file <rehearsal-env> run --rm api alembic -c /app/backend/alembic.ini upgrade head
   docker compose -p gatherx-rehearsal -f compose.prod.yaml -f infra/deploy/compose.rehearsal.yaml \
     --env-file <rehearsal-env> up -d --no-build --wait worker beat api nginx
   ```

4. Run the Section 8 checks against `https://gatherx.me:8443` (using `--resolve
   gatherx.me:8443:127.0.0.1` and the rehearsal CA).
5. Tear down only the rehearsal stack and its volumes:

   ```sh
   docker compose -p gatherx-rehearsal -f compose.prod.yaml -f infra/deploy/compose.rehearsal.yaml \
     --env-file <rehearsal-env> down -v
   ```

## 11. End the test and delete all resources

Follow `deploy-azure.md` §10:

1. Notify testers that the test has ended and ask them to uninstall the APK.
2. Export nothing and keep no backup; delete all data.
3. **Azure:** Virtual machines -> `vm-gatherx` -> **Stop** (confirm status reads
   `Stopped (deallocated)`). Then Resource groups -> `rg-gatherx-prod` -> **Delete resource
   group**. If Azure created `NetworkWatcherRG`, delete it too.
4. **Brevo:** Delete the sending domain, contacts list, SMTP key, and transactional logs (or close
   the account).
5. **Cloudflare:** Revoke the Origin Certificate (`SSL/TLS -> Origin Server`), delete DNS records or
   the zone, and disable Email Routing if used.
6. **Expo:** Revoke the Expo access token if one was configured.
7. **Owner's PC:** Delete downloaded logs or dumps, remove `~/.ssh/gatherx-key` if not reused, and
   confirm `gatherx.me` Auto-Renew remains off in Namecheap.
8. Record the deletion date and completed steps in `PLAN.md`.

## 12. Server commands (accounts, activities, attendance)

There is no admin page. The owner runs these over SSH, in the running `api` container (T-W8.05). They
need migration 0047 or later and a real terminal, so do **not** add `-T`:

```sh
cd /opt/gatherx/app
gx() { docker compose -f compose.prod.yaml --env-file /opt/gatherx/.env exec api python -m gatherx.cli "$@"; }

gx --help
gx deactivate-account <username or email>
gx restore-account <username or email>
gx take-down-activity <code>      # the 10 characters after /a/ in the activity's link
gx attendance <code>
```

1. Read what the command shows. The first three change something: they list the people and activities
   concerned and wait. Type the username or the code it asks for to go on, or press Enter to stop.
2. If somebody joins or leaves while you read, nothing is done and the new numbers are shown.
3. `Done.` means it is saved. When an activity is taken down, the members are told in the app and on the
   website only (and by push, on a phone that has it). **No email is sent.** The notices go out within
   about a minute; the `worker` must be running.
4. If it stops with an error, run the same command again: it finishes what is left. A deactivated
   account is refused from the first moment, also when the rest did not finish.

| Command | Cannot be undone |
|---|---|
| `deactivate-account` | The activities it hosts that have not started, and its places in others. **Restoring the account does not bring back activities or places.** |
| `restore-account` | Nothing. The person signs in again with the same password. |
| `take-down-activity` | The activity is cancelled and its photo deleted. If it has ended, it stays with its attendance, but only the host and the confirmed members can open it. |
| `attendance` | Changes nothing. |

- A deactivated person sees the same message as for a wrong password and gets no email about it. To
  delete their account they need it restored first.
- A running activity of a deactivated host goes on, and nobody can manage it. Take it down with its
  code if it must stop. Attendance that nobody confirms becomes `unknown` 24 hours after the end.
- The output shows names and an email address. Do not copy it into an issue, a PR or a chat.

Every run is in `audit_logs`, with ids and counts only:

```sh
docker compose -f compose.prod.yaml --env-file /opt/gatherx/.env exec postgres \
  psql -U gatherx -d gatherx -c \
  "SELECT created_at, action, entity_id, metadata, request_id FROM audit_logs ORDER BY created_at DESC LIMIT 20;"
```

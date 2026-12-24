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
| `/opt/gatherx/backups` | `azureuser:azureuser` `700` | Temporary pre-migration DB dumps; deleted once the migrated release passes checks |

The Linux VM login and file owner is `azureuser`. The PostgreSQL database role remains `gatherx`
(and the non-root container UID inside the backend image remains `gatherx`, uid `10001`).

Run every `docker compose` command below from `/opt/gatherx/app` with
`--env-file /opt/gatherx/.env`.

## 1. Provision the VM (Azure Portal and host setup)

1. **Generate the owner SSH key once on the PC** (outside the repository, with a passphrase):

   ```powershell
   ssh-keygen -t ed25519 -f $env:USERPROFILE\.ssh\gatherx_azure -C gatherx-test
   ```

2. **Create the VM in `portal.azure.com`** (Azure for Students):
   - Resource group: `gatherx-test-rg`, region **Southeast Asia** (or nearest allowed region).
   - VM: `gatherx-test`, Ubuntu Server 24.04 LTS (x64 Gen2), Trusted launch, size **Standard_B2s**
     (2 vCPU, 4 GiB), authentication SSH public key (`azureuser`), inbound ports **None**.
   - Disk: Standard SSD, 64 GiB, Delete with VM enabled.
   - Networking: Standard static public IP, new NSG `gatherx-test-nsg` (delete IP and NIC with VM).
   - Management: **auto-shutdown off** (worker and Beat run continuously during the test); tags
     `project=gatherx-test`.
   - NSG `gatherx-test-nsg` inbound rules:
     - Priority 100 (`allow-https`): TCP `443` from the Cloudflare IPv4 ranges
       (`https://www.cloudflare.com/ips-v4`). Do not open port `80`.
     - Priority 120 (`allow-ssh-owner`): TCP `22` from the owner's current IP only.

3. **Harden the host over SSH** (`ssh -i ~/.ssh/gatherx_azure azureuser@<VM_IP>`):

   ```sh
   sudo timedatectl set-timezone Asia/Kuala_Lumpur

   # 2 GiB swap file
   sudo fallocate -l 2G /swapfile
   sudo chmod 600 /swapfile
   sudo mkswap /swapfile
   sudo swapon /swapfile
   echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab

   # Key-only SSH for azureuser only (never AllowUsers gatherx, which would lock azureuser out)
   sudo tee /etc/ssh/sshd_config.d/90-gatherx.conf >/dev/null <<'EOF'
   PasswordAuthentication no
   KbdInteractiveAuthentication no
   PermitRootLogin no
   AllowUsers azureuser
   EOF
   sudo sshd -t && sudo systemctl reload ssh
   ```

   **Important:** Before closing the current SSH terminal, open a second terminal and confirm
   `ssh -i ~/.ssh/gatherx_azure azureuser@<VM_IP>` succeeds.

   ```sh
   # Host firewall (second layer behind NSG; only Nginx publishes a Docker port)
   sudo ufw default deny incoming
   sudo ufw default allow outgoing
   sudo ufw allow 22/tcp
   sudo ufw allow 443/tcp
   sudo ufw --force enable

   # Automatic security updates with 04:00 MYT reboot window
   sudo apt-get update
   sudo apt-get install -y unattended-upgrades ca-certificates curl gnupg
   sudo dpkg-reconfigure -plow unattended-upgrades
   sudo tee /etc/apt/apt.conf.d/51gatherx-unattended >/dev/null <<'EOF'
   Unattended-Upgrade::Automatic-Reboot "true";
   Unattended-Upgrade::Automatic-Reboot-Time "04:00";
   EOF
   ```

4. **Install Docker Engine and Compose plugin** (official Docker repository for Ubuntu 24.04):

   ```sh
   sudo install -m 0755 -d /etc/apt/keyrings
   curl -fsSL https://download.docker.com/linux/ubuntu/gpg | sudo gpg --dearmor -o /etc/apt/keyrings/docker.gpg
   sudo chmod a+r /etc/apt/keyrings/docker.gpg
   echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.gpg] https://download.docker.com/linux/ubuntu $(. /etc/os-release && echo "$VERSION_CODENAME") stable" \
     | sudo tee /etc/apt/sources.list.d/docker.list >/dev/null
   sudo apt-get update
   sudo apt-get install -y docker-ce docker-ce-cli containerd.io docker-compose-plugin
   sudo usermod -aG docker azureuser
   ```

   Log out and back in so group membership takes effect.

5. **Create `/opt/gatherx` directories and clone the repository:**

   ```sh
   sudo install -d -o azureuser -g azureuser -m 755 /opt/gatherx /opt/gatherx/web
   sudo install -d -o azureuser -g azureuser -m 700 /opt/gatherx/certs /opt/gatherx/backups
   git clone https://github.com/aaronLeow99/cp2_project.git /opt/gatherx/app
   ```

## 2. Domain, Cloudflare, and TLS certificates

1. Confirm `gatherx.me` has **Auto-Renew off** in Namecheap and uses the two Cloudflare
   nameservers.
2. In Cloudflare (`gatherx.me`):
   - **DNS:** `A` record `@` -> `<VM_IP>`, **Proxied** (orange cloud).
   - **SSL/TLS -> Overview:** **Full (strict)**.
   - **SSL/TLS -> Origin Server -> Create Certificate:** RSA 2048 for `gatherx.me` and
     `*.gatherx.me`. Save the certificate to `/opt/gatherx/certs/origin.pem` (`chmod 644`) and the
     private key to `/opt/gatherx/certs/origin.key` (`chmod 600`).
   - **SSL/TLS -> Edge Certificates:** Always Use HTTPS on; Minimum TLS 1.2; HSTS off for the short
     test.
   - **Network:** WebSockets on.
   - **Security:** Bot Fight Mode off (avoid challenging Android API calls).
   - **Caching -> Cache Rules:** Bypass cache for `/api/*`, `/ws/*`, and `/media/*` (origin
     verifies media authorization on every request, including conditional requests).
3. Before opening traffic, verify `infra/nginx/gatherx.conf` `set_real_ip_from` ranges still match
   `https://www.cloudflare.com/ips-v4` and `https://www.cloudflare.com/ips-v6`.

## 3. Email (Brevo) and `/opt/gatherx/.env`

1. Add Brevo's domain authentication DNS records in Cloudflare as **DNS only** (grey cloud):
   ownership `TXT @`, DKIM `CNAME` records (`brevo1._domainkey`, `brevo2._domainkey`), `SPF TXT @`
   (if requested by Brevo), and DMARC `TXT _dmarc` (`v=DMARC1; p=none; rua=mailto:<owner>`).
2. On the VM, generate strong secrets and create `/opt/gatherx/.env` (`chmod 600`):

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
ssh -i $env:USERPROFILE\.ssh\gatherx_azure azureuser@<VM_IP> "mkdir -p /opt/gatherx/web/<TAG>"
scp -i $env:USERPROFILE\.ssh\gatherx_azure -r frontend/web/dist/* azureuser@<VM_IP>:/opt/gatherx/web/<TAG>/
```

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
      `server: cloudflare` on live). From a non-Cloudflare IP, `curl -I --max-time 5 http://<VM_IP>`
      and `https://<VM_IP>` time out (NSG check on live).
- [ ] **SPA fallback & static assets:** `GET /login` and `GET /status` return `200` (`index.html`);
      `GET /assets/does-not-exist.js` returns `404`.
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
   and a temporary rehearsal env file with random passwords.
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
3. **Azure:** Virtual machines -> `gatherx-test` -> **Stop** (confirm status reads
   `Stopped (deallocated)`). Then Resource groups -> `gatherx-test-rg` -> **Delete resource
   group**. If Azure created `NetworkWatcherRG`, delete it too.
4. **Brevo:** Delete the sending domain, contacts list, SMTP key, and transactional logs (or close
   the account).
5. **Cloudflare:** Revoke the Origin Certificate (`SSL/TLS -> Origin Server`), delete DNS records or
   the zone, and disable Email Routing if used.
6. **Expo:** Revoke the Expo access token if one was configured.
7. **Owner's PC:** Delete downloaded logs or dumps, remove `~/.ssh/gatherx_azure` if not reused, and
   confirm `gatherx.me` Auto-Renew remains off in Namecheap.
8. Record the deletion date and completed steps in `PLAN.md`.

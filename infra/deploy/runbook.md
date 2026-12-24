# GatherX tester deployment

Use the owner's Azure account, the `gatherx.me` Cloudflare zone, and the short test period in the
[Azure plan](../../docs/plans/deploy-azure.md). The plan provides VM sizing, network setup, email
DNS, and the shutdown steps. Complete the pre-deploy checks before opening tester access.

## Provision the host

1. Create the VM and allow SSH only from the owner's IP. Allow TCP 443 only from the Cloudflare
   ranges in the Azure network security group. Enable unattended security updates and disable
   password and root SSH login as described in the Azure plan.
2. Point the proxied apex A record at the VM. Enable Full (strict), Always Use HTTPS, and
   WebSockets. Bypass the cache for `/api/*`, `/ws/*`, and `/media/*`. The origin verifies media
   access on each request, including conditional requests.
3. Place the Cloudflare origin certificate and key at `/opt/gatherx/certs/origin.pem` and
   `origin.key`. Keep the private key readable only by the owner. Confirm the proxy addresses
   against Cloudflare's [IPv4](https://www.cloudflare.com/ips-v4) and
   [IPv6](https://www.cloudflare.com/ips-v6) lists before making the origin reachable.
4. Keep the repository and the owner-only `.env` under `/opt/gatherx`. Set a unique
   `POSTGRES_PASSWORD` and `JWT_SECRET` there. For `DATABASE_URL`, use
   `postgresql+psycopg://gatherx:<URL-encoded password>@postgres:5432/gatherx`. Leave Redis on
   the Compose network. Set `GATHERX_IMAGE_TAG` to the release commit. Place the built Web
   assets under `frontend/web/dist/` or set `GATHERX_WEB_ROOT` to their directory.
5. Configure the email provider's sender DNS records in Cloudflare. In `.env`, set `SMTP_HOST`,
   `SMTP_PORT` (587 by default), `SMTP_STARTTLS=true`, `SMTP_USER`, `SMTP_PASSWORD`, and
   `MAIL_FROM`. Keep relay credentials in `.env` when switching providers.

## Release

Run from the repository root on the VM. On first release, start the two backing services:

```sh
docker compose -f compose.prod.yaml up -d --wait postgres redis
docker compose -f compose.prod.yaml build api
```

On a later release with data, first take a restricted backup as described in the Azure plan,
then build the new backend image. Stop the API and Beat. Drain all worker queues and active
tasks, then stop the worker. With PostgreSQL and Redis running, continue with the new image:

```sh
docker compose -f compose.prod.yaml run --rm api alembic -c /app/backend/alembic.ini upgrade head
docker compose -f compose.prod.yaml up -d --no-build --wait worker beat
docker compose -f compose.prod.yaml up -d --no-build --wait api nginx
```

Confirm `https://gatherx.me/health/ready`, reload a Web route, check the activity share preview
and media permissions, and verify that `/docs`, `/redoc`, and `/openapi.json` return 404. Register a
test account and verify and reset its password through the relay. Confirm that an App login can
open `/ws/me` and that a revoked login is disconnected. Check that the worker queues drain and
that SMTP delivers with aligned SPF, DKIM and DMARC. Run the release smoke checks in the Azure
plan before sending the APK or Web address to testers.

## End the test

Tell testers to uninstall the APK. Follow section 10 of the Azure plan to deallocate the VM,
remove the test resource group and its data, revoke the Cloudflare origin certificate, remove
the email sending domain and credentials, and revoke the Expo token if one was configured.
Record the date and steps in the deployment handover.

# Stage 1 — Foundation

Validate the reduced Stage 1 requested by the project owner. Python 3.14 is the baseline. Use PostgreSQL 16 with PostGIS, Redis 7, an empty Alembic revision, and one readiness screen per client.

## Milestones

- [x] S1.1–S1.3: Scaffold, data services and API. Verify settings, HTTP responses and actual service pings.
- [x] S1.4–S1.6 local checks: Ruff, mypy and pytest passed. A fresh database upgraded to the baseline and both generated artifacts reproduced byte-for-byte.
- [x] S1.7 and local S1.8 checks: Web production build, Expo configuration and type check, and Android JS bundle export.
- [ ] S1.8 device demo (deferred by the owner): build and run on a USB Android device when needed.
- [x] T-6.05: Run the oracle and edge-case tests before adding the implementation. Run the same tests afterward.
- [x] Browser demo: Edge rendered `db ok, redis ok` from live services.
- [ ] Verify GitHub Actions on main after the changes are published there.

## Decisions

- Phase 1 uses the owner's reduced scope: no Mailpit or identity schema in Stage 1.
- Keep the PostGIS and btree_gist extensions and Redis noeviction in development.
- Serve the web request through the Vite development proxy. Use adb reverse for the Android API and Metro ports.
- Keep login, research configuration and pilot decisions outside this stage.

## Verification

Use `make lint`, `make test`, `make migrate`, `make gen-client`, and the client build and type-check commands documented in README. CI uses live PostgreSQL and Redis services. Device and main-branch evidence are reported separately.

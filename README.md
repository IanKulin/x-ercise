# X-ercise

This is a web app for timing 'sets' of exercises and keeping track of when they have been completed.

## Features

- **Exercise Set Management**: Create and organize custom exercise sets with multiple exercises
- **Timed Workouts**: Run exercise sets with configurable timing intervals for each exercise
- **Visual Guidance**: Add images to exercises to demonstrate proper form and technique
- **Completion Tracking**: Automatically record when you complete exercise sets
- **Progress History**: View your completion history and track workout consistency over time
- **Import/Export**: Share exercise sets by importing and exporting set configurations
- **Admin Dashboard**: Manage all your exercise sets from a centralized admin interface
- **User-Specific Tracking**: Track completions by username to support multiple users

## Configuration

Copy `.env.example` to `.env` and adjust:

| Variable      | Default | Notes                                                                                                                                   |
| ------------- | ------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `PORT`        | `3000`  | Port to listen on                                                                                                                       |
| `DB_DIR`      | `data`  | Directory holding `app.db` (created if missing). `:memory:` gives an in-memory database, used by tests                                  |
| `TRUST_PROXY` | none    | **Required**; the app refuses to start without it. `1` behind a single reverse proxy, `0` if exposed directly to clients                |
| `ALLOW_HTTP`  | unset   | Set to `1` to serve over plain HTTP with no TLS. Drops the CSP `upgrade-insecure-requests` directive and HSTS; leave unset behind HTTPS |
| `NODE_ENV`    | unset   | Unset means production; set `development` for stack traces                                                                              |

`DATABASE_PATH` is no longer used; use `DB_DIR`.

## Upgrading: database file rename

The database file was renamed from `x-ercise.db` to `app.db`. On startup, if `DB_DIR` contains `x-ercise.db` (and no `app.db`), the app renames it, along with any `-wal` and `-shm` files, to `app.db` and logs `Migrated legacy database …`. Nothing is copied or overwritten, and the step is skipped once `app.db` exists.

With Docker Compose, `./data` is bind-mounted, so the rename happens in place on the host. **Back up `data/` before the first start of the new version**, as the rename can't be undone automatically. To roll back, stop the app and rename `app.db` back to `x-ercise.db`.

## Development

```bash
npm install
cp .env.example .env
npm run dev          # watch mode
npm run typecheck && npm run lint
npm run test:unit
npx playwright install chromium   # first time only
npm run test:e2e     # runs its own server on port 3100 with DB_DIR=data/test
```

## Docker

`npm run docker:build` builds a `linux/amd64` image tagged with the `package.json` version and `latest`; `npm run docker:push` pushes both. `docker-compose.yml` reads `.env` (so set `TRUST_PROXY`) and bind-mounts `./data`, which holds both `app.db` and uploaded images (`$DB_DIR/images/exercises`). The image runs as the non-root `node` user and has a `/health` healthcheck.

Uploaded images previously lived in `public/images/exercises`; they are now under `$DB_DIR/images/exercises` (`data/images/exercises` by default).

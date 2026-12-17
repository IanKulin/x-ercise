# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

X-ercise is a web application for timing sets of exercises and tracking when they have been completed. Users can run exercise sets with timed intervals and track their progress over time.

The project follows the conventions in `docs/SSR_Playbook.md` (applied by `docs/CHORE_UPDATE-TO-PLAYBOOK.md`), with the deviations listed at the end of this file.

## Tech Stack

- **Runtime**: Node.js with native TypeScript execution (Node 26, no flag)
- **Framework**: Express 5 (note: using v5, not v4)
- **Security**: Helmet (default CSP, so no inline scripts/styles), `express-rate-limit`
- **Database**: SQLite via better-sqlite3
- **Views**: EJS templates
- **Unit tests**: Node.js built-in test runner (`node:test`)
- **E2E tests**: Playwright (`@playwright/test`), Chromium
- **Type checking**: TypeScript (compile-time only, via `tsc --noEmit`)
- **Lint/format**: ESLint 10 (flat config, Prettier last), Prettier

## Commands

```bash
npm start              # Start server (node --env-file=.env src/server.ts)
npm run dev            # Start with --watch
npm run typecheck      # tsc --noEmit
npm run lint           # eslint . --fix
npm run format         # Prettier
npm test               # Alias for test:unit
npm run test:unit      # node:test over tests/unit/**/*.test.ts (in-memory DB)
npm run test:e2e       # Playwright (spawns its own server on port 3100)
npm run docker:build   # linux/amd64 image, tagged <package version> and latest
npm run docker:push    # Pushes both tags
```

Run a single unit test file:

```bash
DB_DIR=:memory: TRUST_PROXY=0 node --test tests/unit/validation.test.ts
```

First-time E2E setup: `npx playwright install chromium`.

CI order (`.github/workflows/ci.yml`): install, `playwright install chromium`, `typecheck`, `lint`, `test:unit`, `test:e2e`. Node runs TypeScript without checking it, so typecheck and lint must run on their own.

## Configuration

Copy `.env.example` to `.env`.

| Variable      | Default | Notes                                                                                                 |
| ------------- | ------- | ----------------------------------------------------------------------------------------------------- |
| `PORT`        | `3000`  | Listen port                                                                                           |
| `DB_DIR`      | `data`  | Directory holding `app.db`; `:memory:` gives an in-memory DB (unit tests)                             |
| `TRUST_PROXY` | none    | **Required**, the app fails closed without it. `1` behind one proxy, `0` if exposed directly          |
| `ALLOW_HTTP`  | unset   | `1` serves plain HTTP: drops CSP `upgrade-insecure-requests` and HSTS. Unset = secure Helmet defaults |
| `NODE_ENV`    | unset   | Unset means production; `development` shows stack traces                                              |

## Architecture

### Structure

- `src/app.ts`: `createApp()` factory. No side effects: no `listen`, no signal handlers, no DB open. Import-safe for tests.
- `src/server.ts`: entry point. Opens the DB, listens, handles `EADDRINUSE`, graceful `SIGTERM`/`SIGINT` shutdown, fatal-error handlers.
- `src/db.ts`: `openDbs()` / `closeDbs()` / `pingAppDb()`, schema, and all SQL as named `db*` functions. Routes contain no SQL.
- `src/validation.ts`: pure validators (`isValidSlug`, `isValidImageSlug`, `slugify`, `validateImportData`).
- `src/completions.ts`: pure `withCompletions()` merge used by the home page.
- `src/trustProxy.ts`, `src/errors.ts` (`httpError`), `src/logger.ts`, `src/types.ts`.
- `src/routes/public.ts`, `src/routes/admin.ts`, `src/routes/health.ts`: plain `Router` exports.
- `src/middleware/upload.ts`: multer config and image deletion.
- `views/`, `public/` (CSS is content-hashed at boot and cached immutably; JS lives in `public/js/` because CSP blocks inline scripts).

### Database Schema

1. **exercise_sets**: set metadata (name, slug, timestamps)
2. **exercises**: individual exercises, foreign key to exercise_sets (cascade delete; `foreign_keys = ON` is set)
3. **completions**: when users complete sets (set_slug, username, completed_at)

Key constraints:

- `exercise_sets.slug` must be unique
- Indexed on: `exercise_sets.slug`, `exercises.set_id`, `exercises.position`

### Database Configuration

`openDbs()` in src/db.ts opens `${DB_DIR}/app.db` (WAL, `busy_timeout = 5000`, `foreign_keys = ON`) and creates the directory if needed. If `x-ercise.db` exists and `app.db` doesn't, it is renamed (with `-wal`/`-shm`) on boot. `DATABASE_PATH` is retired.

### Routes

- **src/routes/public.ts**
  - `GET /` - Home page listing all sets with completion stats
  - `GET /set/:slug` - Exercise runner page
  - `POST /completions` - Record a completion (form-encoded; JSON response)

- **src/routes/admin.ts** (all forms, Post/Redirect/Get; validation errors re-render the form with input preserved)
  - `GET /admin` - Dashboard
  - `GET /admin/sets/new`, `GET /admin/sets/:id/edit` - Forms
  - `POST /admin/sets` - Create (multipart, images uploaded in the same form)
  - `POST /admin/sets/:id` - Update
  - `POST /admin/sets/:id/delete` - Delete
  - `POST /admin/sets/import` - Import JSON (multipart)
  - `GET /admin/sets/:id/export` - Export JSON download

- **src/routes/health.ts**: `GET /health` returns `{ app_okay, database_okay }` (200/503), mounted before the global limiter with its own limiter.

Errors: handlers throw `httpError(status, message)`; the shared handler at the bottom of `app.ts` logs, renders `views/error.ejs` (or JSON for `Accept: application/json`), and hides internals for 5xx unless `NODE_ENV=development`.

### Data Flow Patterns

**Home Page Query Optimization**: two queries, no N+1:

1. `dbListSetsWithCounts()`: all sets with exercise counts via LEFT JOIN
2. `dbGetCompletionsForUser()`: all completions for the user in one query
3. `withCompletions()` builds a Map for O(1) lookup and enriches the sets

**Set Management**: `dbCreateSet` / `dbUpdateSet` / `dbDeleteSet` are transactional:

1. Insert/update set record
2. Delete all existing exercises (on update)
3. Insert all exercises with position ordering
4. Orphaned exercise images are cleaned up afterwards (on update/delete)

### File Upload System

Exercise images are handled by src/middleware/upload.ts:

- Uses multer with disk storage
- Uploads to `${DB_DIR}/images/exercises/` (served at `/images`; see `src/paths.ts`)
- Two-step process: temp filename → rename to imageSlug
- Validates imageSlug format (alphanumeric, hyphens, underscores only)
- Deletes old images when imageSlug changes
- Max file size: 5MB
- Allowed types: JPEG, PNG, WebP, GIF
- multer errors go through the shared error handler as 400s

## Testing

**Unit** (`tests/unit/*.test.ts`, `node:test`): pure modules (`validation`, `completions`) are tested directly. `routes.test.ts` imports `createApp()`, listens on an ephemeral port, and uses an in-memory DB (`DB_DIR=:memory:`) seeded via `seedTestData()` in `tests/unit/seed-test-data.ts`. The `test:unit` script passes an explicit quoted glob because bare `node --test` doesn't discover `.ts` files and would silently pass.

When writing unit tests:

- Use `describe()` and `it()` from `node:test`, `assert` from `node:assert`
- Put pure logic in its own module so it can be tested without a server
- Clean up test-specific data in individual tests
- Close the db and server in `after()`

**E2E** (`tests/e2e/*.spec.ts`, Playwright): `globalSetup` wipes `data/test/`, spawns `node src/server.ts` with `PORT=3100` and `DB_DIR=data/test`, polls `/health`, and records the pid; `globalTeardown` kills it. Do not use Playwright's `webServer` (it races the wipe). Specs share one server and DB, so each spec creates its own uniquely-slugged data (`tests/e2e/helpers.ts`) rather than relying on another spec. Scope submit-button selectors to their form (`#setForm button[type="submit"]`).

Uploaded images go to `${DB_DIR}/images/exercises`, so E2E uploads land in `data/test/` and are wiped each run.

## Intentional deviations from the playbook

- **Integer autoincrement IDs** instead of time-prefixed hex. Slugs are the public identifiers, and changing PKs would force a data migration for no functional gain.
- **`multer` for uploads, with images stored in `${DB_DIR}/images/exercises`.** The playbook does not cover file uploads; keeping images under `DB_DIR` means the bind-mounted `data/` holds everything.
- **Stricter tsconfig flags** (`noUncheckedIndexedAccess`).
- **`test:unit` sets `DB_DIR=:memory:` and `TRUST_PROXY=0` inline** instead of `--env-file=.env`, so unit tests never touch the real database and work without a `.env`.
- **Docker runs as the non-root `node` user** (the playbook doesn't forbid it).
- **Auth/CSRF is deferred.** Admin is unauthenticated; `TODO(auth)` comments mark the form handlers that need CSRF.

## Git

The agent must not perform any mutating git operations: no `git add`, `commit`, `push`, `pull`, `merge`, `rebase`, `reset`, `checkout`/`switch` (branch or file changes), `stash`, `tag`, `cherry-pick`, `rm`/`mv`, or `gh` commands that create or change PRs, issues, or branches. Read-only commands (`git status`, `diff`, `log`, `show`, `blame`) are fine. The user does all staging, committing, and branching. When a unit of work is done, say so and let the user commit it.

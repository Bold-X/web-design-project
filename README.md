# CarCare — Car Maintenance and Service Booking System

CSE362c / CSE5531 ServiceHub project, Fall 2026 · Domain: automotive maintenance and repair services.

Car owners browse a fixed-price service menu, book a free service bay or send a repair request, and follow
their car through the workshop. Workshop staff run a job board, move jobs through the workflow with notes the
owner can see, and keep the service menu up to date.

## Prerequisites

| Tool | Version | Check |
|------|---------|-------|
| Node.js | **22.13 or newer** (tested on 24.21.0, Windows 11) | `node -v` |
| npm | comes with Node | `npm -v` |
| Chrome or Edge | any current version, only for `npm run capture-ui` | — |

There are **no npm packages to install**. The server uses only Node's built-in modules
(`node:http`, `node:sqlite`, `node:crypto`, `node:test`).

## Setup and run (tested)

```bash
git clone <your-repo-url> carcare
cd carcare
npm start
```

Open <http://localhost:3000>.

On the first start the database `data/carcare.db` is created and seeded with the service menu, one staff
account, two customers and four sample jobs. The generated passwords are written to
`data/dev-credentials.txt` (git-ignored). To choose your own instead, set them before the first start:

```bash
# macOS / Linux
SEED_ADMIN_PASSWORD=choose-one-1 SEED_CUSTOMER_PASSWORD=choose-two-2 npm start
# Windows PowerShell
$env:SEED_ADMIN_PASSWORD="choose-one-1"; $env:SEED_CUSTOMER_PASSWORD="choose-two-2"; npm start
```

| Account | Email | Role |
|---------|-------|------|
| Workshop desk | `admin@carcare.local` | admin |
| Sam Rivera | `sam@carcare.local` | customer |

Other commands:

| Command | What it does |
|---------|--------------|
| `npm test` | Runs all 60 automated tests (unit, HTTP integration, business rule, security, persistence, static accessibility) on a temporary database |
| `npm run evidence` | Regenerates the HTTP, validation and security transcripts in `evidence/` and the latest test log |
| `npm run capture-ui` | Regenerates the screenshots in `evidence/ui/` with headless Chrome/Edge |
| `npm run reset` | Deletes `data/carcare.db` and reseeds it |
| `npm run dev` | Starts the server and restarts it when files change |

Configuration (all optional): `PORT` (default 3000), `HOST` (default 127.0.0.1), `SHOP_TZ` (IANA time zone
used for "today", default: the server's zone), `CARCARE_DB` (database path), `COOKIE_SECURE=1` (send the session
cookie only over HTTPS).

Data survives restarts: stop the server with Ctrl+C, run `npm start` again, and every booking, status change
and service edit is still there (verified by `tests/persistence.test.js`).

## The three user journeys

### J1 — Browse and inspect the service menu (visitor, no sign-in)
1. Open <http://localhost:3000>. The service menu loads from `GET /api/services`.
2. Type `brake` in **Search services** → the list updates (`GET /api/services?q=brake`).
3. Choose **Sort by → Price: low to high** and click the **Brakes** chip to filter.
4. Click a service name → a dialog shows price, time in bay and what is included (`GET /api/services/:id`).
5. The **Bay board** on the right shows tomorrow's free bays (`GET /api/availability?date=…`).

### J2 — Book a service or send a repair request (customer)
1. Click **Book** on a service (or **Book** in the top bar). Sign in as `sam@carcare.local` when asked.
2. Pick **Scheduled service** or **Repair request**, fill in the car (or press **Use this car**), pick a date
   and a free drop-off slot. The job card on the right fills in as you type.
3. Press **Send booking** → `POST /api/bookings`. The server validates every field, checks the date window,
   the Sunday closure and that a bay is still free, then stores the booking and its first log entry.
4. You get a reference such as `CC-1005`. **Track this job** opens the tracker; **My garage** lists all jobs.
5. Try booking a full slot or submitting empty fields to see the 409 / 422 errors shown next to the fields.

### J3 — Progress a job (workshop admin)
1. Sign out, sign in as `admin@carcare.local`. The **Workshop board** opens with counters per status.
2. Search `CC-1005` (or a plate) and open the job.
3. Under **Workshop controls** choose **Confirm booking**, add a note, press **Update job**
   (`PATCH /api/bookings/CC-1005/status`). Repeat: **Car is in the bay** → **Job done, ready to collect**.
   Only moves allowed by the workflow are offered, and the server rejects any other with 409.
4. Sign back in as the customer: the tracker shows each step and note.
5. **Menu editor** (admin): add, edit, archive and delete services.

## Project layout

```
server/            HTTP server, routes, validation, business rules, security, SQLite schema and seed
  routes/          auth.js, services.js, bookings.js
public/            index.html, css/styles.css, js/ (store, router, api client, views/)
tests/             node:test suites, run with npm test
scripts/           collect-evidence.js, capture-ui.js
evidence/          ui/  http/  validation/  quality/  security/
docs/              scope, state plan, API contract, security, diagnosis, accessibility, report, demo script
slides/            presentation (CarCare-presentation.pptx)
data/              SQLite database and generated dev credentials (both git-ignored)
```

## Documents

- [docs/scope.md](docs/scope.md) — one-page scope, roles, journeys, business rules (M0)
- [docs/state-plan.md](docs/state-plan.md) — interaction and state plan (M1/M2)
- [docs/api.md](docs/api.md) — HTTP contract: routes, methods, status codes, validation
- [docs/security.md](docs/security.md) — threats, controls and the test that verifies each one
- [docs/diagnosis.md](docs/diagnosis.md) — defects D1–D3 with before/after evidence, insufficient-evidence case
- [docs/accessibility.md](docs/accessibility.md) — accessibility and compatibility checks
- [docs/CarCare-Project-Report.docx](docs/CarCare-Project-Report.docx) — final report on the course template (Word)
- [docs/REPORT.md](docs/REPORT.md) — the same report in Markdown
- [docs/demo-script.md](docs/demo-script.md) — 8-minute demo script
- [slides/CarCare-presentation.pptx](slides/CarCare-presentation.pptx) — slides

## Submitted version

Final tag: `v1.1.0`. Record the hash with `git rev-parse v1.1.0` and make sure every team member demos this exact version.

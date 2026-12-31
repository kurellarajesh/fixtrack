# FixTrack

Facility maintenance work orders with **SLA timers, automatic escalation** and a full audit timeline.

People report problems in a building; managers assign them to technicians; every ticket carries a response deadline and
a resolution deadline set by its priority. Tickets that miss a deadline are escalated automatically, and everything that
happens is recorded on the ticket.

## The problem
Maintenance requests usually live in email threads and spreadsheets, so nobody can tell what is overdue, who owns it, or
whether urgent items were handled in time. FixTrack makes ownership, deadlines and history explicit.

## What is built

| Area | Features |
|---|---|
| **Auth & security** | Registration, JWT login, rotating refresh tokens with reuse detection, logout, forgot/reset password (single-use, 1-hour links), change password, profile, rate-limited sign-in, role-based access control |
| **Tickets** | Report a problem; role-scoped list with filters, search, sorting and paging; detail page with a timeline; comments |
| **Workflow** | A state machine (Submitted, Assigned, In progress, On hold, Resolved, Closed, Cancelled) with who-may-do-what rules and required reasons; reopen; requester confirmation |
| **SLA** | Priority-based response and resolution deadlines, editable by an admin; the clock **pauses while on hold**; priority changes recompute deadlines |
| **Escalation** | An idempotent background sweep: level 1 when nobody was assigned in time, level 2 when the resolution deadline passes; resolved tickets auto-close after 72 hours |
| **Assignment** | Manual, ranked suggestions, or one-click auto-assign (specialty match, then priority-weighted workload) |
| **Notifications** | In-app notifications with a live unread badge, plus email for assignments and escalations |
| **Dashboard** | Role-scoped statistics: status and priority counts, overdue and escalated totals, SLA compliance, average resolution time, tickets per day, busiest buildings, technician workload |
| **Admin** | Users and roles, buildings (deactivate, never delete), SLA targets |
| **Assistant** | A simple chat assistant (no RAG) behind a swappable provider: Ollama + Gemma 3, or an `echo` stub |
| **Docs** | Interactive Swagger UI at `/api/docs`, kept honest by tests |

## Tech stack and key decisions

| Concern | Choice | Why |
|---|---|---|
| Backend | Node.js 22, TypeScript (strict), Express 5 | Type safety end to end; Express 5 forwards async errors to the error handler |
| Database | MySQL 8 with **Knex.js** and mysql2 | Real SQL migrations, foreign keys and `CHECK` constraints, no generated client |
| Validation | Zod | One schema validates input and types the handler |
| Auth | JWT access tokens (15 min) + opaque refresh tokens stored as SHA-256 hashes | Revocable sessions; a stolen, already-rotated token is detected |
| Frontend | React 19, Vite, TypeScript, React Router | Minimal role-aware UI |
| Tests | Vitest, Supertest (backend, against a real MySQL test database), Testing Library (frontend) | Tests exercise real SQL, constraints and transactions |

**Why Knex and not Prisma?** Prisma was evaluated first. Its engine binaries are downloaded from a host that was not
reachable in the environment this project was built in, so it could not be run or tested there. Rather than ship
untested database code, the project uses Knex, which needs no downloaded binaries. The repository layer isolates all SQL,
so switching ORM later would be contained.

**Why no Redis or job queue?** The SLA sweep is a pure function `runSlaSweep(now)` that reads deadlines from the
database and re-checks each ticket under a row lock, so it is idempotent and a restart loses nothing. A queue would add
infrastructure without solving a problem this size has.

## Architecture
```
React (Vite) --/api--> Express API --> MySQL
                         |-- routes -> services -> repositories (SQL via Knex)
                         |-- SLA sweep (scheduled, idempotent)
                         '-- chat provider (Ollama or echo)
```
More detail, diagrams and the data model: [docs/architecture.md](docs/architecture.md).

## Roles

| | Requester | Technician | Manager | Admin |
|---|:-:|:-:|:-:|:-:|
| Report a problem, comment on tickets they can see | yes | yes | yes | yes |
| See their own tickets | yes | assigned + own | all | all |
| Start, hold, resolve assigned tickets | | yes | yes | yes |
| Confirm a fix or reopen | own tickets | | yes | yes |
| Assign, set priority, cancel | | | yes | yes |
| Users, buildings, edit SLA targets | | | | yes |

New accounts are always Requesters; only an admin can promote them.

## Run it locally (Windows / PowerShell)

Prerequisites: Node.js 20+ (22 recommended), MySQL 8, Git.

**1. Database** (MySQL Workbench or the `mysql` shell)
```sql
CREATE DATABASE fixtrack CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
```

**2. Backend**
```powershell
cd backend
npm install
copy .env.example .env      # then edit DB_USER, DB_PASSWORD and JWT_SECRET
npm run migrate             # create the tables
npm run seed                # optional demo data; prints the demo logins
npm run dev                 # http://localhost:4000  (Swagger: /api/docs)
```
Generate a `JWT_SECRET` with: `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`

> **MySQL 8 login note:** MySQL 8 uses `caching_sha2_password`. Over a plain local connection the driver needs
> `DB_ALLOW_PUBLIC_KEY_RETRIEVAL=true` (already set in `.env.example`; fine on your own machine). For a remote database
> use `DB_SSL=true` instead.

**3. Frontend** (in a second terminal)
```powershell
cd frontend
npm install
npm run dev                 # http://localhost:5173 (proxies /api to the backend)
```

**4. Optional extras.** Password-reset and escalation emails are printed to the backend log unless you set the `SMTP_*`
variables. The assistant answers with the `echo` stub by default; for a real model install [Ollama](https://ollama.com), run
`ollama pull gemma3`, and set `CHATBOT_PROVIDER=ollama`.

Demo logins after `npm run seed` (password `Demo-Pass#2026`): `admin@demo.local`, `manager@demo.local`,
`plumber@demo.local`, `electrician@demo.local`, `hvac@demo.local`, `priya@demo.local`, `ravi@demo.local`.

## Tests
```powershell
cd backend  ; npm test       # 226 tests (needs MySQL; uses the fixtrack_test database)
cd frontend ; npm test       # 118 tests
```
Also included: `frontend/scripts/contract_smoke.mjs` replays the exact requests the React pages send against a running,
seeded API (56 checks).

## Design decisions worth knowing
- **The workflow is data, not scattered `if`s.** `workOrder.stateMachine.ts` is a pure function table, tested exhaustively.
  The frontend mirrors it only to decide which buttons to show; the server re-checks every move.
- **The SLA clock is arithmetic, not a timer per ticket.** Deadlines are stored on the ticket. Holding a ticket records when
  the hold started; resuming moves both deadlines later by exactly that time.
- **Actions on one ticket are serialized** with a row lock, so a manager cancelling while a technician resolves cannot interleave.
- **A ticket you may not see is "not found", not "forbidden"**, so its existence is not revealed.
- **Refresh-token reuse detection** only triggers for a token that was already rotated; a token revoked by logout or a
  password change is simply invalid and does not end other sessions.
- **Errors share one JSON shape** `{ error: { code, message, details } }`, and validation details are `[{ field, message }]`.

## Known limitations
- Not deployed; there is no Docker setup and no CI pipeline yet.
- Deadlines use calendar time, not business hours.
- JWTs are kept in `localStorage` (simple, but exposed to XSS); rotation and reuse detection limit the damage.
- The Ollama provider is covered by tests with a mocked server, not against a live model.
- The UI is covered by unit tests, a production build and the API contract check; it has not been through browser automation.
- Tickets cannot be edited after creation (comments and the timeline carry later detail), and there are no file attachments.
- The sweep runs inside each API process. Running several instances is safe (row locks make it idempotent) but redundant.

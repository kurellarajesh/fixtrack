# FixTrack: design

FixTrack is a facility maintenance work-order system. People report problems in a building; managers assign them to
technicians; every ticket carries an **SLA clock** (response and resolution deadlines by priority); tickets that miss their
deadline are **escalated automatically**; and everything is recorded in an audit timeline.

## Why this project
Maintenance requests usually live in email threads and spreadsheets, so nobody can tell what is overdue, who owns it, or
whether urgent items were handled in time. FixTrack makes ownership, deadlines and history explicit.

## Stack and the decisions behind it
| Concern | Choice | Why |
|---|---|---|
| Runtime / language | Node.js 22, TypeScript (strict) | Type safety across API, services and tests |
| HTTP | Express 5 | Async errors propagate to the error handler natively |
| Database | MySQL 8 via **Knex.js** + mysql2 | Real SQL migrations and foreign keys, no generated client or downloaded binaries. (Prisma was evaluated; its engine download is not reachable in the build environment, so it could not be run or tested.) |
| Validation | Zod | One schema validates input and types the handler |
| Auth | JWT access token (15 min) + rotating opaque refresh token stored hashed in the DB | Revocable sessions; refresh theft is detectable |
| Passwords | bcryptjs | Pure JS, no native build step on Windows |
| Logging | pino / pino-http | Structured JSON logs with request ids |
| Tests | Vitest + Supertest against a real MySQL test database | Tests exercise real SQL, constraints and transactions |
| Frontend | React + Vite + TypeScript | Minimal, role-aware UI |
| Background work | In-process scheduler calling a pure, clock-injected `runSlaSweep(now)` | No Redis needed: the sweep is idempotent and reads deadlines from the DB, so a restart loses nothing |

## Layering (backend)
```
routes -> controllers (HTTP only) -> services (rules, transactions) -> repositories (SQL via Knex)
```
Each feature is a folder under `src/modules/<feature>/`.

## Roles
| Role | Can |
|---|---|
| REQUESTER | create tickets, see and comment on their own, cancel their own while unassigned, confirm or reopen a resolved ticket |
| TECHNICIAN | see tickets assigned to them, start work, put on hold, resolve, comment |
| MANAGER | see everything, assign and reassign, change priority, cancel, close, see SLA and escalation dashboards |
| ADMIN | everything a manager can do, plus users and roles, buildings and SLA policies |

## Ticket workflow
```mermaid
stateDiagram-v2
  [*] --> SUBMITTED
  SUBMITTED --> ASSIGNED: manager assigns (or auto-assign)
  SUBMITTED --> CANCELLED
  ASSIGNED --> IN_PROGRESS: technician starts
  ASSIGNED --> CANCELLED
  IN_PROGRESS --> ON_HOLD: reason required, SLA clock pauses
  ON_HOLD --> IN_PROGRESS: SLA deadlines move later by the paused time
  IN_PROGRESS --> RESOLVED: resolution notes required
  RESOLVED --> CLOSED: requester or manager confirms (or auto-close after 72h)
  RESOLVED --> IN_PROGRESS: reopened with a reason
```

## SLA rules
- Each priority (LOW, MEDIUM, HIGH, CRITICAL) has a **response** and a **resolution** target in minutes, editable by an admin.
- Deadlines are set when the ticket is created (calendar time).
- **Response SLA** is met when the ticket leaves SUBMITTED (assigned). If it is still SUBMITTED past the deadline the ticket is
  escalated to level 1 and managers are notified.
- **Resolution SLA** is breached when a ticket is not RESOLVED by its deadline (ON_HOLD time is excluded). It is escalated to
  level 2 and managers and admins are notified.
- Each escalation happens once per level (idempotent) and is written to the ticket's timeline.

## Assignment
A manager can assign manually. "Suggest technician" ranks active technicians by matching specialty first, then by fewest
open tickets, and auto-assign uses the same ranking.

## Data model
```mermaid
erDiagram
  USERS ||--o{ REFRESH_TOKENS : has
  USERS ||--o{ PASSWORD_RESETS : has
  USERS ||--o{ WORK_ORDERS : "requests"
  USERS ||--o{ WORK_ORDERS : "is assigned"
  BUILDINGS ||--o{ WORK_ORDERS : "located in"
  SLA_POLICIES ||--o{ WORK_ORDERS : "sets deadlines for (by priority)"
  WORK_ORDERS ||--o{ WORK_ORDER_EVENTS : "timeline"
  USERS ||--o{ NOTIFICATIONS : receives
  WORK_ORDERS ||--o{ NOTIFICATIONS : about
  USERS ||--o{ CHAT_MESSAGES : writes
```

## API conventions
- Base path `/api/v1`. JSON only.
- Errors: `{"error": {"code": "...", "message": "...", "details": ...}}`.
- Lists are paginated: `?page=1&pageSize=20` and return `{items, page, pageSize, total}`.
- Timestamps are UTC ISO-8601.

## Implementation notes

**Concurrency.** Anything that changes a ticket (assign, transition, comment, priority) first locks its row with
`SELECT ... FOR UPDATE`, re-reads it, and only then decides. Two simultaneous actions are processed one after the other; the
second sees the new state and is refused with a clear message. The SLA sweep re-checks each ticket under the same lock, so
overlapping sweeps escalate a ticket only once.

**SLA clock.** `created_at + target (+ time already held)` gives the deadline. While a ticket is ON_HOLD the sweep ignores
it. On resume both deadlines move later by the hold duration and `paused_ms_total` records the running total, so a later
priority change can recompute deadlines from the original creation time without losing hold time. A response deadline that
was already met is never recomputed.

**Ticket numbers.** The number needs the row id, so the ticket is inserted with a short random placeholder and updated to
`WO-<year>-<id>` inside the same transaction. This is race-free (a count-based scheme would not be).

**Visibility.** One function (`visibleTo`) scopes every list, detail and dashboard query by role, so a new endpoint cannot
accidentally forget the rule.

**Notifications never break the action.** They are created after the change commits, and a failure is logged and swallowed.
The person who caused an event is never notified about it.

**Migrations are self-contained.** They do not import application code, because a migration is a frozen snapshot of history.

**Security.** Passwords are hashed with bcrypt; the password policy is enforced on register, change and reset. Access tokens
live 15 minutes. Refresh tokens are random, stored only as SHA-256 hashes, rotated on every use, and revoked on logout,
deactivation, password change and reset. Forgot-password never reveals whether an email has an account. Roles are re-read
from the database on every request, so deactivation and role changes apply immediately. Sign-in and chat are rate limited.

## Testing strategy
- **Backend:** Vitest and Supertest against a real MySQL test database (migrated once, truncated between tests), so tests exercise real
  SQL, constraints, locking and transactions. Pure logic (state machine, SLA calculator, technician ranking) has plain unit tests.
- **Frontend:** Testing Library with the API mocked, plus `scripts/contract_smoke.mjs`, which replays the real requests against a live API.
- **Docs:** tests check that every documented endpoint exists and that its documented "requires sign-in" flag matches reality.

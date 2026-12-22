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

## Build plan (one tested commit per feature)
1. Project skeleton, config, logging, error handling, test harness
2. Database, migrations, health check
3. Auth: register, login, refresh, logout
4. Password reset and change
5. Users, profile, RBAC middleware
6. Buildings
7. SLA policies and the pure SLA calculator
8. Work orders: create, list, detail with role-scoped visibility
9. State machine, assignment, comments and timeline
10. Suggested and automatic assignment
11. On-hold SLA pause, escalation sweep, auto-close, notifications
12. Dashboard statistics
13. Simple chat assistant
14. OpenAPI docs
15. React frontend, then README

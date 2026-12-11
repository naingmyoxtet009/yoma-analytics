# Yoma Analytics Project — Architecture, Modules & Workflow Guide

## 1. Languages & Tech Stack

The project spans **four primary languages/formats** across three layers:

- **SQL (PostgreSQL):** Defines relational tables, `CHECK` constraints, indexes, initial seed data (`140` conversations), transactional mutations, and real-time KPI/daily time-series aggregations.
- **JavaScript (Node.js / CommonJS on Backend & Vanilla ES6+ in Browser):** Powers the Express REST API, PostgreSQL connection pool, `node-cron` scheduler, conversation state-machine simulator, and frontend state, rendering, and polling logic.
- **HTML5 & CSS3:** Structures the Yoma Admin Portal layout, soft-rose KPI cards, ruled analytical breakdown table, minimalist daily bar charts, and API/DB inspection modal.
- **JSON & Environment Config (`.env` / `package.json`):** Manages npm scripts, dependencies, runtime configuration (`PORT`, `DATABASE_URL`, `SIMULATION_ENABLED`), and API request/response payloads.

### Core Libraries & Tools
- **PostgreSQL 18** (`yoma_analytics` database)
- **Express** (`express`, `cors`, `dotenv`) for HTTP routing, CORS handling, and environment loading
- **`pg` (`node-postgres`)** for connection pooling (`Pool`), parameterized queries, and manual transaction control (`BEGIN` / `COMMIT` / `ROLLBACK`)
- **`node-cron`** for scheduled background execution (`*/5 * * * * *`, every 5 seconds)
- **Static web server (`npx serve frontend`)** for serving the frontend during local development

---

## 2. Project Directory Structure

```text
yoma-analytics/
├── README.md                 # Setup and usage documentation
├── database/
│   └── schema.sql            # PostgreSQL DDL, constraints, indexes, and 140-row seed data
├── backend/
│   ├── package.json          # Dependencies and npm scripts (start, inject)
│   ├── .env.example          # Template for PORT, DATABASE_URL, SIMULATION_ENABLED
│   ├── db.js                 # PostgreSQL connection pool wrapper
│   ├── simulator.js          # State-consistent conversation lifecycle & script injection engine
│   └── server.js             # Express REST API, SQL analytics queries, and cron scheduler
└── frontend/
    └── index.html            # Yoma Admin Portal dashboard UI, polling loop, and DB/API inspector
```

---

## 3. File-by-File Breakdown: Modules, Functions & Responsibilities

### A. `database/schema.sql` — Relational Schema & Seed Data
- **Tables:**
  - `conversations`: Stores the **current state** of each unique conversation (ID, timestamps, `channel`, `status` such as `active`/`resolved`, boolean flags like `has_ai`, `has_human`, `is_handed_over`, handover/resolution timestamps, `assigned_agent`, and `message_turns`).
  - `conversation_events`: Stores an **append-only audit trail** of lifecycle transitions (`occurred_at`, `conversation_id`, `event_type`, `actor_type`, `channel`, `notes`) linked to `conversations`.
- **Integrity & Performance:** Uses database-level constraints (`CHECK` / `NOT NULL` / foreign keys) so invalid states cannot be written directly, indexes on timestamp/status/conversation columns for fast filtering and time-series grouping, and seed `INSERT` statements populating **140 initial rows** so the dashboard has realistic historical and active data immediately.

### B. `backend/db.js` — PostgreSQL Pool Module
- Loads environment variables via `dotenv.config()` and initializes a `pg.Pool` using `process.env.DATABASE_URL`.
- Attaches an error listener (`pool.on('error', ...)`) so idle client disconnects are logged rather than crashing the process unexpectedly.
- **Exported methods / helpers:**
  - `query(text, params)`: Runs a single parameterized query against the pool (safe against SQL injection).
  - `getClient()`: Checks out a dedicated client connection from the pool when a multi-step transaction (`BEGIN` -> multiple writes -> `COMMIT` / `ROLLBACK`) is required.

### C. `backend/simulator.js` — State Machine & Script Injector
- Designed around **relational and business invariants**: a conversation handed over from AI to a human counts in *both* `Total AI` and `Total Human` while counting *once* in `Total Unique`, and simulation actions only transition eligible conversations (e.g., handing over an active AI-only chat or resolving an active chat).
- **Core function — `runSimulationTick(forcedAction = null)`:**
  1. Acquires a dedicated client via `db.getClient()` and starts a transaction (`BEGIN`).
  2. Selects an action—either `forcedAction` (`CREATE_AI`, `CREATE_HUMAN`, `HANDOVER`, `RESOLVE`) or a weighted random choice via `Math.random()`.
  3. Randomizes attributes such as conversation IDs, channels, turn counts, and agent assignments, mutates `conversations`, and inserts a corresponding row into `conversation_events`.
  4. Commits (`COMMIT`) on success, or rolls back (`ROLLBACK`) and rethrows if an error occurs, always releasing the client back to the pool in `finally`.

### D. `backend/server.js` — Express API, Aggregations & Cron Scheduler
- Configures Express middleware (`express.json()`, `cors()`), reads `PORT` and `SIMULATION_ENABLED`, and runs SQL aggregation queries against PostgreSQL.
- **Key responsibilities & endpoints:**
  - **Analytics aggregation (`GET /api/analytics`):** Queries PostgreSQL to build structured JSON (`period`, `summary` KPIs—unique totals, AI/Human breakdown, handovers, resolutions—`daily` time-series arrays, and recent `events`), supporting period/date filtering.
  - **Manual script injection (`POST /api/simulate/inject`):** Accepts an optional `action` in the request body, calls `runSimulationTick(action)`, and returns the updated state/result.
  - **Cron toggle (`POST /api/simulate/toggle`):** Flips the `simulationRunning` boolean flag so auto-ticks can be paused or resumed at runtime.
  - **Background scheduler (`node-cron`):** Schedules `cron.schedule('*/5 * * * * *', ...)` to invoke `runSimulationTick()` every 5 seconds whenever `simulationRunning` is enabled.

### E. `frontend/index.html` — Yoma Admin Portal UI & Client Logic
- Combines Yoma-branded HTML/CSS styling with client-side JavaScript to fetch live data from the backend API and render KPI cards, breakdown tables, daily trend bar charts, recent event feeds, simulation controls, and an API/DB JSON inspector.
- **Key client-side functions & flows:**
  - `fetchAnalytics()`: Calls `GET /api/analytics` (with active period/filter parameters) and updates the DOM.
  - `renderSummary()` / `renderDailyChart()` / `renderEvents()`: Updates KPI figures, breakdown rows, daily bars, and event logs without full page reloads.
  - `injectEvent(action)` / `toggleSimulation()`: Sends `POST` requests to `/api/simulate/inject` (for **+ Inject Script Event**, **Simulate Handover**, and **Simulate Resolve**) or `/api/simulate/toggle` (for **Pause Cron** / **Resume Cron**), then refreshes the UI.
  - Polling timer (`setInterval` every ~3 seconds): Periodically calls `fetchAnalytics()` to keep the UI synchronized with background 5-second cron ticks.

---

## 4. End-to-End Runtime Workflow

1. **Startup & Database Readiness:** PostgreSQL 18 runs locally (`localhost:5432`) with `yoma_analytics` initialized via `database/schema.sql` (`140` seeded conversations and audit events).
2. **Backend Boot (`npm start`):** `server.js` initializes the `pg` pool (`db.js`), starts the Express HTTP server (`PORT=4000`), and arms the `node-cron` job (`*/5 * * * * *`) if `SIMULATION_ENABLED` is true.
3. **Automatic or Manual Mutation (`simulator.js`):** Every 5 seconds—or immediately when clicking **Simulate Handover**, **Simulate Resolve**, or **+ Inject Script Event** (or running `npm run inject`)—`runSimulationTick()` executes inside a SQL transaction, updating `conversations` and appending an entry to `conversation_events`.
4. **Aggregation & API Response (`server.js`):** When the frontend requests `/api/analytics`, Express runs SQL queries that aggregate counts, AI/human overlaps, handover/resolution metrics, and daily buckets directly from PostgreSQL.
5. **UI Render & Verification (`frontend/index.html` + `psql`/pgAdmin 4):** The dashboard polls `/api/analytics` every few seconds to refresh charts and KPIs, while `psql` or pgAdmin 4 can query `conversations` and `conversation_events` directly to verify persistence.

---

## 5. Quick Prep for Senior / Tech-Stack Questions

- **Why separate `conversations` and `conversation_events`?** `conversations` gives fast indexed access to current state and deduplicated totals, while `conversation_events` provides a chronological audit log of every creation, handover, and resolution.
- **How is data consistency guaranteed during concurrent ticks or manual clicks?** `runSimulationTick()` wraps state updates and event inserts in a database transaction (`BEGIN` ... `COMMIT` / `ROLLBACK`) and enforces state preconditions (only handing over active AI-only chats and resolving active chats) alongside SQL `CHECK` constraints.
- **Why do `Total AI` and `Total Human` not always sum to `Total Unique`?** A conversation that starts with AI and later hands over to a human agent is a single unique conversation (`Total Unique` +1) that involved both AI (`Total AI` +1) and Human (`Total Human` +1).
- **Why use `pg.Pool` instead of opening a new connection per request?** Pooling reuses established TCP connections to PostgreSQL, reducing connection overhead and latency under repeated polling and simulation ticks.
// Replays the exact request shapes the React pages send against a live FixTrack API.
// Usage: start the backend on :4000 with the demo data (npm run seed), then: node scripts/contract_smoke.mjs
import axios from "axios";

const BASE = "http://127.0.0.1:4000/api/v1";
const PASSWORD = "Demo-Pass#2026";
let failures = 0;
const check = (ok, msg) => { console.log(`${ok ? "PASS" : "FAIL"}  ${msg}`); if (!ok) failures++; };

async function login(email) {
  const { data } = await axios.post(`${BASE}/auth/login`, { email, password: PASSWORD });
  const client = axios.create({ baseURL: BASE, headers: { Authorization: `Bearer ${data.accessToken}` }, validateStatus: () => true });
  return { client, session: data };
}
const [admin, manager, plumber, priya, ravi] = await Promise.all(["admin", "manager", "plumber", "priya", "ravi"].map((n) => login(`${n}@demo.local`)));

// --- Session shape ---
const s = manager.session;
check(typeof s.accessToken === "string" && typeof s.refreshToken === "string" && s.expiresIn === 900 && s.user.role === "MANAGER", "login returns { accessToken, refreshToken, expiresIn, user }");
let r = await manager.client.get("/auth/me");
check(r.status === 200 && r.data.email === "manager@demo.local", "GET /auth/me");

// --- Dashboard ---
r = await manager.client.get("/dashboard");
const d = r.data;
check(d.scope === "ALL" && d.createdPerDay.length === 7 && Array.isArray(d.technicianWorkload) && d.technicianWorkload.length === 3, "manager dashboard shape (scope ALL, 7 days, 3 technicians)");
check(d.totals.escalated === 2 && Object.keys(d.byStatus).length === 7 && Object.keys(d.byPriority).length === 4, "dashboard totals reflect the seeded escalations");
r = await priya.client.get("/dashboard");
check(r.data.scope === "MINE" && r.data.topBuildings.length === 0, "requester dashboard is scoped to their own tickets");

// --- Ticket list, with the params usePaginated sends ---
r = await manager.client.get("/work-orders", { params: { sort: "newest", page: 1 } });
check(r.status === 200 && r.data.total === 8 && r.data.items.length === 8 && r.data.pageSize === 20, "list with default params");
r = await manager.client.get("/work-orders", { params: { status: "IN_PROGRESS", overdue: true, sort: "newest", page: 1 } });
check(r.status === 200 && r.data.items.every((t) => t.status === "IN_PROGRESS" && t.sla.overdue), "filters: status + overdue=true");
r = await priya.client.get("/work-orders", { params: { mine: true, sort: "dueSoonest", page: 1 } });
check(r.status === 200 && r.data.total === 4, "requester sees only their 4 tickets");

// --- Report a problem: payloads exactly as TicketNew builds them ---
r = await manager.client.get("/buildings");
const tower = r.data.find((b) => b.name === "Main Tower");
check(Array.isArray(r.data) && Boolean(tower), "buildings list is a plain array");
const base = { title: "Contract check: noisy pump", description: "Loud knocking from the pump room.", buildingId: tower.id, locationDetail: "Basement", category: "PLUMBING" };
r = await priya.client.post("/work-orders", base);
check(r.status === 201 && r.data.priority === "MEDIUM" && r.data.status === "SUBMITTED" && /^WO-\d{4}-\d{5}$/.test(r.data.ticketNumber), "requester creates a ticket (no priority sent)");
const mine = r.data;
r = await priya.client.post("/work-orders", { ...base, priority: "CRITICAL" });
check(r.status === 403, "requester sending a priority is refused");
r = await manager.client.post("/work-orders", { ...base, title: "Contract check: manager ticket", priority: "CRITICAL" });
check(r.status === 201 && r.data.priority === "CRITICAL", "manager can set the priority");
// The server validates in two stages, and both report field errors in the same [{ field, message }] shape:
// 1) request shape (Zod), 2) business rules (e.g. the building must exist and be active).
r = await priya.client.post("/work-orders", { ...base, title: "ab", category: "MAGIC" });
const shapeFields = Array.isArray(r.data.error?.details) ? r.data.error.details.map((x) => x.field).sort().join() : "";
check(r.status === 400 && r.data.error.code === "validation_error" && shapeFields === "category,title", "shape errors arrive as [{ field, message }] that fieldErrors() can map");
r = await priya.client.post("/work-orders", { ...base, buildingId: 99999 });
check(r.status === 400 && r.data.error.details[0].field === "buildingId" && /does not exist/.test(r.data.error.details[0].message), "a business-rule error (unknown building) uses the same field format");

// --- Detail, assignment, and the whole workflow ---
r = await manager.client.get(`/work-orders/${mine.id}`);
check(r.status === 200 && Array.isArray(r.data.events) && r.data.events[0].type === "CREATED" && r.data.sla.response === "ON_TRACK", "detail includes the timeline and SLA state");
r = await manager.client.get(`/work-orders/${mine.id}/suggestions`);
const first = r.data[0];
check(r.status === 200 && first.rank === 1 && first.technician.name && first.specialtyMatch === "EXACT" && first.technician.specialty === "PLUMBING", "suggestions rank the plumber first for a plumbing ticket");
const plumberId = plumber.session.user.id;
r = await manager.client.post(`/work-orders/${mine.id}/assign`, { assigneeId: plumberId });
check(r.status === 200 && r.data.status === "ASSIGNED" && r.data.assignee.id === plumberId && r.data.sla.response === "MET", "assign returns the updated ticket");
r = await priya.client.post(`/work-orders/${mine.id}/transition`, { to: "IN_PROGRESS" });
check(r.status === 403, "the requester cannot start work (the UI hides this button)");
r = await plumber.client.post(`/work-orders/${mine.id}/transition`, { to: "IN_PROGRESS" });
check(r.status === 200 && r.data.status === "IN_PROGRESS", "technician starts work (no note)");
r = await plumber.client.post(`/work-orders/${mine.id}/transition`, { to: "ON_HOLD" });
check(r.status === 400 && r.data.error.details[0].field === "note", "putting on hold without a reason is refused");
r = await plumber.client.post(`/work-orders/${mine.id}/transition`, { to: "ON_HOLD", note: "Waiting for a bearing" });
check(r.status === 200 && r.data.status === "ON_HOLD" && r.data.sla.resolution === "PAUSED" && r.data.onHoldSince, "on hold pauses the clock");
r = await plumber.client.post(`/work-orders/${mine.id}/transition`, { to: "IN_PROGRESS" });
check(r.status === 200 && r.data.onHoldSince === null, "resume");
r = await plumber.client.post(`/work-orders/${mine.id}/transition`, { to: "RESOLVED", note: "Replaced the bearing." });
check(r.status === 200 && r.data.status === "RESOLVED" && r.data.resolutionNotes === "Replaced the bearing.", "resolve with notes");
r = await priya.client.post(`/work-orders/${mine.id}/transition`, { to: "IN_PROGRESS", note: "Still knocking" });
check(r.status === 200 && r.data.reopenCount === 1 && r.data.events.at(-1).type === "REOPENED", "requester reopens");
r = await manager.client.post(`/work-orders/${mine.id}/transition`, { to: "CLOSED" });
check(r.status === 409 && /cannot become CLOSED/.test(r.data.error.message), "an impossible move gives a readable 409");
r = await plumber.client.post(`/work-orders/${mine.id}/comments`, { message: "Back on site tomorrow." });
check(r.status === 201 && r.data.events.at(-1).message === "Back on site tomorrow.", "comment returns the updated ticket");
r = await manager.client.put(`/work-orders/${mine.id}/priority`, { priority: "HIGH" });
check(r.status === 200 && r.data.priority === "HIGH" && r.data.events.at(-1).type === "PRIORITY_CHANGED", "priority change");
r = await manager.client.post(`/work-orders/${mine.id}/auto-assign`);
check(r.status === 200 && r.data.assignee && r.data.assignee.id !== plumberId, "auto-assign picks someone other than the current assignee");
r = await ravi.client.get(`/work-orders/${mine.id}`);
check(r.status === 404, "another requester cannot see the ticket (404, not 403)");

// --- Notifications ---
r = await plumber.client.get("/notifications", { params: { unreadOnly: true, page: 1 } });
check(r.status === 200 && r.data.total > 0 && r.data.items[0].message && r.data.items[0].isRead === false, "unread notifications for the technician");
const n = r.data.items[0];
r = await plumber.client.get("/notifications/unread-count");
const before = r.data.count;
r = await plumber.client.post(`/notifications/${n.id}/read`);
check(r.status === 204, "mark one as read");
r = await plumber.client.get("/notifications/unread-count");
check(r.data.count === before - 1, "unread count drops by one");
r = await plumber.client.post("/notifications/read-all");
check(r.status === 200 && typeof r.data.updated === "number", "mark all as read");

// --- Admin pages ---
r = await admin.client.get("/users", { params: { search: "pav", role: "TECHNICIAN", page: 1 } });
check(r.status === 200 && r.data.total === 1 && r.data.items[0].email === "plumber@demo.local", "users search + role filter");
const ravi_ = (await admin.client.get("/users", { params: { search: "ravi", page: 1 } })).data.items[0];
r = await admin.client.patch(`/users/${ravi_.id}`, { role: "TECHNICIAN", specialty: "CARPENTRY", isActive: true });
check(r.status === 200 && r.data.role === "TECHNICIAN" && r.data.specialty === "CARPENTRY", "promote to technician with a specialty");
r = await admin.client.patch(`/users/${ravi_.id}`, { role: "MANAGER", specialty: null, isActive: true });
check(r.status === 200 && r.data.specialty === null, "specialty is cleared when the role changes");
const adminUser = (await admin.client.get("/users", { params: { search: "admin@", page: 1 } })).data.items[0];
r = await admin.client.patch(`/users/${adminUser.id}`, { role: "MANAGER", specialty: null, isActive: true });
check(r.status === 409 && /cannot remove your own admin access/.test(r.data.error.message), "self-demotion refused with a readable message");
r = await manager.client.patch(`/users/${ravi_.id}`, { role: "ADMIN" });
check(r.status === 403, "a manager cannot change roles");

r = await admin.client.get("/buildings", { params: { includeInactive: true } });
check(r.status === 200 && r.data.length === 3, "buildings including inactive");
r = await admin.client.post("/buildings", { name: "Contract Annex", address: "1 Test Road" });
check(r.status === 201, "create a building");
const annex = r.data;
r = await admin.client.post("/buildings", { name: "Contract Annex", address: "" });
check(r.status === 409 && /already exists/.test(r.data.error.message), "duplicate building name");
r = await admin.client.patch(`/buildings/${annex.id}`, { isActive: false });
check(r.status === 200 && r.data.isActive === false, "deactivate a building");
r = await priya.client.get("/buildings");
check(!r.data.some((b) => b.name === "Contract Annex"), "inactive buildings are hidden from requesters");

r = await manager.client.get("/sla-policies");
check(r.status === 200 && r.data.map((p) => p.priority).join() === "CRITICAL,HIGH,MEDIUM,LOW", "SLA policies, most urgent first");
r = await admin.client.put("/sla-policies/HIGH", { responseMinutes: 90, resolutionMinutes: 1440 });
check(r.status === 200 && r.data.responseMinutes === 90, "admin edits a target with numbers");
r = await admin.client.put("/sla-policies/MEDIUM", { responseMinutes: 100000, resolutionMinutes: 200000 });
check(r.status === 400 && /cannot have longer targets/.test(r.data.error.message), "ordering rule gives a readable error");

// --- Chat (echo provider) ---
r = await priya.client.post("/chat", { message: "How do I report a leak?" });
check(r.status === 200 && r.data.role === "assistant" && r.data.content.includes("How do I report a leak?"), "chat reply shape");
r = await priya.client.get("/chat/history");
check(r.data.length === 2 && r.data[0].role === "user", "chat history");
r = await priya.client.delete("/chat/history");
check(r.status === 204, "chat clear");

// --- Profile and tokens ---
r = await priya.client.patch("/users/me", { firstName: "Priya", lastName: "R.", phone: "" });
check(r.status === 200 && r.data.lastName === "R.", "profile update with a blank phone");
const old = priya.session;
r = await priya.client.post("/auth/change-password", { currentPassword: PASSWORD, newPassword: "Brand-New-Pass#77" });
check(r.status === 200 && r.data.accessToken && r.data.refreshToken && r.data.user.email === "priya@demo.local", "change password returns a fresh session");
const fresh = r.data;
r = await axios.get(`${BASE}/auth/me`, { headers: { Authorization: `Bearer ${fresh.accessToken}` }, validateStatus: () => true });
check(r.status === 200, "the fresh session works straight away");
r = await axios.post(`${BASE}/auth/refresh`, { refreshToken: old.refreshToken }, { validateStatus: () => true });
check(r.status === 401, "the old refresh token (other devices) no longer works");
r = await axios.post(`${BASE}/auth/refresh`, { refreshToken: fresh.refreshToken }, { validateStatus: () => true });
check(r.status === 200 && r.data.refreshToken !== fresh.refreshToken, "refresh rotates the token");
const rotated = r.data;
r = await axios.post(`${BASE}/auth/refresh`, { refreshToken: fresh.refreshToken }, { validateStatus: () => true });
check(r.status === 401, "reusing a rotated token is refused");
r = await axios.post(`${BASE}/auth/refresh`, { refreshToken: rotated.refreshToken }, { validateStatus: () => true });
check(r.status === 401, "...and it ends that user's sessions (reuse detection)");

console.log(failures ? `\n${failures} CHECK(S) FAILED` : "\nALL CONTRACT CHECKS PASSED");
process.exit(failures ? 1 : 0);

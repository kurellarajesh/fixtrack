/**
 * Creates a demo data set: users for every role, buildings, and tickets in every state of the workflow.
 *
 *   npm run seed
 *
 * It uses the real services (so every business rule applies) and finishes by running the real SLA sweep, so the demo
 * includes genuinely escalated tickets. Safe to run twice: it does nothing if the demo users already exist.
 */
import { db, closeDb } from "./knex";
import { hashPassword } from "../modules/auth/password";
import { logger } from "../utils/logger";
import { runSlaSweep } from "../modules/sla/sla.sweep";
import type { AuthUser, Category, Role } from "../modules/users/user.types";
import { workOrderService } from "../modules/workOrders/workOrder.service";
import { workOrderWorkflow } from "../modules/workOrders/workOrder.workflow";

export const DEMO_PASSWORD = "Demo-Pass#2026";
const MIN = 60_000;
const HOUR = 60 * MIN;

const DEMO_USERS: { email: string; first: string; last: string; role: Role; specialty?: Category }[] = [
  { email: "admin@demo.local", first: "Asha", last: "Admin", role: "ADMIN" },
  { email: "manager@demo.local", first: "Manoj", last: "Manager", role: "MANAGER" },
  { email: "plumber@demo.local", first: "Pavan", last: "Plumber", role: "TECHNICIAN", specialty: "PLUMBING" },
  { email: "electrician@demo.local", first: "Elena", last: "Electrician", role: "TECHNICIAN", specialty: "ELECTRICAL" },
  { email: "hvac@demo.local", first: "Hari", last: "HVAC", role: "TECHNICIAN", specialty: "HVAC" },
  { email: "priya@demo.local", first: "Priya", last: "Requester", role: "REQUESTER" },
  { email: "ravi@demo.local", first: "Ravi", last: "Requester", role: "REQUESTER" },
];

export async function seedDemo(): Promise<boolean> {
  if (await db("users").where({ email: "admin@demo.local" }).first()) return false;

  const passwordHash = await hashPassword(DEMO_PASSWORD);
  const users: Record<string, AuthUser> = {};
  for (const u of DEMO_USERS) {
    const [id] = await db("users").insert({ email: u.email, password_hash: passwordHash, first_name: u.first, last_name: u.last, role: u.role, specialty: u.specialty ?? null });
    users[u.email.split("@")[0]!] = { id: id as number, email: u.email, role: u.role, firstName: u.first, lastName: u.last };
  }
  const { admin, manager, plumber, electrician, hvac, priya, ravi } = users as Record<string, AuthUser>;

  const buildings: Record<string, number> = {};
  for (const [key, name, address] of [["tower", "Main Tower", "1 Central Avenue"], ["annex", "East Annex", "14 East Road"], ["warehouse", "Warehouse", "Plot 7, Industrial Area"]] as const) {
    const [id] = await db("buildings").insert({ name, address });
    buildings[key] = id as number;
  }

  const now = Date.now();
  const ago = (ms: number) => new Date(now - ms);
  const ticket = (who: AuthUser, building: string, category: Category, title: string, description: string, createdAgo: number, location = "") =>
    workOrderService.create(who, { title, description, buildingId: buildings[building]!, locationDetail: location, category }, ago(createdAgo)).then((t) => t.id);

  // A: brand new, waiting for triage.
  await ticket(priya!, "tower", "ELECTRICAL", "Flickering lights in the lobby", "The lobby lights flicker every few minutes since this morning.", 20 * MIN, "Ground floor lobby");

  // B: nobody picked it up for 12 hours: the sweep will escalate it to level 1.
  await ticket(ravi!, "annex", "CARPENTRY", "Door to server room will not lock", "The latch is bent and the door stays open.", 12 * HOUR, "Level 2, server room");

  // C: assigned to the plumber a few hours ago.
  const c = await ticket(priya!, "tower", "PLUMBING", "Tap running in the 3rd floor kitchenette", "The cold tap cannot be turned off completely.", 3 * HOUR, "Level 3 kitchenette");
  await workOrderWorkflow.assign(manager!, c, plumber!.id, ago(2 * HOUR));

  // D: HIGH priority, in progress for over a day: deadline (24h) passed, so the sweep escalates it to level 2.
  const d = await ticket(ravi!, "warehouse", "HVAC", "Cold store temperature rising", "The cold store is at 9 C and climbing; stock may spoil.", 30 * HOUR, "Cold store 2");
  await workOrderWorkflow.changePriority(manager!, d, "HIGH", ago(29 * HOUR));
  await workOrderWorkflow.assign(manager!, d, hvac!.id, ago(28 * HOUR));
  await workOrderWorkflow.transition(hvac!, d, "IN_PROGRESS", undefined, ago(27 * HOUR));
  await workOrderWorkflow.comment(hvac!, d, "Compressor is not starting. Checking the contactor.", ago(26 * HOUR));

  // E: on hold, waiting for a part (the SLA clock is paused).
  const e = await ticket(priya!, "annex", "ELECTRICAL", "Socket sparks when used", "The socket near the window sparks when anything is plugged in.", 20 * HOUR, "Level 1, desk 14");
  await workOrderWorkflow.assign(manager!, e, electrician!.id, ago(19 * HOUR));
  await workOrderWorkflow.transition(electrician!, e, "IN_PROGRESS", undefined, ago(18 * HOUR));
  await workOrderWorkflow.transition(electrician!, e, "ON_HOLD", "Waiting for a replacement socket from the supplier.", ago(2 * HOUR));

  // F: resolved a few hours ago, waiting for the requester to confirm.
  const f = await ticket(ravi!, "tower", "PLUMBING", "Blocked basin in the 2nd floor restroom", "Water drains very slowly.", 9 * HOUR, "Level 2 restroom");
  await workOrderWorkflow.assign(manager!, f, plumber!.id, ago(8 * HOUR));
  await workOrderWorkflow.transition(plumber!, f, "IN_PROGRESS", undefined, ago(7 * HOUR));
  await workOrderWorkflow.transition(plumber!, f, "RESOLVED", "Cleared the trap and flushed the line.", ago(5 * HOUR));

  // G: fully done and closed.
  const g = await ticket(priya!, "warehouse", "CARPENTRY", "Loose shelf in storage bay 4", "The top shelf bracket has come away from the wall.", 80 * HOUR, "Bay 4");
  await workOrderWorkflow.assign(manager!, g, plumber!.id, ago(79 * HOUR));
  await workOrderWorkflow.transition(plumber!, g, "IN_PROGRESS", undefined, ago(78 * HOUR));
  await workOrderWorkflow.transition(plumber!, g, "RESOLVED", "Re-fixed the bracket with new anchors.", ago(70 * HOUR));
  await workOrderWorkflow.transition(priya!, g, "CLOSED", undefined, ago(60 * HOUR));

  // H: cancelled by the requester before anyone picked it up.
  const h = await ticket(ravi!, "annex", "GENERAL", "Paint touch-up in reception", "Small scuff on the wall.", 5 * HOUR);
  await workOrderWorkflow.transition(ravi!, h, "CANCELLED", "Not urgent after all.", ago(4 * HOUR));

  // Let the real SLA sweep produce the escalations (B -> level 1, D -> level 2).
  await runSlaSweep(new Date());
  void admin;
  return true;
}

if (require.main === module) {
  logger.level = "warn"; // the services log every action; keep the command output readable
  seedDemo()
    .then((created) => {
      console.log(created ? "Demo data created." : "Demo data already exists; nothing to do.");
      console.log(`Sign in with any of: ${DEMO_USERS.map((u) => u.email).join(", ")}  |  password: ${DEMO_PASSWORD}`);
    })
    .catch((err) => {
      console.error(err);
      process.exitCode = 1;
    })
    .finally(() => closeDb());
}

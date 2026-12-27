/**
 * The OpenAPI description of the API, served as JSON and rendered by Swagger UI at /api/docs.
 * tests/openapi.test.ts checks it against the running app so it cannot silently drift.
 */
type Json = Record<string, unknown>;

const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` });
const json = (schema: Json) => ({ "application/json": { schema } });
const body = (schema: Json, example?: Json) => ({ required: true, content: { "application/json": { schema, ...(example && { example }) } } });
const idParam = (name = "id", description = "Numeric id") => ({ name, in: "path", required: true, description, schema: { type: "integer", minimum: 1 } });
const query = (name: string, schema: Json, description = "") => ({ name, in: "query", required: false, description, schema });
const page = [query("page", { type: "integer", minimum: 1, default: 1 }), query("pageSize", { type: "integer", minimum: 1, maximum: 100, default: 20 })];

interface OpInput {
  tag: string;
  summary: string;
  description?: string;
  /** Operations are protected by default; pass false for the few public ones. */
  auth?: boolean;
  roles?: string;
  params?: Json[];
  requestBody?: Json;
  ok?: { status: string; description: string; schema?: Json };
}

function op(o: OpInput): Json {
  const status = o.ok?.status ?? "200";
  const secured = o.auth !== false;
  const roleNote = o.roles ? ` **Roles:** ${o.roles}.` : "";
  return {
    tags: [o.tag],
    summary: o.summary,
    description: `${o.description ?? ""}${roleNote}`.trim() || undefined,
    ...(secured && { security: [{ bearerAuth: [] }] }),
    ...(o.params?.length && { parameters: o.params }),
    ...(o.requestBody && { requestBody: o.requestBody }),
    responses: {
      [status]: { description: o.ok?.description ?? "Success", ...(o.ok?.schema && { content: json(o.ok.schema) }) },
      "400": { description: "Validation failed", content: json(ref("Error")) },
      ...(secured && { "401": { description: "Missing, invalid or expired access token", content: json(ref("Error")) } }),
      ...(o.roles && { "403": { description: "Your role is not allowed to do this", content: json(ref("Error")) } }),
    },
  };
}

const STATUS = { type: "string", enum: ["SUBMITTED", "ASSIGNED", "IN_PROGRESS", "ON_HOLD", "RESOLVED", "CLOSED", "CANCELLED"] };
const PRIORITY = { type: "string", enum: ["LOW", "MEDIUM", "HIGH", "CRITICAL"] };
const CATEGORY = { type: "string", enum: ["ELECTRICAL", "PLUMBING", "HVAC", "CARPENTRY", "GENERAL"] };
const ROLE = { type: "string", enum: ["ADMIN", "MANAGER", "TECHNICIAN", "REQUESTER"] };
const paged = (item: string) => ({ type: "object", properties: { items: { type: "array", items: ref(item) }, page: { type: "integer" }, pageSize: { type: "integer" }, total: { type: "integer" } } });

export const openApiDocument: Json = {
  openapi: "3.0.3",
  info: {
    title: "FixTrack API",
    version: "1.0.0",
    description:
      "Facility maintenance work orders with SLA tracking.\n\n" +
      "**Authentication:** sign in at `POST /auth/login`, then send `Authorization: Bearer <accessToken>`. Access tokens last 15 minutes; " +
      "use `POST /auth/refresh` with the refresh token to get a new pair (refresh tokens rotate and can be used once).\n\n" +
      "**Errors** always look like `{ \"error\": { \"code\", \"message\", \"details\" } }`.\n\n" +
      "**Lists** are paginated with `?page` and `?pageSize` and return `{ items, page, pageSize, total }`.",
  },
  servers: [{ url: "/api/v1" }],
  tags: ["system", "auth", "users", "buildings", "sla", "work-orders", "notifications", "dashboard", "chat"].map((name) => ({ name })),
  components: {
    securitySchemes: { bearerAuth: { type: "http", scheme: "bearer", bearerFormat: "JWT" } },
    schemas: {
      Error: { type: "object", properties: { error: { type: "object", properties: { code: { type: "string", example: "validation_error" }, message: { type: "string" }, details: {} } } } },
      User: { type: "object", properties: { id: { type: "integer" }, email: { type: "string" }, firstName: { type: "string" }, lastName: { type: "string" }, phone: { type: "string" }, role: ROLE, specialty: { ...CATEGORY, nullable: true }, isActive: { type: "boolean" }, createdAt: { type: "string", format: "date-time" } } },
      Session: { type: "object", properties: { accessToken: { type: "string" }, refreshToken: { type: "string" }, expiresIn: { type: "integer", description: "Seconds until the access token expires" }, user: ref("User") } },
      Building: { type: "object", properties: { id: { type: "integer" }, name: { type: "string" }, address: { type: "string" }, isActive: { type: "boolean" } } },
      SlaPolicy: { type: "object", properties: { priority: PRIORITY, responseMinutes: { type: "integer" }, resolutionMinutes: { type: "integer" }, updatedAt: { type: "string", format: "date-time" } } },
      WorkOrderEvent: { type: "object", properties: { id: { type: "integer" }, type: { type: "string", enum: ["CREATED", "ASSIGNED", "STATUS_CHANGED", "COMMENT", "PRIORITY_CHANGED", "ESCALATED", "AUTO_CLOSED", "REOPENED"] }, actor: { type: "object", nullable: true, description: "null means the system did it" }, fromStatus: { ...STATUS, nullable: true }, toStatus: { ...STATUS, nullable: true }, message: { type: "string" }, createdAt: { type: "string", format: "date-time" } } },
      WorkOrder: {
        type: "object",
        properties: {
          id: { type: "integer" }, ticketNumber: { type: "string", example: "WO-2026-00042" }, title: { type: "string" }, description: { type: "string" },
          building: { type: "object" }, locationDetail: { type: "string" }, category: CATEGORY, priority: PRIORITY, status: STATUS,
          requester: { type: "object" }, assignee: { type: "object", nullable: true },
          responseDueAt: { type: "string", format: "date-time" }, resolutionDueAt: { type: "string", format: "date-time" },
          escalationLevel: { type: "integer", description: "0 none, 1 response deadline missed, 2 resolution deadline missed" },
          sla: { type: "object", description: "Display state of both clocks: ON_TRACK, AT_RISK, BREACHED, MET, PAUSED or NOT_APPLICABLE" },
          events: { type: "array", items: ref("WorkOrderEvent"), description: "Timeline (only on the detail endpoint)" },
        },
      },
      Notification: { type: "object", properties: { id: { type: "integer" }, workOrderId: { type: "integer", nullable: true }, type: { type: "string" }, message: { type: "string" }, isRead: { type: "boolean" }, createdAt: { type: "string", format: "date-time" } } },
      ChatMessage: { type: "object", properties: { id: { type: "integer" }, role: { type: "string", enum: ["user", "assistant"] }, content: { type: "string" }, createdAt: { type: "string", format: "date-time" } } },
    },
  },
  paths: {
    "/health": { get: op({ tag: "system", summary: "Health check", auth: false, description: "Also checks the database connection (503 if it is unreachable)." }) },

    "/auth/register": { post: op({ tag: "auth", summary: "Create an account", auth: false, description: "New accounts are always REQUESTERs; an admin can change the role.", requestBody: body({ type: "object", required: ["email", "password", "firstName"], properties: { email: { type: "string" }, password: { type: "string", description: "8-72 bytes, with a letter and a number" }, firstName: { type: "string" }, lastName: { type: "string" }, phone: { type: "string" } } }), ok: { status: "201", description: "Created", schema: ref("User") } }) },
    "/auth/login": { post: op({ tag: "auth", summary: "Sign in", auth: false, requestBody: body({ type: "object", required: ["email", "password"], properties: { email: { type: "string" }, password: { type: "string" } } }), ok: { status: "200", description: "Tokens and the user", schema: ref("Session") } }) },
    "/auth/refresh": { post: op({ tag: "auth", summary: "Exchange a refresh token for a new pair", auth: false, description: "The old refresh token is revoked. Presenting an already-rotated token ends all of that user's sessions.", requestBody: body({ type: "object", required: ["refreshToken"], properties: { refreshToken: { type: "string" } } }), ok: { status: "200", description: "New tokens", schema: ref("Session") } }) },
    "/auth/logout": { post: op({ tag: "auth", summary: "Revoke a refresh token", auth: false, requestBody: body({ type: "object", required: ["refreshToken"], properties: { refreshToken: { type: "string" } } }), ok: { status: "204", description: "Signed out (harmless if repeated)" } }) },
    "/auth/forgot-password": { post: op({ tag: "auth", summary: "Request a password-reset email", auth: false, description: "Always answers the same way, so it cannot be used to discover which emails have accounts.", requestBody: body({ type: "object", required: ["email"], properties: { email: { type: "string" } } }) }) },
    "/auth/reset-password": { post: op({ tag: "auth", summary: "Set a new password with a reset token", auth: false, description: "Links work once and expire after one hour. All sessions are ended.", requestBody: body({ type: "object", required: ["token", "newPassword"], properties: { token: { type: "string" }, newPassword: { type: "string" } } }) }) },
    "/auth/change-password": { post: op({ tag: "auth", summary: "Change my password", description: "Ends my other sessions and returns a fresh session for this device.", requestBody: body({ type: "object", required: ["currentPassword", "newPassword"], properties: { currentPassword: { type: "string" }, newPassword: { type: "string" } } }), ok: { status: "200", description: "A new session", schema: ref("Session") } }) },
    "/auth/me": { get: op({ tag: "auth", summary: "Who am I", ok: { status: "200", description: "The signed-in user", schema: ref("User") } }) },

    "/users/me": { patch: op({ tag: "users", summary: "Update my profile", requestBody: body({ type: "object", properties: { firstName: { type: "string" }, lastName: { type: "string" }, phone: { type: "string" } } }), ok: { status: "200", description: "Updated user", schema: ref("User") } }) },
    "/users": { get: op({ tag: "users", summary: "List users", roles: "ADMIN, MANAGER", params: [...page, query("search", { type: "string" }), query("role", ROLE), query("isActive", { type: "boolean" })], ok: { status: "200", description: "A page of users", schema: paged("User") } }) },
    "/users/{id}": { patch: op({ tag: "users", summary: "Change a user's role, specialty or active flag", roles: "ADMIN", description: "You cannot demote or deactivate yourself, and the last active admin is protected. Deactivating signs the user out everywhere.", params: [idParam()], requestBody: body({ type: "object", properties: { role: ROLE, specialty: { ...CATEGORY, nullable: true }, isActive: { type: "boolean" } } }), ok: { status: "200", description: "Updated user", schema: ref("User") } }) },

    "/buildings": {
      get: op({ tag: "buildings", summary: "List buildings", params: [query("includeInactive", { type: "boolean" }, "Honoured for managers and admins only")], ok: { status: "200", description: "Buildings, A to Z", schema: { type: "array", items: ref("Building") } } }),
      post: op({ tag: "buildings", summary: "Create a building", roles: "ADMIN", requestBody: body({ type: "object", required: ["name"], properties: { name: { type: "string" }, address: { type: "string" } } }), ok: { status: "201", description: "Created", schema: ref("Building") } }),
    },
    "/buildings/{id}": { patch: op({ tag: "buildings", summary: "Edit or deactivate a building", roles: "ADMIN", params: [idParam()], requestBody: body({ type: "object", properties: { name: { type: "string" }, address: { type: "string" }, isActive: { type: "boolean" } } }), ok: { status: "200", description: "Updated", schema: ref("Building") } }) },

    "/sla-policies": { get: op({ tag: "sla", summary: "SLA targets per priority, most urgent first", ok: { status: "200", description: "Policies", schema: { type: "array", items: ref("SlaPolicy") } } }) },
    "/sla-policies/{priority}": { put: op({ tag: "sla", summary: "Change one priority's targets", roles: "ADMIN", description: "More urgent priorities may never have longer targets than calmer ones.", params: [{ name: "priority", in: "path", required: true, schema: PRIORITY }], requestBody: body({ type: "object", required: ["responseMinutes", "resolutionMinutes"], properties: { responseMinutes: { type: "integer" }, resolutionMinutes: { type: "integer", description: "Must be longer than responseMinutes" } } }), ok: { status: "200", description: "Updated policy", schema: ref("SlaPolicy") } }) },

    "/work-orders": {
      post: op({ tag: "work-orders", summary: "Report a problem", description: "Any signed-in user can. Only managers may set `priority`; everyone else gets MEDIUM. SLA deadlines are set from the priority.", requestBody: body({ type: "object", required: ["title", "description", "buildingId", "category"], properties: { title: { type: "string" }, description: { type: "string" }, buildingId: { type: "integer" }, locationDetail: { type: "string" }, category: CATEGORY, priority: PRIORITY } }), ok: { status: "201", description: "The new ticket", schema: ref("WorkOrder") } }),
      get: op({ tag: "work-orders", summary: "List tickets I can see", description: "Requesters see their own; technicians see what is assigned to them plus what they reported; managers and admins see all.", params: [...page, query("status", STATUS), query("priority", PRIORITY), query("category", CATEGORY), query("buildingId", { type: "integer" }), query("assigneeId", { type: "integer" }), query("requesterId", { type: "integer" }), query("search", { type: "string" }, "Title or ticket number"), query("mine", { type: "boolean" }), query("overdue", { type: "boolean" }), query("sort", { type: "string", enum: ["newest", "oldest", "dueSoonest"] })], ok: { status: "200", description: "A page of tickets", schema: paged("WorkOrder") } }),
    },
    "/work-orders/{id}": { get: op({ tag: "work-orders", summary: "One ticket with its timeline", description: "A ticket you may not see is reported as 404, not 403.", params: [idParam()], ok: { status: "200", description: "The ticket", schema: ref("WorkOrder") } }) },
    "/work-orders/{id}/assign": { post: op({ tag: "work-orders", summary: "Assign or reassign a technician", roles: "MANAGER, ADMIN", params: [idParam()], requestBody: body({ type: "object", required: ["assigneeId"], properties: { assigneeId: { type: "integer" } } }), ok: { status: "200", description: "The updated ticket", schema: ref("WorkOrder") } }) },
    "/work-orders/{id}/suggestions": { get: op({ tag: "work-orders", summary: "Ranked technician suggestions", roles: "MANAGER, ADMIN", description: "Ranked by specialty match, then priority-weighted workload.", params: [idParam()] }) },
    "/work-orders/{id}/auto-assign": { post: op({ tag: "work-orders", summary: "Assign to the best-ranked technician", roles: "MANAGER, ADMIN", params: [idParam()], ok: { status: "200", description: "The updated ticket", schema: ref("WorkOrder") } }) },
    "/work-orders/{id}/transition": { post: op({ tag: "work-orders", summary: "Move a ticket along the workflow", description: "Allowed moves depend on the current status and your relation to the ticket (see docs/architecture.md). A written `note` is required for ON_HOLD, RESOLVED, reopening and most cancellations. Resuming from ON_HOLD moves the SLA deadlines later by the time held. Answers 409 for an impossible move, 403 if it is not yours to make.", params: [idParam()], requestBody: body({ type: "object", required: ["to"], properties: { to: STATUS, note: { type: "string" } } }), ok: { status: "200", description: "The updated ticket", schema: ref("WorkOrder") } }) },
    "/work-orders/{id}/comments": { post: op({ tag: "work-orders", summary: "Add a comment to the timeline", params: [idParam()], requestBody: body({ type: "object", required: ["message"], properties: { message: { type: "string" } } }), ok: { status: "201", description: "The updated ticket", schema: ref("WorkOrder") } }) },
    "/work-orders/{id}/priority": { put: op({ tag: "work-orders", summary: "Change priority", roles: "MANAGER, ADMIN", description: "Deadlines are recomputed from the original creation time with the new targets.", params: [idParam()], requestBody: body({ type: "object", required: ["priority"], properties: { priority: PRIORITY } }), ok: { status: "200", description: "The updated ticket", schema: ref("WorkOrder") } }) },

    "/notifications": { get: op({ tag: "notifications", summary: "My notifications, newest first", params: [...page, query("unreadOnly", { type: "boolean" })], ok: { status: "200", description: "A page of notifications", schema: paged("Notification") } }) },
    "/notifications/unread-count": { get: op({ tag: "notifications", summary: "How many unread notifications I have" }) },
    "/notifications/read-all": { post: op({ tag: "notifications", summary: "Mark all my notifications as read" }) },
    "/notifications/{id}/read": { post: op({ tag: "notifications", summary: "Mark one notification as read", params: [idParam()], ok: { status: "204", description: "Marked" } }) },

    "/dashboard": { get: op({ tag: "dashboard", summary: "Statistics for the tickets I can see", description: "Counts by status and priority, overdue and escalated totals, SLA compliance and average resolution time over 30 days, tickets per day, and (for managers) busiest buildings and technician workload." }) },

    "/chat": { post: op({ tag: "chat", summary: "Ask the assistant", description: "A plain assistant that explains how FixTrack works. It cannot see your tickets. Answers 503 if the language model is unavailable.", requestBody: body({ type: "object", required: ["message"], properties: { message: { type: "string", maxLength: 1000 } } }), ok: { status: "200", description: "The answer", schema: ref("ChatMessage") } }) },
    "/chat/history": {
      get: op({ tag: "chat", summary: "My recent conversation", ok: { status: "200", description: "Oldest first", schema: { type: "array", items: ref("ChatMessage") } } }),
      delete: op({ tag: "chat", summary: "Clear my conversation", ok: { status: "204", description: "Cleared" } }),
    },
  },
};

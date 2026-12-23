import express from "express";
import request from "supertest";
import { afterAll, describe, expect, it } from "vitest";
import { z } from "zod";
import { createApp } from "../src/app";
import { closeDb } from "../src/db/knex";
import { errorHandler } from "../src/middleware/errorHandler";
import { validate } from "../src/middleware/validate";
import { AppError, conflict, forbidden, notFound, unauthorized } from "../src/utils/errors";

afterAll(closeDb);

describe("app", () => {
  const app = createApp();

  it("answers the health check", async () => {
    const res = await request(app).get("/api/v1/health");
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: "ok", service: "fixtrack-api", database: "ok" });
  });

  it("returns the standard error shape for unknown routes", async () => {
    const res = await request(app).get("/api/v1/nope");
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe("not_found");
  });

  it("rejects malformed JSON with a 400, not a 500", async () => {
    const res = await request(app).post("/api/v1/health").set("Content-Type", "application/json").send("{bad json");
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("bad_request");
  });

  it("sets security headers and hides the framework", async () => {
    const res = await request(app).get("/api/v1/health");
    expect(res.headers["x-powered-by"]).toBeUndefined();
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
  });
});

describe("error handling", () => {
  const appWith = (handler: express.RequestHandler) => {
    const a = express();
    a.use(express.json());
    a.post("/t", validate({ body: z.object({ name: z.string().min(2), age: z.coerce.number().int() }) }), handler);
    a.get("/boom", () => { throw new Error("secret internals"); });
    a.get("/async-boom", async () => { throw new Error("secret internals"); });
    a.get("/app/:kind", (req) => {
      const kinds: Record<string, AppError> = { 401: unauthorized(), 403: forbidden(), 404: notFound("Nothing here."), 409: conflict("Clash.", { id: 1 }) };
      throw kinds[req.params.kind as string];
    });
    a.use(errorHandler);
    return a;
  };

  it("validate() passes parsed values to the handler and reports field errors", async () => {
    const app = appWith((req, res) => { res.json(req.body); });
    const ok = await request(app).post("/t").send({ name: "Bo", age: "42" });
    expect(ok.body).toEqual({ name: "Bo", age: 42 }); // string coerced to a number

    const bad = await request(app).post("/t").send({ name: "B", age: "x" });
    expect(bad.status).toBe(400);
    expect(bad.body.error.code).toBe("validation_error");
    expect(bad.body.error.details.map((d: { field: string }) => d.field).sort()).toEqual(["age", "name"]);
  });

  it.each([["401", 401, "not_authenticated"], ["403", 403, "permission_denied"], ["404", 404, "not_found"], ["409", 409, "conflict"]])(
    "maps AppError %s to its status and code", async (kind, status, code) => {
      const res = await request(appWith(() => undefined)).get(`/app/${kind}`);
      expect(res.status).toBe(status);
      expect(res.body.error.code).toBe(code);
    });

  it("includes details from AppError", async () => {
    const res = await request(appWith(() => undefined)).get("/app/409");
    expect(res.body.error.details).toEqual({ id: 1 });
  });

  it("hides internals of unexpected errors, sync and async", async () => {
    for (const path of ["/boom", "/async-boom"]) {
      const res = await request(appWith(() => undefined)).get(path);
      expect(res.status).toBe(500);
      expect(res.body.error.code).toBe("server_error");
      expect(JSON.stringify(res.body)).not.toContain("secret internals");
    }
  });
});

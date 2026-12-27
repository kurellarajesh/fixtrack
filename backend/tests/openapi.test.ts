import request from "supertest";
import { afterAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app";
import { closeDb } from "../src/db/knex";
import { openApiDocument } from "../src/docs/openapi";

const app = createApp();
afterAll(closeDb);

type Operation = { security?: unknown[]; responses: Record<string, unknown> };
const doc = openApiDocument as { paths: Record<string, Record<string, Operation>>; components: { schemas: Record<string, unknown> } };
const operations = Object.entries(doc.paths).flatMap(([path, methods]) => Object.entries(methods).map(([method, op]) => ({ path, method, op })));

describe("API documentation", () => {
  it("serves the OpenAPI document and the Swagger UI", async () => {
    const json = await request(app).get("/api/openapi.json");
    expect(json.status).toBe(200);
    expect(json.body.openapi).toBe("3.0.3");
    const ui = await request(app).get("/api/docs/");
    expect(ui.status).toBe(200);
    expect(ui.headers["content-type"]).toMatch(/html/);
    expect(ui.text).toContain("swagger-ui");
  });

  it("documents all 34 endpoints (raise this number when you add an endpoint, and document it)", () => {
    expect(operations.length).toBe(34);
  });

  it("only references schemas that exist", () => {
    const refs = [...JSON.stringify(openApiDocument).matchAll(/#\/components\/schemas\/(\w+)/g)].map((m) => m[1]!);
    for (const name of new Set(refs)) expect(doc.components.schemas, `missing schema ${name}`).toHaveProperty(name);
  });

  it("every documented endpoint really exists in the application", async () => {
    for (const { path, method } of operations) {
      const url = `/api/v1${path.replace(/\{\w+\}/g, "1")}`;
      const res = await (request(app) as never as Record<string, (u: string) => request.Test>)[method]!(url).send({});
      expect(res.body?.error?.message ?? "", `${method.toUpperCase()} ${path} is documented but not implemented`).not.toMatch(/^Route not found/);
    }
  });

  it("the documented 'requires sign-in' flag matches the real behaviour", async () => {
    for (const { path, method, op } of operations) {
      const url = `/api/v1${path.replace(/\{\w+\}/g, "1")}`;
      const res = await (request(app) as never as Record<string, (u: string) => request.Test>)[method]!(url).send({});
      const documentedAsProtected = Boolean(op.security?.length);
      expect(res.status === 401, `${method.toUpperCase()} ${path}: documented protected=${documentedAsProtected}, got HTTP ${res.status}`).toBe(documentedAsProtected);
    }
  });

  it("documents the error response for protected endpoints", () => {
    for (const { path, method, op } of operations) {
      if (op.security?.length) expect(op.responses, `${method} ${path}`).toHaveProperty("401");
    }
  });
});

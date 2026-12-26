import request from "supertest";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app";
import { closeDb, db } from "../src/db/knex";
import { SYSTEM_PROMPT } from "../src/modules/chatbot/prompts";
import { EchoProvider, OllamaProvider, ProviderUnavailable, getProvider } from "../src/modules/chatbot/providers";
import { chatService } from "../src/modules/chatbot/chat.service";
import { makeUser, resetDb } from "./helpers";

const app = createApp();
beforeEach(resetDb);
afterAll(closeDb);

const ok = (body: unknown) => async () => ({ ok: true, status: 200, json: async () => body });

describe("Ollama provider", () => {
  it("posts the model and messages to /api/chat and returns the trimmed answer", async () => {
    const seen: { url?: string; body?: Record<string, unknown> } = {};
    const fetchImpl = vi.fn(async (url: string, init: { body: string }) => {
      seen.url = url;
      seen.body = JSON.parse(init.body);
      return { ok: true, status: 200, json: async () => ({ message: { role: "assistant", content: "  Hello there  " } }) };
    });
    const provider = new OllamaProvider("http://ollama:11434/", "gemma3", 5000, fetchImpl as never);
    expect(await provider.chat([{ role: "user", content: "hi" }])).toBe("Hello there");
    expect(seen.url).toBe("http://ollama:11434/api/chat"); // trailing slash handled
    expect(seen.body).toMatchObject({ model: "gemma3", stream: false, messages: [{ role: "user", content: "hi" }] });
  });

  it.each([
    ["a server error", async () => ({ ok: false, status: 500, json: async () => ({}) })],
    ["an unexpected body", ok({ unexpected: true })],
    ["an empty answer", ok({ message: { content: "   " } })],
    ["a network failure", async () => { throw new Error("ECONNREFUSED"); }],
  ])("turns %s into ProviderUnavailable", async (_name, fetchImpl) => {
    await expect(new OllamaProvider("http://x", "m", 5000, fetchImpl as never).chat([])).rejects.toBeInstanceOf(ProviderUnavailable);
  });

  it("gives up on a model that never answers", async () => {
    const hang = (_url: string, init: { signal: AbortSignal }) => new Promise((_res, rej) => init.signal.addEventListener("abort", () => rej(new Error("aborted"))));
    await expect(new OllamaProvider("http://x", "m", 30, hang as never).chat([])).rejects.toBeInstanceOf(ProviderUnavailable);
  });

  it("the echo provider repeats the last question, and the default provider is echo in tests", async () => {
    expect(await new EchoProvider().chat([{ role: "user", content: "a" }, { role: "assistant", content: "b" }, { role: "user", content: "c" }])).toBe("(echo) You asked: c");
    expect(getProvider()).toBeInstanceOf(EchoProvider);
  });
});

describe("chat API", () => {
  const ask = (u: { auth: Record<string, string> }, message: unknown) => request(app).post("/api/v1/chat").set(u.auth).send({ message });

  it("requires authentication", async () => {
    expect((await request(app).post("/api/v1/chat").send({ message: "hi" })).status).toBe(401);
    expect((await request(app).get("/api/v1/chat/history")).status).toBe(401);
  });

  it("answers and stores both messages", async () => {
    const u = await makeUser();
    const res = await ask(u, "How do I report a leak?");
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ role: "assistant", content: "(echo) You asked: How do I report a leak?" });
    expect((await db("chat_messages").orderBy("id")).map((m) => m.role)).toEqual(["user", "assistant"]);
  });

  it("validates the message", async () => {
    const u = await makeUser();
    for (const bad of ["", "   ", "x".repeat(1001), undefined, 42]) expect((await ask(u, bad)).status).toBe(400);
    expect(await db("chat_messages").count({ n: "*" }).first()).toMatchObject({ n: 0 });
  });

  it("keeps each user's history private and ordered, and clears only the caller's", async () => {
    const a = await makeUser();
    const b = await makeUser();
    await ask(a, "first");
    await ask(a, "second");
    await ask(b, "only b");
    const mine = (await request(app).get("/api/v1/chat/history").set(a.auth)).body;
    expect(mine.map((m: { role: string }) => m.role)).toEqual(["user", "assistant", "user", "assistant"]);
    expect(JSON.stringify(mine)).not.toContain("only b");
    expect((await request(app).delete("/api/v1/chat/history").set(a.auth)).status).toBe(204);
    expect((await request(app).get("/api/v1/chat/history").set(a.auth)).body).toEqual([]);
    expect((await request(app).get("/api/v1/chat/history").set(b.auth)).body).toHaveLength(2);
  });

  it("sends the system prompt, and only the most recent messages, to the model", async () => {
    const u = await makeUser();
    const chat = vi.fn().mockResolvedValue("ok");
    for (let i = 0; i < 8; i++) await chatService.reply(u.id, `q${i}`, { chat });
    const sent = chat.mock.calls.at(-1)![0];
    expect(sent[0]).toEqual({ role: "system", content: SYSTEM_PROMPT });
    expect(sent.at(-1)).toEqual({ role: "user", content: "q7" });
    expect(sent).toHaveLength(1 + 10 + 1); // system + the last 10 stored messages (default limit) + the new question
  });

  it("answers 503 when the model is down and stores nothing", async () => {
    const u = await makeUser();
    const down = { chat: async () => { throw new ProviderUnavailable("The assistant is not available right now."); } };
    await expect(chatService.reply(u.id, "hello", down)).rejects.toMatchObject({ status: 503, code: "service_unavailable" });
    expect(await db("chat_messages").count({ n: "*" }).first()).toMatchObject({ n: 0 });
  });

  it("lets unexpected provider bugs surface as server errors instead of hiding them", async () => {
    const u = await makeUser();
    await expect(chatService.reply(u.id, "hi", { chat: async () => { throw new TypeError("bug"); } })).rejects.toBeInstanceOf(TypeError);
  });

  it("limits how fast one address can ask", async () => {
    const u = await makeUser();
    const limited = createApp({ chatRateLimitMax: 2 });
    const statuses: number[] = [];
    for (let i = 0; i < 4; i++) statuses.push((await request(limited).post("/api/v1/chat").set(u.auth).send({ message: "hi" })).status);
    expect(statuses).toEqual([200, 200, 429, 429]);
  });
});

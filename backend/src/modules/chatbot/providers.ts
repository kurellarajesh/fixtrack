/**
 * Chat providers. The rest of the app depends only on `ChatProvider`, so the language-model backend can be swapped through
 * configuration (CHATBOT_PROVIDER) without touching any other code.
 */
import { env } from "../../config/env";
import { logger } from "../../utils/logger";

export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface ChatProvider {
  chat(messages: ChatMessage[]): Promise<string>;
}

/** The model backend could not be reached or gave an unusable answer. */
export class ProviderUnavailable extends Error {}

type FetchLike = (url: string, init: { method: string; headers: Record<string, string>; body: string; signal: AbortSignal }) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

/** Talks to a locally hosted model (default Gemma 3) through Ollama's /api/chat endpoint. */
export class OllamaProvider implements ChatProvider {
  constructor(
    private readonly url: string,
    private readonly model: string,
    private readonly timeoutMs: number,
    private readonly fetchImpl: FetchLike = fetch as unknown as FetchLike,
  ) {}

  async chat(messages: ChatMessage[]): Promise<string> {
    try {
      const response = await this.fetchImpl(`${this.url.replace(/\/$/, "")}/api/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ model: this.model, messages, stream: false }),
        signal: AbortSignal.timeout(this.timeoutMs), // a hung model must not hang the request forever
      });
      if (!response.ok) throw new Error(`Ollama answered HTTP ${response.status}`);
      const data = (await response.json()) as { message?: { content?: unknown } };
      const content = typeof data.message?.content === "string" ? data.message.content.trim() : "";
      if (!content) throw new Error("Ollama returned an empty answer");
      return content;
    } catch (err) {
      logger.warn({ err }, "Chat provider failed");
      throw new ProviderUnavailable("The assistant is not available right now.");
    }
  }
}

/** Deterministic stand-in for development and tests: no model required. */
export class EchoProvider implements ChatProvider {
  async chat(messages: ChatMessage[]): Promise<string> {
    const last = [...messages].reverse().find((m) => m.role === "user");
    return `(echo) You asked: ${last?.content ?? ""}`;
  }
}

export function getProvider(): ChatProvider {
  return env.CHATBOT_PROVIDER === "ollama" ? new OllamaProvider(env.OLLAMA_URL, env.OLLAMA_MODEL, env.CHATBOT_TIMEOUT_MS) : new EchoProvider();
}

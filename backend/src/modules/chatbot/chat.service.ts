import { env } from "../../config/env";
import { db } from "../../db/knex";
import { unavailable } from "../../utils/errors";
import { logger } from "../../utils/logger";
import { SYSTEM_PROMPT } from "./prompts";
import { ProviderUnavailable, getProvider, type ChatMessage, type ChatProvider } from "./providers";

interface Row {
  id: number;
  user_id: number;
  role: "user" | "assistant";
  content: string;
  created_at: Date;
}

const toDto = (r: Row) => ({ id: r.id, role: r.role, content: r.content, createdAt: r.created_at.toISOString() });

export const chatService = {
  /**
   * Answer a question. The model is called first and the exchange is stored only if it succeeded, so a failure leaves no
   * orphan question in the history. The model call happens outside any transaction, so a slow model never holds one open.
   */
  async reply(userId: number, message: string, provider: ChatProvider = getProvider()) {
    const recent = env.CHATBOT_HISTORY_LIMIT === 0 ? [] : ((await db<Row>("chat_messages").where({ user_id: userId }).orderBy("id", "desc").limit(env.CHATBOT_HISTORY_LIMIT)) as Row[]).reverse();
    const messages: ChatMessage[] = [{ role: "system", content: SYSTEM_PROMPT }, ...recent.map((r) => ({ role: r.role, content: r.content })), { role: "user", content: message }];

    let answer: string;
    try {
      answer = await provider.chat(messages);
    } catch (err) {
      if (err instanceof ProviderUnavailable) throw unavailable(err.message);
      throw err;
    }

    const savedId = await db.transaction(async (trx) => {
      await trx("chat_messages").insert({ user_id: userId, role: "user", content: message });
      const [id] = await trx("chat_messages").insert({ user_id: userId, role: "assistant", content: answer });
      return id as number;
    });
    logger.info({ userId, historySent: recent.length }, "Chat reply");
    return toDto((await db<Row>("chat_messages").where({ id: savedId }).first())!);
  },

  async history(userId: number, limit = 50) {
    const rows = (await db<Row>("chat_messages").where({ user_id: userId }).orderBy("id", "desc").limit(limit)) as Row[];
    return rows.reverse().map(toDto);
  },

  async clear(userId: number): Promise<void> {
    await db("chat_messages").where({ user_id: userId }).delete();
  },
};

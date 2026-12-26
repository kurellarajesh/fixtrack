import { db } from "../../db/knex";
import { notFound } from "../../utils/errors";
import { logger } from "../../utils/logger";
import { sendMail } from "../../utils/mailer";
import { offsetOf } from "../../utils/pagination";

export type NotificationType = "NEW_TICKET" | "ASSIGNED" | "STATUS" | "COMMENT" | "PRIORITY" | "ESCALATION" | "AUTO_CLOSED";

interface NotificationRow {
  id: number;
  user_id: number;
  work_order_id: number | null;
  type: NotificationType;
  message: string;
  is_read: number;
  created_at: Date;
}

const toDto = (n: NotificationRow) => ({
  id: n.id,
  workOrderId: n.work_order_id,
  type: n.type,
  message: n.message,
  isRead: Boolean(n.is_read),
  createdAt: n.created_at.toISOString(),
});

export interface Outgoing {
  workOrderId: number | null;
  type: NotificationType;
  message: string;
  /** Also send an email (used for things people should not miss: assignments and escalations). */
  email?: { subject: string };
}

export const notificationService = {
  /**
   * Notify people. Never throws: a notification problem must not undo or fail the change that caused it, so errors are
   * logged and swallowed. The person who caused the event is never notified about their own action.
   */
  async notify(recipientIds: Array<number | null | undefined>, n: Outgoing, actorId?: number | null): Promise<void> {
    try {
      const ids = [...new Set(recipientIds.filter((id): id is number => typeof id === "number" && id !== actorId))];
      if (ids.length === 0) return;
      const users = await db("users").whereIn("id", ids).where({ is_active: 1 }).select("id", "email");
      if (users.length === 0) return;

      await db("notifications").insert(users.map((u) => ({ user_id: u.id, work_order_id: n.workOrderId, type: n.type, message: n.message })));
      if (n.email) {
        await Promise.all(users.map((u) => sendMail({ to: u.email, subject: n.email!.subject, text: n.message })));
      }
    } catch (err) {
      logger.error({ err, type: n.type, workOrderId: n.workOrderId }, "Failed to create notification");
    }
  },

  /** Everyone who triages tickets. */
  async managerIds(): Promise<number[]> {
    const rows = await db("users").whereIn("role", ["MANAGER", "ADMIN"]).where({ is_active: 1 }).select("id");
    return rows.map((r) => r.id as number);
  },

  async list(userId: number, opts: { unreadOnly: boolean; page: number; pageSize: number }) {
    const base = db<NotificationRow>("notifications").where({ user_id: userId }).modify((q) => {
      if (opts.unreadOnly) q.where({ is_read: 0 });
    });
    const counted = (await base.clone().count({ n: "*" }).first()) as { n: number } | undefined;
    const rows = await base.clone().orderBy("created_at", "desc").orderBy("id", "desc").limit(opts.pageSize).offset(offsetOf(opts.page, opts.pageSize));
    return { items: rows.map(toDto), page: opts.page, pageSize: opts.pageSize, total: Number(counted?.n ?? 0) };
  },

  async unreadCount(userId: number): Promise<number> {
    const counted = (await db("notifications").where({ user_id: userId, is_read: 0 }).count({ n: "*" }).first()) as { n: number } | undefined;
    return Number(counted?.n ?? 0);
  },

  /** You can only mark your own notifications; someone else's is "not found". */
  async markRead(userId: number, id: number): Promise<void> {
    const updated = await db("notifications").where({ id, user_id: userId }).update({ is_read: 1 });
    if (updated === 0) throw notFound("Notification not found.");
  },

  async markAllRead(userId: number): Promise<number> {
    return db("notifications").where({ user_id: userId, is_read: 0 }).update({ is_read: 1 });
  },
};

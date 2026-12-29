import { useCallback, useEffect, useState } from "react";
import { api } from "../api/client";

export const NOTIFICATIONS_CHANGED = "ft:notifications-changed";
const POLL_MS = 30_000;

/** Tell the app that notifications were read, so the unread badge refreshes immediately. */
export const announceNotificationsChanged = () => window.dispatchEvent(new Event(NOTIFICATIONS_CHANGED));

/** How many notifications are unread. Refreshes every 30 seconds and whenever something marks notifications as read. */
export function useUnreadCount(enabled: boolean): number {
  const [count, setCount] = useState(0);

  const refresh = useCallback(() => {
    api.get<{ count: number }>("/notifications/unread-count").then(({ data }) => setCount(data.count)).catch(() => {
      /* a failed poll should never disturb the page; the next one will try again */
    });
  }, []);

  useEffect(() => {
    if (!enabled) return;
    refresh();
    const timer = setInterval(refresh, POLL_MS);
    window.addEventListener(NOTIFICATIONS_CHANGED, refresh);
    return () => {
      clearInterval(timer);
      window.removeEventListener(NOTIFICATIONS_CHANGED, refresh);
    };
  }, [enabled, refresh]);

  return count;
}

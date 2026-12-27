/**
 * One-line Telegram alert when a generation fails for a reason on our side
 * (AI provider, timeout, internal). Goes to the same group as orders and leads.
 *
 * Env: TELEGRAM_BOT_TOKEN, CHAT_ID (shared with orders), and optionally
 *   TELEGRAM_ALERT_MENTION   e.g. "@username" — appended so that person gets a notification.
 *
 * The same error is sent once and then stays quiet for REPEAT_MS, or until a generation
 * succeeds again, so an outage does not flood the group.
 */
import { RenderErrorKind } from "../../model/RoomVisualization";

const REPEAT_MS = 6 * 60 * 60 * 1000;
const MAX_REASON = 120;
const lastSent = new Map<string, number>();

/** Errors caused by the shopper's own photo are not worth an alert. */
const ALERT_KINDS: RenderErrorKind[] = ["provider", "timeout", "internal"];

/** "OpenAI 400: {…"message": "The model 'x' does not exist."…}" → "The model 'x' does not exist." */
export const shortReason = (error: string): string => {
  const fromJson = error.match(/"message"\s*:\s*"((?:[^"\\]|\\.)*)"/)?.[1]?.replace(/\\(.)/g, "$1");
  const reason = (fromJson || error).replace(/\s+/g, " ").trim();
  return reason.length > MAX_REASON ? `${reason.slice(0, MAX_REASON - 1)}…` : reason;
};

export const alertRenderFailure = (error: string, kind: RenderErrorKind): void => {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const chatId = process.env.CHAT_ID;
  if (!token || !chatId || !ALERT_KINDS.includes(kind)) return;

  const reason = shortReason(error);
  const now = Date.now();
  if (now - (lastSent.get(reason) || 0) < REPEAT_MS) return;
  lastSent.set(reason, now);

  const mention = (process.env.TELEGRAM_ALERT_MENTION || "").trim();
  const text = `⚠️ Визуализатор: ${reason}${mention ? ` ${mention}` : ""}`;
  // Fire and forget: an alert must never slow down or break the request.
  fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ chat_id: chatId, text, disable_web_page_preview: true }),
  })
    .then((res) => { if (!res.ok) console.warn(`[visualizer] Telegram alert failed: ${res.status}`); })
    .catch((e) => console.warn("[visualizer] Telegram alert failed:", (e as Error).message));
};

/** A successful generation ends the outage, so the next failure is reported again. */
export const clearRenderAlerts = (): void => lastSent.clear();

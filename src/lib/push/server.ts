import "server-only";
import { sendNotification, setVapidDetails, WebPushError } from "web-push";

const PUBLIC_KEY = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? "";
const PRIVATE_KEY = process.env.VAPID_PRIVATE_KEY ?? "";
const SUBJECT = process.env.VAPID_SUBJECT || "https://life-os.vercel.app";

let configured = false;
export function pushConfigured(): boolean {
  if (!PUBLIC_KEY || !PRIVATE_KEY) return false;
  if (!configured) {
    setVapidDetails(SUBJECT, PUBLIC_KEY, PRIVATE_KEY);
    configured = true;
  }
  return true;
}

export interface StoredSubscription {
  endpoint: string;
  p256dh: string;
  auth: string;
}

/** 보낸 결과: ok / gone(구독 만료 → 지워야 함) / error */
export async function sendPush(sub: StoredSubscription, payload: unknown): Promise<"ok" | "gone" | "error"> {
  try {
    await sendNotification({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } }, JSON.stringify(payload), {
      TTL: 6 * 3600,
      urgency: "normal",
    });
    return "ok";
  } catch (e) {
    if (e instanceof WebPushError && (e.statusCode === 404 || e.statusCode === 410)) return "gone";
    console.warn("[push] send failed:", e instanceof Error ? e.message : e);
    return "error";
  }
}

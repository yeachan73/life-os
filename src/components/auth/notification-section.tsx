"use client";

import { useEffect, useState } from "react";
import { Bell } from "lucide-react";
import { toast } from "sonner";
import { Switch } from "@/components/ui/switch";
import { getSupabaseBrowser } from "@/lib/supabase/client";
import { useLife } from "@/lib/store";

const VAPID = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? "";

function keyBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const pad = "=".repeat((4 - (base64url.length % 4)) % 4);
  const raw = atob((base64url + pad).replace(/-/g, "+").replace(/_/g, "/"));
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

type Support = "ok" | "ios-browser" | "unsupported" | "not-configured";

function detectSupport(): Support {
  if (!VAPID) return "not-configured";
  const ios = /iPad|iPhone|iPod/.test(navigator.userAgent);
  const standalone = window.matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;
  if (ios && !standalone) return "ios-browser";
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return "unsupported";
  return "ok";
}

/**
 * 클라우드 모드: 저녁 루틴 알림(웹 푸시). 이 기기 단위로 켜고 끈다.
 * 매일 21시쯤 오늘 아직 체크하지 않은 영양제 · 루틴을 알려주고, 알림의 [다 했어요]로 바로 체크한다.
 */
export function NotificationSection() {
  const { storageMode } = useLife();
  const [support, setSupport] = useState<Support | null>(null);
  const [on, setOn] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (storageMode !== "cloud") return;
    let alive = true;
    const s = detectSupport();
    void (async () => {
      let subscribed = false;
      if (s === "ok") {
        const reg = await navigator.serviceWorker.getRegistration();
        subscribed = !!(await reg?.pushManager.getSubscription()) && Notification.permission === "granted";
      }
      if (!alive) return;
      setSupport(s);
      setOn(subscribed);
    })();
    return () => {
      alive = false;
    };
  }, [storageMode]);

  if (storageMode !== "cloud" || support === null) return null;

  const enable = async () => {
    const sb = getSupabaseBrowser();
    if (!sb) return;
    const permission = await Notification.requestPermission();
    if (permission !== "granted") {
      toast.error("알림 권한이 꺼져 있어요", { description: "브라우저 · 휴대폰 설정에서 이 사이트의 알림을 허용해주세요." });
      return;
    }
    const reg = (await navigator.serviceWorker.getRegistration()) ?? (await navigator.serviceWorker.register("/sw.js"));
    await navigator.serviceWorker.ready;
    const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(VAPID) }));
    const json = sub.toJSON() as { endpoint?: string; keys?: { p256dh?: string; auth?: string } };
    const { data: auth } = await sb.auth.getUser();
    if (!json.endpoint || !json.keys?.p256dh || !json.keys.auth || !auth.user) throw new Error("구독 정보를 만들지 못했어요");
    const { error } = await sb
      .from("push_subscriptions")
      .upsert({ endpoint: json.endpoint, user_id: auth.user.id, p256dh: json.keys.p256dh, auth: json.keys.auth }, { onConflict: "endpoint" });
    if (error) {
      await sub.unsubscribe().catch(() => undefined);
      throw new Error(error.message.includes("push_subscriptions") ? "알림 저장소가 아직 준비되지 않았어요 (push.sql 실행 필요)" : error.message);
    }
    setOn(true);
    toast.success("저녁 알림을 켰어요", { description: "매일 밤 9시쯤 오늘 안 한 루틴을 알려드려요." });
  };

  const disable = async () => {
    const reg = await navigator.serviceWorker.getRegistration();
    const sub = await reg?.pushManager.getSubscription();
    if (sub) {
      await getSupabaseBrowser()?.from("push_subscriptions").delete().eq("endpoint", sub.endpoint);
      await sub.unsubscribe().catch(() => undefined);
    }
    setOn(false);
    toast("저녁 알림을 껐어요");
  };

  const toggle = async (next: boolean) => {
    setBusy(true);
    try {
      await (next ? enable() : disable());
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "알림 설정을 바꾸지 못했어요");
    } finally {
      setBusy(false);
    }
  };

  const hint =
    support === "ios-browser"
      ? "아이폰은 Safari 공유 버튼 › '홈 화면에 추가'로 설치한 앱에서만 알림을 받을 수 있어요. 홈 화면의 Life OS로 열어 다시 켜주세요."
      : support === "unsupported"
        ? "이 브라우저는 알림을 지원하지 않아요."
        : support === "not-configured"
          ? "서버에 알림 키가 아직 설정되지 않았어요."
          : "매일 밤 9시쯤 오늘 아직 체크하지 않은 영양제 · 루틴을 알려드려요. 알림의 [다 했어요]를 누르면 앱을 열지 않아도 체크돼요. 기기마다 따로 켜요.";

  return (
    <section className="space-y-2">
      <h3 className="flex items-center gap-1.5 text-[13px] font-semibold text-ink-2">
        <Bell strokeWidth={1.75} className="size-4" />
        알림
      </h3>
      <label className="flex min-h-11 items-center justify-between gap-3 rounded-xl border border-line px-3.5 py-2.5">
        <span className="min-w-0">
          <span className="block text-[14px] font-medium text-ink">저녁 루틴 알림</span>
          <span className="mt-0.5 block text-[13px] leading-relaxed text-ink-3">{hint}</span>
        </span>
        <Switch checked={on} disabled={busy || support !== "ok"} onCheckedChange={(v) => void toggle(v)} aria-label="저녁 루틴 알림" />
      </label>
    </section>
  );
}

/*
 * Life OS 서비스 워커
 * 1) 공유 대상: 다른 앱에서 "공유 → Life OS"로 보낸 사진 · 글을 받아 잠시 보관하고 앱(AI 비서)으로 넘긴다.
 * 2) 웹 푸시: 저녁 루틴 알림을 띄우고, [다 했어요]를 누르면 앱을 열지 않고 바로 체크한다.
 * 페이지 · 데이터는 캐시하지 않는다(항상 최신 앱 · 최신 데이터).
 */
const SHARE_CACHE = "life-os-share";
const SHARE_KEY = "/__share/latest";

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (event.request.method === "POST" && url.origin === self.location.origin && url.pathname === "/share-target") {
    event.respondWith(receiveShare(event.request));
  }
});

async function receiveShare(request) {
  try {
    const form = await request.formData();
    const file = form.getAll("image").find((f) => f && typeof f === "object" && f.size > 0 && String(f.type).startsWith("image/"));
    const text = ["title", "text", "url"]
      .map((k) => form.get(k))
      .filter((v) => typeof v === "string" && v.trim())
      .join("\n")
      .slice(0, 4000);
    const cache = await caches.open(SHARE_CACHE);
    await cache.put(
      SHARE_KEY,
      new Response(file || new Blob([]), {
        headers: {
          "Content-Type": file ? file.type : "application/octet-stream",
          "X-Share-Text": encodeURIComponent(text),
          "X-Share-Has-File": file ? "1" : "0",
        },
      }),
    );
    return Response.redirect(new URL("/?shared=1", self.location.origin).href, 303);
  } catch {
    return Response.redirect(new URL("/?shared=retry", self.location.origin).href, 303);
  }
}

self.addEventListener("push", (event) => {
  let p = {};
  try {
    p = event.data ? event.data.json() : {};
  } catch {
    p = { title: "Life OS", body: event.data ? event.data.text() : "" };
  }
  const actions = p.act ? [{ action: "done", title: "다 했어요" }, { action: "open", title: "열기" }] : [];
  event.waitUntil(
    self.registration.showNotification(p.title || "Life OS", {
      body: p.body || "",
      tag: p.tag || "life-os",
      icon: "/icons/icon-192.png",
      badge: "/icons/icon-192.png",
      lang: "ko",
      data: { url: p.url || "/", act: p.act || null },
      actions,
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  const n = event.notification;
  const data = n.data || {};
  n.close();
  if (event.action === "done" && data.act) {
    event.waitUntil(
      fetch("/api/push/act", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data.act),
      })
        .then(async (res) => {
          const ok = res.ok;
          const json = ok ? await res.json().catch(() => ({})) : {};
          return self.registration.showNotification(ok ? "체크했어요" : "체크하지 못했어요", {
            body: ok ? `루틴 ${json.count || 0}개를 오늘 한 것으로 기록했어요.` : "앱을 열어 직접 체크해주세요. (로그인이 필요할 수 있어요)",
            tag: n.tag,
            icon: "/icons/icon-192.png",
            data: { url: data.url || "/" },
          });
        })
        .catch(() => openApp(data.url || "/")),
    );
    return;
  }
  event.waitUntil(openApp(data.url || "/"));
});

async function openApp(url) {
  const target = new URL(url, self.location.origin).href;
  const wins = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
  for (const w of wins) {
    if (new URL(w.url).origin === self.location.origin) {
      await w.focus();
      return w.navigate(target);
    }
  }
  return self.clients.openWindow(target);
}

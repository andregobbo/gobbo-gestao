// Service worker: deixa o app instalável e abre mais rápido (cache do "casco" do app).
// Os dados sempre vêm do Supabase (rede); nada de dados da empresa fica neste cache.
const CACHE = "gobbo-v108";
const CASCO = ["./", "index.html", "css/app.css", "css/gestao-hud.css", "js/app.js", "js/db.js", "js/calc.js", "js/holding.js", "js/config.js",
  "manifest.webmanifest", "jarvis.html", "css/jarvis.css", "js/jarvis.js", "js/jarvis-planeta.js", "js/jarvis-trava.js", "js/jarvis-seguranca.js", "js/jarvis-avisos.js", "js/jarvis-voz.js", "js/jarvis-trilha.js", "js/jarvis-spotify.js", "js/jarvis-youtube.js", "js/jarvis-vozid.js", "cerebro.html", "css/cerebro.css", "js/cerebro.js", "agentes.html", "css/agentes.css", "js/agentes.js",
  "icons/jarvis-192.png", "icons/jarvis-512.png", "icons/jarvis-180.png", "icons/logo.png", "icons/logo.svg", "icons/logo-logistica.png", "icons/icon-192.png", "icons/icon-512.png"];

self.addEventListener("install", e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(CASCO)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE && k !== "jarvis-modelo-voz").map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener("fetch", e => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin || url.pathname.endsWith("demo.json") || url.pathname.endsWith(".onnx")) return; // o modelo de voz tem cache próprio
  // rede primeiro (sempre a versão mais nova); cache só se estiver offline
  e.respondWith(fetch(e.request, { cache: "no-cache" }).then(r => { // confere com o servidor: versão nova vale na hora
    const copia = r.clone();
    caches.open(CACHE).then(c => c.put(e.request, copia));
    return r;
  }).catch(() => caches.match(e.request)));
});

// avisos do JARVIS (notificação push)
self.addEventListener("push", e => {
  let d = {}; try { d = e.data.json(); } catch { d = { titulo: "JARVIS", texto: e.data ? e.data.text() : "" }; }
  e.waitUntil(self.registration.showNotification(d.titulo || "JARVIS", {
    body: d.texto || "", icon: "icons/jarvis-192.png", badge: "icons/jarvis-192.png", tag: d.id || undefined,
    data: { url: "jarvis.html?avisos" }, requireInteraction: !!d.urgente }));
});
self.addEventListener("notificationclick", e => {
  e.notification.close();
  const alvo = new URL(e.notification.data?.url || "jarvis.html", self.registration.scope).href;
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(cs => {
    const j = cs.find(c => c.url.includes("jarvis.html"));
    if (j) { j.focus(); j.postMessage({ tipo: "avisos" }); return; }
    return self.clients.openWindow(alvo);
  }));
});

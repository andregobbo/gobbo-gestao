// J.A.R.V.I.S. · avisos para o André: rotinas, e-mails importantes e alertas gravam em public.jarvis_avisos;
// o banco chama a função jarvis-push, que manda notificação a cada aparelho ativado (iPhone com o app na tela
// de início, Mac no navegador). Com o JARVIS aberto, o aviso também aparece e é falado na hora.
let ctx = null; // { db, responder, falar, aparelho }
const b64url = s => Uint8Array.from(atob((s + "=".repeat((4 - s.length % 4) % 4)).replace(/-/g, "+").replace(/_/g, "/")), c => c.charCodeAt(0));
const suportado = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
const ehIOS = /iPhone|iPad/.test(navigator.userAgent);
const instalado = () => matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;

async function cli() { return ctx.db.supabase(); }
export async function naoLidos() {
  if (ctx.db.getModo() !== "supabase") return [];
  const c = await cli();
  const { data } = await c.from("jarvis_avisos").select("id, criado_em, titulo, texto, urgente, origem").is("lido_em", null).order("criado_em", { ascending: false }).limit(20);
  return data || [];
}
function badge(n) {
  const b = document.getElementById("bAvisos"); if (!b) return;
  b.dataset.n = n || ""; b.title = n ? `${n} aviso(s) novo(s)` : "Avisos e notificações";
  b.classList.toggle("tem", !!n);
}
export async function atualizar() { try { badge((await naoLidos()).length); } catch { /* sem rede */ } }

export async function lerAvisos() {
  const lista = await naoLidos();
  if (!lista.length) return "Nenhum aviso novo, André.";
  const hora = d => new Date(d).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
  const c = await cli();
  await c.from("jarvis_avisos").update({ lido_em: new Date().toISOString() }).in("id", lista.map(a => a.id));
  badge(0);
  return `${lista.length} aviso(s), André:\n` + lista.map(a => `• ${hora(a.criado_em)} · ${a.titulo}${a.texto ? ": " + a.texto : ""}`).join("\n");
}

/** Precisa ser chamado num toque/clique (o navegador só pede a permissão assim). */
export async function ativar() {
  if (!suportado()) return ehIOS && !instalado()
    ? "No iPhone as notificações só funcionam com o JARVIS aberto pelo ícone da tela de início. Abra por lá e diga “Jarvis, ativar notificações”."
    : "Este navegador não aceita notificações do JARVIS.";
  if (ctx.db.getModo() !== "supabase") return "Na demonstração eu não ativo notificações, André.";
  const perm = await Notification.requestPermission();
  if (perm !== "granted") return "As notificações ficaram bloqueadas. Libere nos Ajustes do aparelho para o JARVIS e tente de novo.";
  const c = await cli();
  const { data, error } = await c.functions.invoke("jarvis-push", { body: { acao: "chave" } });
  if (error || !data?.chave) return "Não consegui falar com o servidor de avisos agora. Tente de novo em instantes.";
  const reg = await navigator.serviceWorker.ready;
  const ins = (await reg.pushManager.getSubscription()) || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64url(data.chave) });
  const j = ins.toJSON();
  await c.from("jarvis_push_inscricoes").upsert({ endpoint: j.endpoint, inscricao: j, aparelho: ctx.aparelho() }, { onConflict: "endpoint" });
  localStorage.setItem("jarvis_push_ok", "1");
  await c.from("jarvis_avisos").insert({ origem: "jarvis", titulo: "JARVIS", texto: `Notificações ativadas no ${ctx.aparelho()}. Vou te avisar por aqui.` });
  return `Pronto, André. Notificações ativadas neste aparelho (${ctx.aparelho()}). Enviei um aviso de teste.`;
}
export const ativas = () => suportado() && Notification.permission === "granted" && localStorage.getItem("jarvis_push_ok") === "1";

export async function iniciar(c) {
  ctx = c;
  const b = document.getElementById("bAvisos");
  if (b) b.onclick = async () => ctx.responder(ativas() ? await lerAvisos() : await ativar());
  if (ctx.db.getModo() !== "supabase") return;
  await atualizar();
  const cl = await cli();
  if (!cl.getChannels().some(x => x.topic === "realtime:jarvis-avisos")) {
    cl.channel("jarvis-avisos").on("postgres_changes", { event: "INSERT", schema: "public", table: "jarvis_avisos" }, p => {
      const a = p.new; atualizar();
      // só escrito, sem falar: o JARVIS fala apenas quando o André aciona (pedido de 08/12)
      if (document.visibilityState === "visible" && !(ctx.outroEmUso && ctx.outroEmUso())) (ctx.mostrar || ctx.responder)(`Aviso: ${a.titulo}${a.texto ? ". " + a.texto : ""}`);
    }).subscribe();
  }
  const n = (await naoLidos()).length;
  if (n) setTimeout(() => (ctx.mostrar || ctx.responder)(`Você tem ${n} aviso(s) novo(s). Diga “Jarvis, meus avisos” ou toque no sino.`), 2500); // escrito, sem falar
}

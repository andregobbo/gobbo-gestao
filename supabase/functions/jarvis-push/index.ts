// JARVIS · avisos por notificação push (iPhone com o app na tela de início, Mac no navegador).
// - aviso novo em jarvis_avisos → o banco chama esta função com o token da configuração fechada → envia a todos os aparelhos.
// - o app (sócio logado) pede a chave pública para se inscrever: {acao: "chave"}.
// As chaves VAPID são geradas aqui na primeira vez e ficam em jarvis_push_config (só o servidor lê).
import webpush from "npm:web-push@3.6.7";
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-jarvis-token" };
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...cors, "Content-Type": "application/json" } });
const URL_ = Deno.env.get("SUPABASE_URL")!;
const adm = createClient(URL_, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

async function config() {
  const { data } = await adm.from("jarvis_push_config").select("*").eq("id", 1).single();
  if (data && !data.vapid_publica) {
    const k = webpush.generateVAPIDKeys();
    await adm.from("jarvis_push_config").update({ vapid_publica: k.publicKey, vapid_privada: k.privateKey }).eq("id", 1);
    data.vapid_publica = k.publicKey; data.vapid_privada = k.privateKey;
  }
  return data!;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const corpo = await req.json().catch(() => ({}));
  const cfg = await config();

  // chamada do banco (gatilho do aviso novo)
  if (corpo.aviso_id) {
    if (!cfg?.token || cfg.token.length < 32 || req.headers.get("x-jarvis-token") !== cfg.token) return json({ erro: "sem permissão" }, 403);
    const { data: av } = await adm.from("jarvis_avisos").select("*").eq("id", corpo.aviso_id).single();
    if (!av) return json({ erro: "aviso não encontrado" }, 404);
    webpush.setVapidDetails("https://andregobbo.github.io/gobbo-gestao/", cfg.vapid_publica, cfg.vapid_privada);
    const { data: ins } = await adm.from("jarvis_push_inscricoes").select("id, inscricao");
    const msg = JSON.stringify({ titulo: av.titulo, texto: av.texto, id: av.id, urgente: av.urgente });
    let ok = 0;
    for (const i of ins || []) {
      try { await webpush.sendNotification(i.inscricao, msg, { TTL: 86400, urgency: av.urgente ? "high" : "normal" }); ok++; }
      catch (e) {
        const st = (e as { statusCode?: number }).statusCode;
        if (st === 404 || st === 410) await adm.from("jarvis_push_inscricoes").delete().eq("id", i.id); // aparelho desinscrito
      }
    }
    await adm.from("jarvis_avisos").update({ enviado_em: new Date().toISOString() }).eq("id", av.id);
    return json({ enviados: ok });
  }

  // chamada do app: só sócio logado
  const sb = createClient(URL_, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: req.headers.get("Authorization") || "" } } });
  const { data: socio } = await sb.rpc("is_socio");
  if (socio !== true) return json({ erro: "acesso restrito aos sócios" }, 403);
  if (corpo.acao === "chave") return json({ chave: cfg.vapid_publica });
  return json({ erro: "ação desconhecida" }, 400);
});

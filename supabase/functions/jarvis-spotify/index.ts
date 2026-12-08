// JARVIS · Spotify: dá o play de verdade pela API oficial (conta Premium do André), sem custo.
// Conexão única por OAuth com PKCE (sem segredo de app): o "verificador" fica aqui no servidor, então a volta da
// autorização pode cair em qualquer navegador (Safari, Chrome, o app do JARVIS) que funciona igual.
// Cofre public.jarvis_segredos (só service role lê): 'spotify_client_id' (público), 'spotify_refresh' (token de renovação),
// 'spotify_pkce' (pedido de conexão pendente, vale 15 min). Só sócio logado manda tocar/pausar; a troca do código
// só aceita o 'state' aleatório do pedido pendente.
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type" };
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...cors, "Content-Type": "application/json" } });
const REDIRECT = "https://andregobbo.github.io/gobbo-gestao/spotify.html";
const ESCOPOS = "user-modify-playback-state user-read-playback-state user-read-currently-playing playlist-read-private user-library-read";
const API = "https://api.spotify.com/v1";
const b64url = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const aleatorio = (n: number) => b64url(crypto.getRandomValues(new Uint8Array(n)));
const dorme = (ms: number) => new Promise((r) => setTimeout(r, ms));

const adm = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
async function ler(nome: string) {
  const { data } = await adm.from("jarvis_segredos").select("valor").eq("nome", nome).maybeSingle();
  return (data?.valor as string) || "";
}
const gravar = (nome: string, valor: string) => adm.from("jarvis_segredos").upsert({ nome, valor });

async function tokenAcesso(): Promise<string> {
  const [cid, ref] = await Promise.all([ler("spotify_client_id"), ler("spotify_refresh")]);
  if (!cid || !ref) return "";
  const r = await fetch("https://accounts.spotify.com/api/token", {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: ref, client_id: cid }),
  });
  if (!r.ok) return "";
  const d = await r.json();
  if (d.refresh_token && d.refresh_token !== ref) await gravar("spotify_refresh", d.refresh_token); // o Spotify gira o token
  return d.access_token || "";
}
async function sp(tok: string, caminho: string, op: RequestInit = {}) {
  return await fetch(API + caminho, { ...op, headers: { Authorization: "Bearer " + tok, "Content-Type": "application/json", ...(op.headers || {}) } });
}

// o que tocar: link guardado (playlist/álbum/artista/faixa/Curtidas) ou uma busca falada ("toca Legião Urbana")
async function alvo(tok: string, link: string, busca: string) {
  if (busca) {
    const r = await sp(tok, "/search?" + new URLSearchParams({ q: busca, type: "artist,playlist,track,album", limit: "3", market: "BR" }));
    if (!r.ok) return null;
    const d = await r.json();
    const q = busca.toLowerCase();
    const art = d.artists?.items?.[0], fx = d.tracks?.items?.[0], pl = d.playlists?.items?.filter(Boolean)?.[0], al = d.albums?.items?.[0];
    if (art && art.name.toLowerCase() === q) return { corpo: { context_uri: art.uri }, nome: art.name, embaralhar: true };
    if (/\b(playlist|lista)\b/.test(q) && pl) return { corpo: { context_uri: pl.uri }, nome: pl.name, embaralhar: false };
    if (/\b(album|disco)\b/.test(q) && al) return { corpo: { context_uri: al.uri }, nome: al.name, embaralhar: false };
    if (fx && fx.name.toLowerCase().includes(q.split(" ")[0])) return { corpo: { uris: [fx.uri] }, nome: `${fx.name}, ${fx.artists?.[0]?.name || ""}`, embaralhar: false };
    if (art) return { corpo: { context_uri: art.uri }, nome: art.name, embaralhar: true };
    if (fx) return { corpo: { uris: [fx.uri] }, nome: fx.name, embaralhar: false };
    if (pl) return { corpo: { context_uri: pl.uri }, nome: pl.name, embaralhar: false };
    return null;
  }
  const m = link.match(/(playlist|album|artist|track)\/([A-Za-z0-9]+)/);
  if (m) return m[1] === "track" ? { corpo: { uris: [`spotify:track:${m[2]}`] }, nome: "", embaralhar: false }
    : { corpo: { context_uri: `spotify:${m[1]}:${m[2]}` }, nome: "", embaralhar: m[1] !== "album" };
  // Músicas Curtidas
  const eu = await (await sp(tok, "/me")).json().catch(() => ({}));
  return eu?.id ? { corpo: { context_uri: `spotify:user:${eu.id}:collection` }, nome: "suas Músicas Curtidas", embaralhar: true } : null;
}

// aparelho: o que já está ativo; senão o celular; senão o computador; senão o primeiro disponível
async function aparelho(tok: string, esperarSeg: number) {
  const fim = Date.now() + esperarSeg * 1000;
  do {
    const r = await sp(tok, "/me/player/devices");
    if (r.ok) {
      const ds = ((await r.json()).devices || []).filter((d: { is_restricted: boolean }) => !d.is_restricted);
      const esc = ds.find((d: { is_active: boolean }) => d.is_active) || ds.find((d: { type: string }) => d.type === "Smartphone")
        || ds.find((d: { type: string }) => d.type === "Computer") || ds[0];
      if (esc) return esc as { id: string; name: string; type: string };
    }
    if (Date.now() < fim) await dorme(1500);
  } while (Date.now() < fim);
  return null;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const c = await req.json().catch(() => ({}));
  const acao = String(c.acao || "");

  // volta da autorização: troca o código pelo token (vale só para o pedido pendente)
  if (acao === "trocar") {
    const pend = await ler("spotify_pkce");
    let p: { state?: string; verifier?: string; em?: number } = {};
    try { p = JSON.parse(pend || "{}"); } catch { /* */ }
    if (!p.state || p.state !== c.state || !p.verifier || Date.now() - (p.em || 0) > 15 * 60000) return json({ erro: "pedido de conexão inválido ou vencido" }, 400);
    const cid = await ler("spotify_client_id");
    const r = await fetch("https://accounts.spotify.com/api/token", {
      method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ grant_type: "authorization_code", code: String(c.code || ""), redirect_uri: REDIRECT, client_id: cid, code_verifier: p.verifier }),
    });
    const d = await r.json().catch(() => ({}));
    await gravar("spotify_pkce", "");
    if (!r.ok || !d.refresh_token) return json({ erro: "o Spotify recusou: " + (d.error_description || d.error || r.status) }, 400);
    await gravar("spotify_refresh", d.refresh_token);
    return json({ ok: true });
  }

  // o resto é só para sócio logado
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: req.headers.get("Authorization") || "" } },
  });
  const { data: socio } = await sb.rpc("is_socio");
  if (socio !== true) return json({ erro: "acesso restrito aos sócios" }, 403);

  if (acao === "status") {
    const [cid, ref] = await Promise.all([ler("spotify_client_id"), ler("spotify_refresh")]);
    return json({ app: !!cid, conectado: !!(cid && ref) });
  }
  if (acao === "conectar") { // devolve o endereço de autorização (e guarda o verificador aqui)
    if (c.client_id) {
      if (!/^[0-9a-f]{32}$/i.test(String(c.client_id))) return json({ erro: "Client ID inválido (são 32 letras e números)" }, 400);
      await gravar("spotify_client_id", String(c.client_id).toLowerCase());
    }
    const cid = await ler("spotify_client_id");
    if (!cid) return json({ precisaApp: true });
    const verifier = aleatorio(48), state = aleatorio(24);
    const desafio = b64url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))));
    await gravar("spotify_pkce", JSON.stringify({ state, verifier, em: Date.now() }));
    return json({ url: "https://accounts.spotify.com/authorize?" + new URLSearchParams({
      response_type: "code", client_id: cid, scope: ESCOPOS, redirect_uri: REDIRECT, code_challenge_method: "S256", code_challenge: desafio, state }) });
  }

  const tok = await tokenAcesso();
  if (!tok) return json({ desconectado: true });

  if (acao === "pausar") { const r = await sp(tok, "/me/player/pause", { method: "PUT" }); return json({ ok: r.ok || r.status === 403 }); }
  if (acao === "proxima") { const r = await sp(tok, "/me/player/next", { method: "POST" }); return json({ ok: r.ok }); }
  if (acao === "anterior") { const r = await sp(tok, "/me/player/previous", { method: "POST" }); return json({ ok: r.ok }); }
  if (acao === "continuar") {
    const ap = await aparelho(tok, 0);
    if (!ap) return json({ semAparelho: true });
    const r = await sp(tok, "/me/player/play?device_id=" + ap.id, { method: "PUT" }); return json({ ok: r.ok, aparelho: ap.name });
  }
  if (acao === "volume") {
    const r = await sp(tok, "/me/player/volume?volume_percent=" + Math.max(0, Math.min(100, Math.round(+c.volume || 50))), { method: "PUT" });
    return json({ ok: r.ok });
  }

  if (acao === "desconectar") { await gravar("spotify_refresh", ""); return json({ ok: true }); }
  // ponte da API para o JARVIS (só leitura/controle de música; nada de alterar playlists ou conta)
  if (acao === "api") {
    const metodo = String(c.metodo || "GET").toUpperCase(), caminho = String(c.caminho || "");
    const ok = /^\/(me|search)(\/|\?|$)/.test(caminho) && !/\.\./.test(caminho) &&
      (metodo === "GET" ? /^\/(me(\/player(\/devices|\/currently-playing)?|\/tracks|\/playlists)?|search)(\?|$)/.test(caminho)
        : /^\/me\/player\/(play|pause|next|previous|volume|shuffle)(\?|$)/.test(caminho) && ["PUT", "POST"].includes(metodo));
    if (!ok) return json({ status: 403, erro: "caminho não permitido" });
    const r = await sp(tok, caminho, { method: metodo, ...(c.corpo ? { body: JSON.stringify(c.corpo) } : {}) });
    const d = r.status === 204 || r.status === 202 ? null : await r.json().catch(() => null);
    return json({ status: r.status, dados: d });
  }
  // toca um corpo já escolhido pelo JARVIS assim que um Spotify aparecer (o app foi aberto agora)
  if (acao === "tocar_quando_abrir") {
    const ap = await aparelho(tok, Math.min(40, Math.max(0, +c.esperar || 35)));
    if (!ap) return json({ semAparelho: true });
    const r = await sp(tok, "/me/player/play?device_id=" + ap.id, { method: "PUT", body: JSON.stringify(c.corpo || {}) });
    if (r.ok && c.embaralhar) await sp(tok, `/me/player/shuffle?state=true&device_id=${ap.id}`, { method: "PUT" }).catch(() => {});
    return json({ ok: r.ok, aparelho: ap.name });
  }

  if (acao === "tocar") {
    const o = await alvo(tok, String(c.link || ""), String(c.busca || "").slice(0, 120));
    if (!o) return json({ naoAchou: true });
    const ap = await aparelho(tok, Math.min(40, Math.max(0, +c.esperar || 0)));
    if (!ap) return json({ semAparelho: true, nome: o.nome });
    const r = await sp(tok, "/me/player/play?device_id=" + ap.id, { method: "PUT", body: JSON.stringify(o.corpo) });
    if (!r.ok) {
      const e = await r.json().catch(() => ({}));
      return json({ erro: e?.error?.reason === "PREMIUM_REQUIRED" ? "premium" : (e?.error?.message || String(r.status)) });
    }
    if (o.embaralhar) await sp(tok, `/me/player/shuffle?state=true&device_id=${ap.id}`, { method: "PUT" }).catch(() => {});
    return json({ ok: true, aparelho: ap.name, tipo: ap.type, nome: o.nome });
  }
  return json({ erro: "ação desconhecida" }, 400);
});

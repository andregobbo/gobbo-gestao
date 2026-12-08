// JARVIS × Spotify: o André conecta a conta Premium UMA vez e depois pede por voz ("toca …", "pausa", "próxima", "volume 40").
// Login oficial do Spotify (Authorization Code + PKCE, sem chave secreta). Toda a conversa com o Spotify passa pela função
// jarvis-spotify do Supabase: o token fica só no cofre (jarvis_segredos), nunca no aparelho nem em notas; a volta da
// autorização cai em spotify.html, que funciona em qualquer navegador (Safari, Chrome ou o app do JARVIS).
const RETORNO = "https://andregobbo.github.io/gobbo-gestao/spotify.html";
let ctx = { db: null, pedir: null };
export function iniciar(c) { ctx = { ...ctx, ...c }; }
export const enderecoRetorno = () => RETORNO;

const sem = s => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const umDe = l => l[Math.floor(Math.random() * l.length)];

async function funcao(corpo) {
  if (ctx.db?.getModo() !== "supabase") throw new ErroSpotify(0, "SEM_LOGIN");
  const cli = await ctx.db.supabase();
  const { data, error } = await cli.functions.invoke("jarvis-spotify", { body: corpo });
  if (error) throw new ErroSpotify(0, "SEM_REDE");
  return data || {};
}
let cacheStatus = null;
/** Conectado = o cofre tem a sessão do Spotify (vale para todos os aparelhos do André). */
export async function conectado() {
  if (cacheStatus && Date.now() - cacheStatus.em < 10 * 60000) return cacheStatus.ok;
  try { const d = await funcao({ acao: "status" }); cacheStatus = { ok: !!d.conectado, em: Date.now() }; return cacheStatus.ok; }
  catch { return false; }
}
class ErroSpotify extends Error { constructor(status, motivo) { super(motivo || String(status)); this.status = status; this.motivo = motivo; } }
async function api(caminho, op = {}) {
  const d = await funcao({ acao: "api", caminho, metodo: op.method || "GET", corpo: op.body ? JSON.parse(op.body) : undefined });
  if (d.desconectado) { cacheStatus = null; throw new ErroSpotify(401, "SEM_SESSAO"); }
  if (d.status >= 400) throw new ErroSpotify(d.status, d.dados?.error?.reason || d.dados?.error?.message || d.erro);
  return d.dados ?? null;
}

// ---------------- conectar (uma vez) ----------------
export async function conectar(trocarApp = false) {
  let r = trocarApp ? { precisaApp: true } : await funcao({ acao: "conectar" }).catch(() => null);
  if (r?.precisaApp) {
    const v = await ctx.pedir({ tit: "◈ Conectar o Spotify (só uma vez)", ph: "Client ID do app do Spotify (32 letras e números)",
      sub: `1) Entre em <b>developer.spotify.com/dashboard</b> com sua conta Spotify e toque em <b>Create app</b>.<br>
        2) Nome: <b>JARVIS Gobbo</b>. Em <b>Redirect URI</b> cole exatamente:<br><b style="user-select:all;word-break:break-all">${RETORNO}</b><br>
        3) Marque <b>Web API</b>, aceite os termos e salve.<br>4) Abra o app criado → <b>Settings</b> → copie o <b>Client ID</b> e cole aqui.<br>
        O Client ID não é senha; a senha do Spotify você digita só no site do Spotify.` });
    if (!v) return "Tudo certo, André. Deixei o Spotify pra depois.";
    const cid = v.replace(/\s+/g, "");
    if (!/^[0-9a-f]{32}$/i.test(cid)) return "André, esse Client ID não parece certo: são 32 letras e números, tipo 8f3a… Confere no painel do Spotify e diz de novo: conectar Spotify.";
    r = await funcao({ acao: "conectar", client_id: cid }).catch(() => null);
  }
  if (!r?.url) return "André, não consegui iniciar a conexão com o Spotify" + (r?.erro ? " (" + r.erro + ")" : "") + ". Tenta de novo daqui a pouco.";
  cacheStatus = null;
  setTimeout(() => { location.href = r.url; }, 1800);
  return "Bora, André! Vou abrir a página do Spotify: entra com sua conta e toca em Concordo. Depois é só voltar pro JARVIS e pedir a música.";
}
/** A volta do login agora cai em spotify.html; aqui só limpa um retorno antigo que tenha caído no jarvis.html. */
export async function tratarRetorno() {
  const q = new URLSearchParams(location.search);
  if (!q.has("state") || !(q.has("code") || q.has("error"))) return null;
  history.replaceState(null, "", location.pathname);
  return "André, essa volta do Spotify era de um jeito antigo. Diz “conectar Spotify” de novo que agora vai certinho.";
}
export async function desconectar() {
  await funcao({ acao: "desconectar" }).catch(() => null); cacheStatus = null;
  return "Spotify desconectado, André. Pra voltar, é só dizer: conectar Spotify.";
}

// ---------------- tocar ----------------
async function aparelho() {
  const d = await api("/me/player/devices");
  const lista = (d?.devices || []).filter(x => !x.is_restricted);
  const cel = /iphone|ipad|android|mobile/i.test(navigator.userAgent);
  return lista.find(x => x.is_active) || lista.find(x => (cel ? x.type === "Smartphone" : x.type === "Computer")) || lista[0] || null;
}
// "toca o hino do palmeiras no spotify por favor" → { tipo, termo }
function entender(t) {
  let s = t.replace(/^\s*(ei |e ai )?(jarvis[\s,!.]*)?/, "").replace(/^(por favor[\s,]*)?/, "")
    .replace(/^(toca|toque|tocar|tocando|coloca|coloque|colocar|bota|bote|botar|solta|solte|soltar|poe|ponha|play|reproduz|reproduza|quero ouvir|queria ouvir|me (toca|coloca|bota|solta))\s+/, "")
    .replace(/[\s,]*(no|pelo|la no) spotify\b/, "").replace(/[\s,]*(pra|para) (mim|gente|nos)\b/, "").replace(/([\s,]+(por favor|ai|agora|ja|jarvis))+[\s.!?]*$/, "").replace(/[.!?]+$/, "").trim();
  if (/^(minhas? |as )?(musicas? )?curtidas\b|^minhas musicas$|^(as )?minhas favoritas$/.test(s)) return { tipo: "curtidas" };
  let m;
  if ((m = s.match(/^(a |minha |uma )?playlist\s+(de |do |da |chamada )?(.+)$/))) return { tipo: "playlist", termo: m[3] };
  if ((m = s.match(/^(o |um )?album\s+(de |do |da )?(.+)$/))) return { tipo: "album", termo: m[3] };
  if ((m = s.match(/^(algo|alguma coisa|umas?|musicas?|as musicas|o som|um som|sons?|o melhor)\s+(do|da|de|dos|das)\s+(.+)$/))) return { tipo: "artista", termo: m[3] };
  if ((m = s.match(/^(o |a )?(artista|banda|cantor|cantora)\s+(.+)$/))) return { tipo: "artista", termo: m[3] };
  s = s.replace(/^(a |uma )?(musica|cancao|faixa)\s+/, "").replace(/^(o |a )(?=hino)/, "");
  if (!s || /^(um som|uma musica|musica|som|alguma coisa|algo)$/.test(s)) return { tipo: "curtidas" };
  return { tipo: "faixa", termo: s };
}
async function escolher(p) {
  if (p.tipo === "curtidas") {
    const d = await api("/me/tracks?limit=50");
    const uris = (d?.items || []).map(x => x.track?.uri).filter(Boolean).sort(() => Math.random() - 0.5);
    return uris.length ? { corpo: { uris }, fala: "suas Músicas Curtidas", link: "https://open.spotify.com/collection/tracks" } : null;
  }
  if (p.tipo === "playlist") { // primeiro as playlists do próprio André
    try {
      const minhas = await api("/me/playlists?limit=50");
      const alvo = sem(p.termo), pl = (minhas?.items || []).filter(Boolean).find(x => sem(x.name) === alvo) || (minhas?.items || []).filter(Boolean).find(x => sem(x.name).includes(alvo));
      if (pl) return { corpo: { context_uri: pl.uri }, fala: `sua playlist ${pl.name}`, link: pl.external_urls?.spotify };
    } catch { /* segue para a busca geral */ }
  }
  const tipo = { playlist: "playlist", album: "album", artista: "artist", faixa: "track,artist" }[p.tipo];
  const d = await api(`/search?type=${tipo}&limit=10&market=from_token&q=${encodeURIComponent(p.termo)}`);
  const art = (d?.artists?.items || []).filter(Boolean), fx = (d?.tracks?.items || []).filter(Boolean);
  if (p.tipo === "faixa") {
    // "toca Legião Urbana": se o pedido é o nome exato de um artista, toca o artista; senão, a música mais certeira
    const a = art.find(x => sem(x.name) === sem(p.termo));
    if (a && !fx.some(f => sem(f.name) === sem(p.termo))) return { corpo: { context_uri: a.uri }, fala: `${a.name}`, link: a.external_urls?.spotify };
    const f = fx[0]; if (!f) return null;
    return { corpo: { uris: [f.uri] }, fala: `${f.name}, de ${f.artists.map(x => x.name).slice(0, 2).join(" e ")}`, link: f.external_urls?.spotify };
  }
  const it = (d?.[tipo + "s"]?.items || []).filter(Boolean)[0];
  if (!it) return null;
  return { corpo: { context_uri: it.uri }, fala: p.tipo === "album" ? `o álbum ${it.name}, de ${it.artists?.[0]?.name || ""}` : p.tipo === "artista" ? it.name : `a playlist ${it.name}`, link: it.external_urls?.spotify };
}
async function tocar(t) {
  const p = entender(t);
  const e = await escolher(p);
  if (!e) return `André, procurei “${p.termo || "suas curtidas"}” no Spotify e não achei nada. Tenta falar o nome de outro jeito, ou com o artista junto.`;
  const ap = await aparelho();
  if (!ap) { // nenhum Spotify aberto: abre o app e o servidor dá o play assim que ele aparecer
    funcao({ acao: "tocar_quando_abrir", corpo: e.corpo, embaralhar: p.tipo === "curtidas", esperar: 35 }).catch(() => {});
    setTimeout(() => { location.href = e.link || "https://open.spotify.com/"; }, 1200);
    return `Abrindo o Spotify e já soltando ${e.fala}, André.`;
  }
  await api(`/me/player/play?device_id=${encodeURIComponent(ap.id)}`, { method: "PUT", body: JSON.stringify(e.corpo) });
  if (p.tipo === "curtidas") await api(`/me/player/shuffle?state=true&device_id=${encodeURIComponent(ap.id)}`, { method: "PUT" }).catch(() => {});
  const onde = ap.is_active ? "" : ` no ${ap.name}`;
  return umDe([`Tocando ${e.fala}${onde}. Solta o som!`, `Saindo ${e.fala}${onde}, André.`, `Na pista: ${e.fala}${onde}.`]);
}
// Abertura do bom dia (pedido do André, 08/12): "Back in Black", do AC/DC, como no filme. Só toca se já houver um
// Abertura do bom dia: "Back in Black" (AC/DC), como no filme. Resultado: "tocando" (já saiu num Spotify aberto),
// "abrindo" (nenhum Spotify aberto e abrirApp: abre o app no iPhone e o servidor dá o play assim que ele aparecer) ou false.
let aberturaEm = 0, faixaAbertura = null;
// Back in Black, do AC/DC (a faixa oficial que o André mostrou, 08/12): fixa, sem busca, para entrar rápido e nunca errar a música.
const BACK_IN_BLACK = { id: "08mG3Y1vljYA6bvDt4Wqkj", uri: "spotify:track:08mG3Y1vljYA6bvDt4Wqkj" };
// manda o pedido mesmo que o iPhone saia do JARVIS para abrir o Spotify logo em seguida (keepalive)
async function funcaoQueFica(corpo) {
  const cli = await ctx.db.supabase();
  const { data: { session } } = await cli.auth.getSession();
  const { SUPABASE_URL, SUPABASE_KEY } = await import("./config.js");
  return fetch(SUPABASE_URL.replace(/\/$/, "") + "/functions/v1/jarvis-spotify", { method: "POST", keepalive: true, headers: { "Content-Type": "application/json",
    apikey: SUPABASE_KEY, Authorization: "Bearer " + (session?.access_token || SUPABASE_KEY) }, body: JSON.stringify(corpo) });
}
export async function tocarAbertura(op = {}) {
  if (Date.now() - aberturaEm < 10 * 60000) return "tocando"; // já tocou neste bom dia
  if (!(await conectado())) return false;
  const f = BACK_IN_BLACK, ap = await aparelho().catch(() => null);
  if (!ap) {
    if (!op.abrirApp || (op.podeAbrir && !op.podeAbrir())) return false;
    const pedido = { acao: "tocar_quando_abrir", corpo: { uris: [f.uri], position_ms: 0 }, esperar: 35 };
    funcaoQueFica(pedido).catch(() => funcao(pedido).catch(() => {})); // sem keepalive no aparelho: vai pelo caminho normal
    await new Promise(r => setTimeout(r, 350)); // dá tempo do pedido sair antes de trocar de app
    if (op.podeAbrir && !op.podeAbrir()) return false;
    aberturaEm = Date.now();
    location.href = f.uri; // abre o app do Spotify direto na faixa; o servidor dá o play assim que o iPhone aparecer
    return "abrindo";
  }
  await api(`/me/player/shuffle?state=false&device_id=${encodeURIComponent(ap.id)}`, { method: "PUT" }).catch(() => {});
  await api(`/me/player/play?device_id=${encodeURIComponent(ap.id)}`, { method: "PUT", body: JSON.stringify({ uris: [f.uri], position_ms: 0 }) });
  aberturaEm = Date.now();
  return "tocando";
}
async function volume(t) {
  const st = await api("/me/player");
  if (!st?.device) return "André, não tem nada tocando no Spotify agora pra eu mexer no volume.";
  const atual = st.device.volume_percent ?? 50;
  const n = t.match(/\b(\d{1,3})\b/);
  let v = n ? +n[1] : /(aumenta|sobe|mais alto|mais volume)/.test(t) ? atual + 15 : atual - 15;
  if (/(no maximo|maximo|tudo)/.test(t)) v = 100;
  v = Math.max(0, Math.min(100, v));
  await api(`/me/player/volume?volume_percent=${v}`, { method: "PUT" });
  return `Volume em ${v}%, André.`;
}
async function tocandoAgora() {
  const st = await api("/me/player/currently-playing");
  const it = st?.item;
  if (!it) return "Nada tocando no Spotify agora, André. Silêncio total, tipo escritório às 6 da manhã.";
  return `${st.is_playing ? "Tá tocando" : "Pausada em"} ${it.name}, de ${(it.artists || [it.show]).filter(Boolean).map(x => x.name).slice(0, 2).join(" e ")}.`;
}

// ---------------- comandos por voz ----------------
export const RE_CONECTAR = /(configurar|configura|conectar|conecta|ligar|liga|ativar|ativa|habilitar|habilita|vincular|login).{0,20}\bspotify\b|\bspotify\b.{0,15}(configurar|conectar|ativar|habilitar)/;
export const RE_TROCAR_APP = /(trocar|mudar|novo).{0,15}(client id|app) do spotify/;
export const RE_DESCONECTAR = /(desconectar|desconecta|desligar|desativar|sair do).{0,15}\bspotify\b/;
const RE_TOCA = /^\s*(ei |e ai )?(jarvis[\s,!.]*)?(por favor[\s,]*)?(toca|toque|tocar|solta|solte|soltar|play|reproduz|reproduza|quero ouvir|queria ouvir|me toca|me solta)\s+\S/;
const RE_TOCA_COM_ALVO = /^\s*(ei |e ai )?(jarvis[\s,!.]*)?(por favor[\s,]*)?(coloca|coloque|colocar|bota|bote|botar|poe|ponha|me coloca|me bota)\s+.*\b(musica|cancao|som|spotify|playlist|album|hino|curtidas|banda|cantor|cantora|artista)\b/;
const RE_PAUSA = /^\s*(jarvis[\s,]*)?(pausa|pause|pausar|para a musica|pare a musica|parar a musica|para o som|pare o som|para o spotify|pausa a musica|pausa o som|pausa o spotify|desliga a musica|silencio na musica)\b/;
const RE_CONTINUA = /^\s*(jarvis[\s,]*)?(continua|continue|retoma|retome|despausa|volta a tocar|solta de novo|play)[\s,.!]*(a musica|o som|o spotify)?[\s.!]*$/;
const RE_PROXIMA = /^\s*(jarvis[\s,]*)?(proxima|pula|pule|pular|passa|passe|avanca|avance|troca|troque)\b.{0,12}(musica|faixa|essa|som)?|^\s*(jarvis[\s,]*)?proxima[\s.!]*$/;
const RE_ANTERIOR = /^\s*(jarvis[\s,]*)?(volta|volte|voltar)\b.{0,6}(musica|faixa)?\s*(anterior)|^\s*(jarvis[\s,]*)?(musica anterior|anterior)[\s.!]*$/;
const RE_VOLUME = /(aumenta|aumentar|sobe|subir|abaixa|abaixar|baixa|baixar|diminui|diminuir).{0,10}\b(volume|musica|som do spotify)\b|\bvolume\b.{0,12}(\d{1,3}|maximo|mais alto|mais baixo)/;
const NAO_MUSICA = /(briefing|\bbife\b|bom dia|relatorio|resumo|noticia|agenda|e-?mail|recado|lembrete)/;
const RE_QUAL = /(que|qual) (musica|som) (e essa|e esse|ta tocando|esta tocando)|o que (ta|esta) tocando/;

/** Devolve a resposta (Promise) se o texto for comando de música; senão null. `t` já vem sem acento e minúsculo. */
export function comando(t) {
  if (RE_TROCAR_APP.test(t)) return conectar(true);
  if (RE_DESCONECTAR.test(t)) return desconectar();
  if (RE_CONECTAR.test(t)) return conectar();
  let f = null;
  if (RE_QUAL.test(t)) f = tocandoAgora;
  else if (RE_PAUSA.test(t)) f = async () => { await api("/me/player/pause", { method: "PUT" }); return umDe(["Pausado, André.", "Música em pausa.", "Pausei. O silêncio também é uma trilha."]); };
  else if (RE_CONTINUA.test(t)) f = async () => { await api("/me/player/play", { method: "PUT" }); return "Voltando o som, André."; };
  else if (RE_ANTERIOR.test(t)) f = async () => { await api("/me/player/previous", { method: "POST" }); return "Voltei uma, André."; };
  else if (RE_PROXIMA.test(t) && /(\b(musica|faixa|essa|som)\b|^\s*(jarvis[\s,]*)?proxima[\s.!]*$)/.test(t)) f = async () => { await api("/me/player/next", { method: "POST" }); return umDe(["Próxima!", "Pulei, André.", "Essa não colou, né? Próxima."]); };
  else if (RE_VOLUME.test(t) && !/\b(voz|sua fala)\b/.test(t)) f = () => volume(t);
  else if ((RE_TOCA.test(t) || RE_TOCA_COM_ALVO.test(t)) && !NAO_MUSICA.test(t)) f = () => tocar(t);
  if (!f) return null;
  return (async () => {
    if (!(await conectado())) return "André, o Spotify ainda não tá conectado. Diz “conectar Spotify” que eu te guio, leva um minuto.";
    try { return await f(); }
    catch (e) {
      if (e.motivo === "SEM_LOGIN") return "André, entra no JARVIS com seu login pra eu mexer no Spotify.";
      if (e.motivo === "SEM_REDE") return "André, não consegui falar com o servidor agora. Tenta de novo em instantes.";
      if (e.motivo === "SEM_SESSAO") return "André, a conexão com o Spotify expirou. Diz “conectar Spotify” pra renovar, é rapidinho.";
      if (e.motivo === "PREMIUM_REQUIRED") return "André, o Spotify só deixa eu dar play por fora com conta Premium, e essa conta não aparece como Premium.";
      if (e.motivo === "NO_ACTIVE_DEVICE" || e.status === 404) return "André, não achei nenhum Spotify aberto. Abre o app no celular ou no computador e me pede de novo.";
      if (e.status === 403) return "André, o Spotify não deixou fazer isso agora (" + (e.motivo || "sem permissão") + "). Às vezes é anúncio ou aparelho que não aceita controle.";
      if (e.status === 429) return "André, o Spotify pediu um respiro. Tenta de novo em alguns segundos.";
      return "André, o Spotify não respondeu direito (" + (e.motivo || e.status || e.message) + "). Tenta de novo daqui a pouco.";
    }
  })();
}

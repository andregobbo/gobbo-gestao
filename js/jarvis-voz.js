// JARVIS · voz neural (ElevenLabs, pela função jarvis-voz do servidor). Se a voz neural não estiver ativa ou falhar,
// o JARVIS volta para a voz do aparelho (quem chama recebe aoFalhar com as frases que faltaram).
// iPhone: o Safari só toca áudio depois de um toque do André; no 1º toque tocamos um silêncio para liberar o player.
import * as db from "./db.js";
import { SUPABASE_URL, SUPABASE_KEY } from "./config.js";

// Identidade (pedido do André, 08/12): a voz do JARVIS é sempre a definida no servidor (Macerio). Liga por padrão
// em todo aparelho logado, antes mesmo da consulta ao servidor; só fica desligada se o servidor não tiver a voz.
let ativa = localStorage.getItem("jarvis_voz_servidor") !== "0";
let audio = null, desbloqueado = false, geracao = 0, atual = Promise.resolve(), tocando = false;
let soltar = null; // encerra a espera da frase que estava tocando quando a fala é interrompida
const memo = new Map();
const CACHE = "jarvis-voz-v2"; // v2 (08/12): nova pronúncia do nome; o áudio antigo é descartado

/** WAV de 0,1 s de silêncio (gerado aqui, sem arquivo). */
function silencio() {
  const n = 2205, b = new ArrayBuffer(44 + n * 2), v = new DataView(b);
  const s = (o, t) => [...t].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  s(0, "RIFF"); v.setUint32(4, 36 + n * 2, true); s(8, "WAVE"); s(12, "fmt "); v.setUint32(16, 16, true);
  v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, 22050, true); v.setUint32(28, 44100, true);
  v.setUint16(32, 2, true); v.setUint16(34, 16, true); s(36, "data"); v.setUint32(40, n * 2, true);
  return URL.createObjectURL(new Blob([b], { type: "audio/wav" }));
}
let urlSilencio = null;

/** Chamar dentro de um toque/clique do André. */
try { caches.delete("jarvis-voz-v1"); } catch { /* */ }
export function desbloquear() {
  if (desbloqueado) return;
  try {
    audio = audio || new Audio();
    audio.setAttribute("playsinline", ""); audio.preload = "auto";
    audio.src = urlSilencio = urlSilencio || silencio();
    const p = audio.play();
    if (p && p.then) p.then(() => { desbloqueado = true; }).catch(() => { /* tenta no próximo toque */ });
    else desbloqueado = true;
  } catch { /* */ }
}

export const ligada = () => ativa && db.getModo() !== "demo";
// o áudio guardado no aparelho é por voz: trocou a voz, não reaproveita o áudio da anterior
const idVoz = () => localStorage.getItem("jarvis_voz_id") || "";
export function marcarVoz(id) { if (id) localStorage.setItem("jarvis_voz_id", id); memo.clear(); }
export const falando = () => tocando;
export function definir(v) { ativa = !!v; localStorage.setItem("jarvis_voz_neural", ativa ? "1" : "0"); }

async function token() {
  const cli = await db.supabase();
  const { data } = await cli.auth.getSession();
  return data?.session?.access_token || "";
}
export async function chamar(corpo) {
  const r = await fetch(SUPABASE_URL + "/functions/v1/jarvis-voz", {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: SUPABASE_KEY, Authorization: "Bearer " + (await token()) },
    body: JSON.stringify(corpo),
  });
  return r;
}
/** Confere no servidor se há chave e voz escolhida. */
export async function verificar() {
  if (db.getModo() !== "supabase") { ativa = false; return { chave: false, voz: false }; }
  try {
    const r = await chamar({ acao: "status" });
    const d = await r.json();
    const tem = !!(d.chave && d.voz); definir(tem); localStorage.setItem("jarvis_voz_servidor", tem ? "1" : "0");
    if (d.azureVozId && d.azureVozId !== idVoz()) marcarVoz(d.azureVozId); // mesma voz no iPhone e no Mac
    return d;
  } catch { return { chave: false, voz: false }; }
}

/** Áudio de uma frase (memória → cache do aparelho → servidor). Frases repetidas não gastam de novo. */
async function gerar(texto, rapido) {
  const chave = idVoz() + "|" + (rapido ? "r|" : "q|") + texto;
  if (memo.has(chave)) return memo.get(chave);
  const pedido = (async () => {
    const url = "https://voz.jarvis.local/" + encodeURIComponent(chave);
    let cache = null;
    try { cache = await caches.open(CACHE); const c = await cache.match(url); if (c) return URL.createObjectURL(await c.blob()); } catch { /* */ }
    let r = await chamar({ acao: "falar", texto, rapido }).catch(() => null);
    for (let t = 1; t <= 2 && (!r || (!r.ok && r.status >= 500)); t++) { // instabilidade: tenta de novo antes de desistir
      await new Promise(ok => setTimeout(ok, 500 * t)); r = await chamar({ acao: "falar", texto, rapido }).catch(() => null); }
    if (!r) throw new Error("voz sem rede");
    if (!r.ok || !(r.headers.get("Content-Type") || "").includes("audio")) {
      const e = await r.text().catch(() => ""); throw new Error("voz " + r.status + " " + e.slice(0, 200));
    }
    const blob = await r.blob();
    if (cache && texto.length <= 160) try { await cache.put(url, new Response(blob, { headers: { "Content-Type": "audio/mpeg" } })); } catch { /* */ }
    return URL.createObjectURL(blob);
  })();
  memo.set(chave, pedido);
  pedido.catch(() => memo.delete(chave));
  return pedido;
}
/** Deixa frases fixas (avisos de espera) já prontas no aparelho. */
export function preparar(lista) { if (ativa) lista.forEach(t => gerar(t, true).catch(() => { /* */ })); }

function tocar(url) {
  return new Promise((ok, falha) => {
    audio = audio || new Audio();
    soltar = ok;
    audio.onended = () => ok(); audio.onerror = () => falha(new Error("áudio não tocou"));
    audio.src = url;
    const p = audio.play(); if (p && p.catch) p.catch(falha);
  });
}

/**
 * Fala as frases na voz neural.
 * op: { rapido, esperar (espera o que está tocando terminar, ex.: o aviso de espera), aoComecar(frase), aoTerminar(), aoFalhar(restantes, erro) }
 */
export function falar(partes, op = {}) {
  const g = ++geracao;
  const audios = partes.map((p, i) => gerar(p, op.rapido || i === 0 || p.length < 60)); // 1ª frase no modo rápido: começa a falar antes (09/12)
  audios.forEach(a => a.catch(() => { /* tratado abaixo */ }));
  const anterior = op.esperar ? atual : Promise.resolve();
  if (!op.esperar && audio) { try { audio.pause(); } catch { /* */ } if (soltar) soltar(); }
  atual = (async () => {
    await anterior.catch(() => { /* */ });
    for (let i = 0; i < partes.length; i++) {
      if (g !== geracao) return;
      try {
        const url = await audios[i];
        if (g !== geracao) return;
        tocando = true; op.aoComecar && op.aoComecar(partes[i]);
        await tocar(url);
      } catch (e) {
        tocando = false;
        if (g === geracao) op.aoFalhar && op.aoFalhar(partes.slice(i), e);
        return;
      }
    }
    tocando = false;
    if (g === geracao) op.aoTerminar && op.aoTerminar();
  })();
  return g;
}
/** Interrompe a fala neural. */
export function parar() {
  geracao++; tocando = false;
  if (audio) try { audio.pause(); } catch { /* */ }
  if (soltar) soltar();
}
/** Toca uma amostra (base64) — usada na escolha da voz. */
export function tocarAmostra(b64) {
  parar();
  return tocar("data:audio/mpeg;base64," + b64).catch(() => { /* */ });
}

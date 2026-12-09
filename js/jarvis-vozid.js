// J.A.R.V.I.S. · reconhecimento da voz do André e leitura da entonação (09/12/2026, pedido do André).
// - Impressão de voz: modelo aberto WeSpeaker ResNet34 (VoxCeleb, licença Apache-2.0), rodando DENTRO do aparelho
//   (onnxruntime-web). O áudio nunca sai do aparelho; a impressão de voz (256 números) fica só no localStorage dele.
// - Cadastro: 6 frases lidas pelo André. A cada conversa com certeza alta, a impressão se refina sozinha.
// - Entonação: altura da voz (f0) ao longo da fala, final subindo/descendo, ritmo e volume — vira uma descrição curta
//   que vai junto da pergunta para o Claude entender o tom, e ajuda a decidir quando ele terminou de falar.
const ORT_VER = "1.20.1";
const ORT_URL = `https://cdn.jsdelivr.net/npm/onnxruntime-web@${ORT_VER}/dist/ort.wasm.min.js`;
const MODELO = new URL("../modelos/voz/voxceleb_resnet34.onnx", import.meta.url).href;
const K_PERFIL = "jarvis_voz_perfil";
const K_CAPTURA = "jarvis_voz_captura"; // "ok" | "falhou": o iPhone deixou ouvir e captar ao mesmo tempo?
// Microfone com o tratamento de voz do aparelho: cancela eco (a voz do próprio JARVIS), suprime ruído e, onde o navegador
// oferece, isola a voz de quem está perto do microfone (voiceIsolation). O reconhecimento de fala do iPhone usa o mesmo
// processamento de voz do sistema (e o "Isolamento de Voz" da Central de Controle, quando ligado).
const AUDIO = { echoCancellation: true, noiseSuppression: true, autoGainControl: true, voiceIsolation: true, channelCount: 1 };
export const LIMIAR_ANDRE = 0.5, LIMIAR_OUTRO = 0.35, MIN_VOZ_S = 1.5;

// ---------------- perfil ----------------
export function perfil() { try { return JSON.parse(localStorage.getItem(K_PERFIL) || "null"); } catch { return null; } }
export const cadastrada = () => !!perfil()?.centro;
export function apagar() { localStorage.removeItem(K_PERFIL); }
function gravarPerfil(p) { localStorage.setItem(K_PERFIL, JSON.stringify(p)); }
const norm = v => { let s = 0; for (const x of v) s += x * x; s = Math.sqrt(s) || 1; return Array.from(v, x => x / s); };
const cos = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };

// ---------------- modelo (carrega na 1ª vez; fica no cache do aparelho) ----------------
let sessao = null, carregando = null;
function carregarScript(src) {
  return new Promise((ok, erro) => { if (window.ort) return ok(); const s = document.createElement("script"); s.src = src; s.onload = ok; s.onerror = () => erro(new Error("não carregou o motor de voz")); document.head.appendChild(s); });
}
export function preparar() {
  if (sessao) return Promise.resolve(sessao);
  return carregando ||= (async () => {
    await carregarScript(ORT_URL);
    ort.env.wasm.wasmPaths = `https://cdn.jsdelivr.net/npm/onnxruntime-web@${ORT_VER}/dist/`;
    ort.env.wasm.numThreads = 1;
    let buf;
    try {
      const c = await caches.open("jarvis-modelo-voz");
      let r = await c.match(MODELO);
      if (!r) { r = await fetch(MODELO); if (!r.ok) throw new Error("modelo " + r.status); await c.put(MODELO, r.clone()); }
      buf = await r.arrayBuffer();
    } catch { buf = await (await fetch(MODELO)).arrayBuffer(); }
    sessao = await ort.InferenceSession.create(buf, { executionProviders: ["wasm"] });
    return sessao;
  })().catch(e => { carregando = null; throw e; });
}

// ---------------- fbank igual ao Kaldi (o que o modelo espera) ----------------
const N = 400, PASSO = 160, NFFT = 512, NMEL = 80;
const JANELA = Float32Array.from({ length: N }, (_, i) => Math.pow(0.5 - 0.5 * Math.cos(2 * Math.PI * i / (N - 1)), 0.85));
const mel = f => 1127 * Math.log(1 + f / 700);
const BANCOS = (() => {
  const lo = mel(20), hi = mel(8000), d = (hi - lo) / (NMEL + 1), out = [];
  for (let b = 0; b < NMEL; b++) {
    const l = lo + b * d, c = l + d, r = c + d, pesos = [];
    for (let i = 0; i < NFFT / 2; i++) { const m = mel(i * 16000 / NFFT); if (m > l && m < r) pesos.push([i, m <= c ? (m - l) / (c - l) : (r - m) / (r - c)]); }
    out.push(pesos);
  }
  return out;
})();
function fft(re, im) { // radix-2 no lugar
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) { let bit = n >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit; if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; } }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = -2 * Math.PI / len, wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = i + k, b = a + len / 2, tr = re[b] * cr - im[b] * ci, ti = re[b] * ci + im[b] * cr;
        re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti;
        const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t;
      }
    }
  }
}
export function fbank(pcm) { // pcm: Float32 16 kHz em [-1, 1]
  const T = pcm.length < N ? 0 : 1 + Math.floor((pcm.length - N) / PASSO);
  const out = new Float32Array(T * NMEL), re = new Float64Array(NFFT), im = new Float64Array(NFFT), fr = new Float64Array(N);
  for (let t = 0; t < T; t++) {
    let media = 0;
    for (let i = 0; i < N; i++) { fr[i] = pcm[t * PASSO + i] * 32768; media += fr[i]; }
    media /= N; for (let i = 0; i < N; i++) fr[i] -= media;
    for (let i = N - 1; i > 0; i--) fr[i] -= 0.97 * fr[i - 1]; fr[0] -= 0.97 * fr[0];
    re.fill(0); im.fill(0);
    for (let i = 0; i < N; i++) re[i] = fr[i] * JANELA[i];
    fft(re, im);
    for (let b = 0; b < NMEL; b++) {
      let e = 0; for (const [i, w] of BANCOS[b]) e += w * (re[i] * re[i] + im[i] * im[i]);
      out[t * NMEL + b] = Math.log(Math.max(e, 1.1920929e-7));
    }
  }
  for (let b = 0; b < NMEL; b++) { let m = 0; for (let t = 0; t < T; t++) m += out[t * NMEL + b]; m /= T || 1; for (let t = 0; t < T; t++) out[t * NMEL + b] -= m; }
  return { dados: out, T };
}
export async function impressao(pcm16) {
  const s = await preparar(), { dados, T } = fbank(pcm16);
  if (T < 50) throw new Error("fala curta demais");
  const r = await s.run({ feats: new ort.Tensor("float32", dados, [1, T, NMEL]) });
  return norm(r.embs.data);
}

// ---------------- áudio: reamostrar e tirar silêncio ----------------
export async function para16k(pcm, sr) {
  if (sr === 16000) return pcm;
  const Off = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  const ctx = new Off(1, Math.ceil(pcm.length * 16000 / sr), 16000);
  const b = ctx.createBuffer(1, pcm.length, sr); b.getChannelData(0).set(pcm);
  const src = ctx.createBufferSource(); src.buffer = b; src.connect(ctx.destination); src.start();
  return (await ctx.startRendering()).getChannelData(0);
}
export function soVoz(pcm16) { // corta os trechos de silêncio (janelas de 30 ms abaixo de 12% da energia de pico)
  const J = 480, ens = [];
  for (let i = 0; i + J <= pcm16.length; i += J) { let s = 0; for (let k = 0; k < J; k++) s += pcm16[i + k] ** 2; ens.push(Math.sqrt(s / J)); }
  const pico = [...ens].sort((a, b) => b - a)[Math.floor(ens.length * 0.05)] || 0, lim = Math.max(pico * 0.12, 0.004);
  const partes = []; ens.forEach((e, k) => { if (e >= lim) partes.push(pcm16.subarray(k * J, k * J + J)); });
  const out = new Float32Array(partes.length * J); partes.forEach((p, k) => out.set(p, k * J));
  return out;
}

// ---------------- entonação ----------------
function f0Quadro(x, sr) { // autocorrelação normalizada, 70–400 Hz
  const min = Math.floor(sr / 400), max = Math.floor(sr / 70); let melhor = 0, lag = 0, e0 = 0;
  for (let i = 0; i < x.length; i++) e0 += x[i] * x[i];
  if (e0 < 1e-4) return 0;
  for (let l = min; l <= max && l < x.length / 2; l++) {
    let s = 0, e1 = 0; for (let i = 0; i + l < x.length; i++) { s += x[i] * x[i + l]; e1 += x[i + l] * x[i + l]; }
    const r = s / Math.sqrt(e0 * e1 + 1e-9); if (r > melhor) { melhor = r; lag = l; }
  }
  return melhor > 0.55 ? sr / lag : 0;
}
export function entonacao(pcm16, palavras = 0) {
  const J = 640, P = 320, q = []; // 40 ms a cada 20 ms
  for (let i = 0; i + J <= pcm16.length; i += P) {
    const x = pcm16.subarray(i, i + J); let e = 0; for (const v of x) e += v * v;
    q.push({ t: i / 16000, e: Math.sqrt(e / J), f: f0Quadro(x, 16000) });
  }
  const voz = q.filter(x => x.f > 0);
  if (voz.length < 10) return null;
  const st = f => 12 * Math.log2(f / 100), med = arr => { const s = [...arr].sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; };
  const f0 = med(voz.map(x => x.f)), fim = voz[voz.length - 1].t, ult = voz.filter(x => x.t >= fim - 0.6);
  let incl = 0; // semitons por segundo no fim da fala
  if (ult.length >= 5) { const mt = ult.reduce((s, x) => s + x.t, 0) / ult.length, mf = ult.reduce((s, x) => s + st(x.f), 0) / ult.length;
    let a = 0, b = 0; for (const x of ult) { a += (x.t - mt) * (st(x.f) - mf); b += (x.t - mt) ** 2; } incl = b ? a / b : 0; }
  const energia = voz.reduce((s, x) => s + x.e, 0) / voz.length, durVoz = voz.length * 0.02;
  const varSt = Math.sqrt(voz.reduce((s, x) => s + (st(x.f) - st(f0)) ** 2, 0) / voz.length);
  return { f0: Math.round(f0), final: incl > 4 ? "subindo" : incl < -4 ? "descendo" : "estável", inclinacao: +incl.toFixed(1),
    energia: +energia.toFixed(4), variacao: +varSt.toFixed(1), ritmo: palavras && durVoz ? +(palavras / durVoz).toFixed(1) : null, durVoz: +durVoz.toFixed(1) };
}
/** Descrição curta para o Claude, comparando com o jeito habitual do André (base do cadastro e das conversas). */
export function descreverTom(e) {
  if (!e) return "";
  const b = perfil()?.base || {}, partes = [];
  partes.push(e.final === "subindo" ? "final da frase subindo (tom de pergunta)" : e.final === "descendo" ? "final descendo (tom de conclusão)" : "final estável");
  if (b.f0) { const d = 12 * Math.log2(e.f0 / b.f0); if (d > 1.5) partes.push("voz mais aguda que o normal dele (animado ou tenso)"); else if (d < -1.5) partes.push("voz mais grave que o normal (cansado ou sério)"); }
  if (b.energia) { const r = e.energia / b.energia; if (r > 1.5) partes.push("falando mais alto/enfático"); else if (r < 0.6) partes.push("falando baixo"); }
  if (b.variacao) { if (e.variacao > b.variacao * 1.35) partes.push("bem expressivo"); else if (e.variacao < b.variacao * 0.65) partes.push("monótono, sem empolgação"); }
  if (e.ritmo) partes.push(e.ritmo > 3.3 ? "ritmo rápido" : e.ritmo < 1.8 ? "ritmo pausado" : "ritmo normal");
  return partes.join(", ");
}

// ---------------- captação durante a escuta ----------------
let cap = null; // { stream, ac, proc, pedacos, sr, vivo:[{f,e}] }
export const capturaPermitida = () => localStorage.getItem(K_CAPTURA) !== "falhou";
export function marcarCaptura(v) { localStorage.setItem(K_CAPTURA, v); }
export async function iniciarCaptura() {
  if (cap) { cap.pedacos = []; cap.tempos = []; cap.vivo = []; cap.gravando = true; clearTimeout(timerFecha); return true; } // reaproveita o microfone já aberto (sem novo pedido de permissão)
  if (!navigator.mediaDevices?.getUserMedia) return false;
  modoGravar();
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: AUDIO });
    const ac = new (window.AudioContext || window.webkitAudioContext)();
    const src = ac.createMediaStreamSource(stream), proc = ac.createScriptProcessor(4096, 1, 1);
    cap = { stream, ac, proc, pedacos: [], tempos: [], sr: ac.sampleRate, vivo: [], gravando: true };
    proc.onaudioprocess = ev => {
      if (!cap || !cap.gravando) return; // só grava enquanto o JARVIS escuta (nunca a própria voz dele)
      const d = ev.inputBuffer.getChannelData(0), c = new Float32Array(d); cap.pedacos.push(c); cap.tempos.push(performance.now());
      if (cap.pedacos.length * 4096 > cap.sr * 60) { cap.pedacos.shift(); cap.tempos.shift(); } // guarda no máximo 60 s
      const dec = Math.max(1, Math.round(cap.sr / 16000)), x = new Float32Array(Math.floor(c.length / dec)); // entonação ao vivo (para o fim de fala)
      for (let i = 0; i < x.length; i++) x[i] = c[i * dec];
      let e = 0; for (const v of x) e += v * v;
      cap.vivo.push({ f: f0Quadro(x.subarray(0, Math.min(x.length, 800)), cap.sr / dec), e: Math.sqrt(e / x.length) });
      if (cap.vivo.length > 40) cap.vivo.shift();
    };
    src.connect(proc); proc.connect(ac.destination);
    if (ac.state === "suspended") await ac.resume().catch(() => {});
    return true;
  } catch { cap = null; return false; }
}
export const capturando = () => !!cap?.gravando;
/** Pedaço do áudio entre dois instantes (performance.now, ms): para saber QUEM disse cada trecho reconhecido. */
export function trecho(desde, ate) {
  if (!cap) return null;
  const dur = 4096 / cap.sr * 1000, sel = [];
  cap.pedacos.forEach((p, i) => { const fim = cap.tempos[i]; if (fim >= desde && fim - dur <= ate + 150) sel.push(p); });
  if (!sel.length) return null;
  const pcm = new Float32Array(sel.reduce((s, p) => s + p.length, 0)); let o = 0; for (const p of sel) { pcm.set(p, o); o += p.length; }
  return { pcm, sr: cap.sr };
}
/** Quem disse este trecho? Mais tolerante que a fala inteira (trecho curto dá nota menor). */
export async function quemFalou(grav) {
  const pf = perfil(); if (!pf?.centro || !grav) return { quem: "incerto" };
  const p = await prepararFala(grav);
  if (p.mudo || p.durVoz < 0.8) return { quem: "incerto", motivo: "trecho curto" };
  const s = cos(await impressao(p.voz), pf.centro), lim = (pf.limiar || LIMIAR_ANDRE) - 0.08;
  return { quem: s >= lim ? "andre" : s < 0.25 ? "outro" : "incerto", score: +s.toFixed(3) };
}
/** Ao vivo: o fim do que ele falou está descendo (conclusão) ou subindo (pergunta)? */
export function finalAoVivo() {
  if (!cap) return "";
  const v = cap.vivo.filter(x => x.f > 0).slice(-8);
  if (v.length < 4) return "";
  const a = 12 * Math.log2(v.slice(0, 3).reduce((s, x) => s + x.f, 0) / 3), b = 12 * Math.log2(v.slice(-3).reduce((s, x) => s + x.f, 0) / 3);
  return b - a > 1.5 ? "subindo" : b - a < -1.5 ? "descendo" : "";
}
// Depois de cada fala o microfone fica aberto por até 90 s (a conversa contínua reabre a escuta sem novo pedido);
// sem uso, fecha sozinho. pararCaptura(true) fecha na hora.
let timerFecha = null;
export function fecharCaptura() { clearTimeout(timerFecha); if (!cap) return; const c = cap; cap = null; try { c.proc.disconnect(); c.stream.getTracks().forEach(t => t.stop()); c.ac.close(); } catch { /* */ } }
export function pararCaptura(fechar = false) {
  if (!cap) return null;
  const c = { pedacos: cap.pedacos, sr: cap.sr }; cap.pedacos = []; cap.tempos = []; cap.vivo = []; cap.gravando = false;
  clearTimeout(timerFecha); if (fechar) fecharCaptura(); else timerFecha = setTimeout(fecharCaptura, 90000);
  const tot = c.pedacos.reduce((s, p) => s + p.length, 0), pcm = new Float32Array(tot); let o = 0;
  for (const p of c.pedacos) { pcm.set(p, o); o += p.length; }
  return { pcm, sr: c.sr };
}

// ---------------- análise de uma fala ----------------
/** 1ª etapa (rápida): áudio limpo + entonação. { voz, entonacao, tom, mudo, durVoz } */
export async function prepararFala(gravacao, palavras = 0) {
  if (!gravacao?.pcm?.length) return { mudo: true, durVoz: 0, tom: "" };
  const p16 = await para16k(gravacao.pcm, gravacao.sr), voz = soVoz(p16), ent = entonacao(voz, palavras);
  let pico = 0; for (let i = 0; i < gravacao.pcm.length; i += 7) pico = Math.max(pico, Math.abs(gravacao.pcm[i]));
  return { voz, entonacao: ent, tom: descreverTom(ent), mudo: pico < 0.003, durVoz: voz.length / 16000 };
}
/** 2ª etapa: quem está falando. { quem: "andre"|"outro"|"incerto"|"sem_cadastro", score } */
export async function verificar(prep) {
  const pf = perfil();
  if (!pf?.centro) return { quem: "sem_cadastro" };
  if (!prep || prep.mudo) return { quem: "incerto", motivo: "sem áudio" };
  if (prep.durVoz < MIN_VOZ_S) return { quem: "incerto", motivo: "fala curta" };
  const e = await impressao(prep.voz), score = cos(e, pf.centro), limA = pf.limiar || LIMIAR_ANDRE;
  const quem = score >= limA ? "andre" : score < LIMIAR_OUTRO ? "outro" : "incerto";
  if (quem === "andre" && score >= limA + 0.1) aprender(e, prep.entonacao); // certeza alta: refina a impressão e a base de entonação
  return { quem, score: +score.toFixed(3) };
}
export async function analisar(gravacao, palavras = 0) { const p = await prepararFala(gravacao, palavras); return { ...(await verificar(p)), tom: p.tom, entonacao: p.entonacao }; }
function aprender(e, ent) {
  const p = perfil(); if (!p) return;
  const n = Math.min(p.n || 6, 40);
  p.centro = norm(p.centro.map((x, i) => x * n + e[i])); p.n = n + 1;
  if (ent) { const b = p.base ||= {}, k = 0.05; for (const c of ["f0", "energia", "variacao"]) if (ent[c]) b[c] = b[c] ? b[c] * (1 - k) + ent[c] * k : ent[c]; }
  gravarPerfil(p);
}

// ---------------- cadastro (6 frases) ----------------
export const FRASES_CADASTRO = [
  "Jarvis, bom dia! Como está a previsão do tempo para hoje em Americana?",
  "Me passa as contas que vencem essa semana e o que está atrasado.",
  "Hoje o dia foi corrido, mas no final deu tudo certo com os fretes.",
  "Quanto a Gobbo Logística faturou no mês passado?",
  "Liga pra Gabriela e avisa que eu chego mais tarde hoje.",
  "Valeu, Jarvis, ótima resposta. Pode encerrar a conversa.",
];
/** Abre o microfone uma vez para o cadastro inteiro (o iPhone recusa aberturas seguidas). Tenta de novo se estiver ocupado. */
// No iPhone, com o áudio em modo "playback" (o JARVIS falando), abrir o microfone dá InvalidStateError: troca antes.
function modoGravar() { try { if (navigator.audioSession) navigator.audioSession.type = "play-and-record"; } catch { /* */ } }
export async function abrirMicrofone() {
  fecharCaptura(); modoGravar();
  for (let t = 0; ; t++) {
    try { return await navigator.mediaDevices.getUserMedia({ audio: AUDIO }); }
    catch (e) {
      if (t === 0 && e?.name === "OverconstrainedError") { try { return await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }); } catch { /* */ } }
      if (t >= 2 || e?.name === "NotAllowedError") throw e;
      modoGravar();
      await new Promise(r => setTimeout(r, 700));
    }
  }
}
/** Grava uma frase por toque (ms de duração). Devolve { pcm, sr }. stream: o microfone já aberto (abrirMicrofone). */
export async function gravarFrase(ms = 5500, aoNivel, streamAberto = null, acAberto = null) {
  const stream = streamAberto || await abrirMicrofone();
  const ac = acAberto || new (window.AudioContext || window.webkitAudioContext)();
  const src = ac.createMediaStreamSource(stream), proc = ac.createScriptProcessor(4096, 1, 1), ped = [];
  // grava até ele terminar a frase: começa a contar quando ouve voz e para depois de 1,3 s de silêncio (máx. 12 s)
  let falou = 0, quieto = 0, fim; const pronto = new Promise(r => { fim = r; });
  const t0 = Date.now(), lim = Math.max(ms, 12000);
  proc.onaudioprocess = ev => {
    const d = new Float32Array(ev.inputBuffer.getChannelData(0)); ped.push(d);
    let s = 0; for (const v of d) s += v * v; const n = Math.min(1, Math.sqrt(s / d.length) * 6); aoNivel?.(n);
    const agora = Date.now();
    if (n > 0.12) { falou = falou || agora; quieto = 0; } else if (falou && !quieto) quieto = agora;
    if ((falou && quieto && agora - quieto > 1300 && agora - falou > 1500) || agora - t0 > lim || (!falou && agora - t0 > 8000)) fim();
  };
  src.connect(proc); proc.connect(ac.destination);
  if (ac.state === "suspended") await ac.resume().catch(() => {});
  await pronto;
  proc.disconnect(); src.disconnect(); const sr = ac.sampleRate;
  if (!streamAberto) stream.getTracks().forEach(t => t.stop());
  if (!acAberto) ac.close();
  const pcm = new Float32Array(ped.reduce((s, p) => s + p.length, 0)); let o = 0; for (const p of ped) { pcm.set(p, o); o += p.length; }
  return { pcm, sr };
}
/** Monta o perfil a partir das gravações do cadastro. Devolve { ok, motivo, intra }. */
export async function cadastrar(gravacoes) {
  const embs = [], ents = [];
  for (const g of gravacoes) {
    const voz = soVoz(await para16k(g.pcm, g.sr));
    if (voz.length / 16000 < 1.2) continue;
    embs.push(await impressao(voz)); const en = entonacao(voz); if (en) ents.push(en);
  }
  if (embs.length < 4) return { ok: false, motivo: "não ouvi o suficiente (" + embs.length + " frases válidas)" };
  const soma = embs[0].map((_, i) => embs.reduce((s, e) => s + e[i], 0)), centro = norm(soma);
  const intra = embs.map((e, k) => cos(e, norm(soma.map((x, i) => x - e[i])))); // cada frase × a média das outras
  const min = Math.min(...intra);
  if (min < 0.45) return { ok: false, motivo: "as gravações não ficaram parecidas entre si (barulho ou outra pessoa falando?)", intra };
  const med = c => { const v = ents.map(x => x[c]).filter(Boolean).sort((a, b) => a - b); return v[Math.floor(v.length / 2)]; };
  gravarPerfil({ centro, n: embs.length, limiar: Math.max(0.42, Math.min(LIMIAR_ANDRE, min - 0.15)), base: { f0: med("f0"), energia: med("energia"), variacao: med("variacao") },
    em: new Date().toLocaleDateString("sv-SE"), modelo: "wespeaker-resnet34" });
  return { ok: true, intra: intra.map(x => +x.toFixed(2)) };
}

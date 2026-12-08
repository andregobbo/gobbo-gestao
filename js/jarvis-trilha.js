// JARVIS · trilha RESERVA do bom dia (quando o Spotify não pode tocar o AC/DC): rock pesado ORIGINAL gerado no próprio
// aparelho (Web Audio) — guitarra distorcida em power chords, baixo, bumbo, caixa e prato, no clima de abertura de filme
// de herói (não copia nenhuma música). Começa com um "sobe som", fica por baixo da fala e some no fim.
// iPhone: o áudio só é liberado depois de um toque do André (desbloquear() no 1º toque).
let ctx = null, master = null, nos = [], timer = null, tocando = false;
export const ligada = () => localStorage.getItem("jarvis_trilha") !== "0";
export function definir(v) { localStorage.setItem("jarvis_trilha", v ? "1" : "0"); if (!v) parar(); }

export function desbloquear() {
  try {
    ctx = ctx || new (window.AudioContext || window.webkitAudioContext)();
    if (ctx.state === "suspended") ctx.resume();
  } catch { /* sem Web Audio */ }
}

const BPM = 100, PASSO = 60 / BPM / 4; // semicolcheias
// riff original em mi (2 compassos de 16 passos): [passo, nota-raiz em Hz, duração em passos]; resto = abafado na tônica
const MI = 82.41, RE = 73.42, LA = 110, SOL = 98, FA_S = 92.5;
const RIFF = [
  [0, MI, 3], [3, MI, 1], [4, SOL, 2], [6, LA, 2], [8, MI, 2], [10, RE, 2], [12, LA, 4],
  [16, MI, 3], [19, MI, 1], [20, SOL, 2], [22, LA, 2], [24, FA_S, 2], [26, SOL, 2], [28, LA, 2], [30, RE, 2],
];
let curva = null;
function distorcao() {
  if (curva) return curva;
  const n = 2048; curva = new Float32Array(n);
  for (let i = 0; i < n; i++) { const x = i * 2 / n - 1; curva[i] = Math.tanh(x * 9) * 0.9; }
  return curva;
}
// guitarra: raiz + quinta + oitava em serra, passando por distorção e um "gabinete" (passa-baixa)
function guitarra(t, raiz, dur, g, abafada) {
  const ws = ctx.createWaveShaper(); ws.curve = distorcao(); ws.oversample = "2x";
  const cab = ctx.createBiquadFilter(); cab.type = "lowpass"; cab.frequency.value = abafada ? 1300 : 3600;
  const v = ctx.createGain(); const vol = abafada ? 0.16 : 0.24;
  v.gain.setValueAtTime(0, t); v.gain.linearRampToValueAtTime(vol, t + 0.006);
  v.gain.setValueAtTime(vol, t + Math.max(0.02, dur - 0.05)); v.gain.exponentialRampToValueAtTime(0.001, t + dur + (abafada ? 0.02 : 0.12));
  const pre = ctx.createGain(); pre.gain.value = 0.5;
  [1, 1.4983, 2].forEach((m, k) => { const o = ctx.createOscillator(); o.type = "sawtooth"; o.frequency.value = raiz * 2 * m; o.detune.value = k === 1 ? 6 : -4;
    o.connect(pre); o.start(t); o.stop(t + dur + 0.2); });
  pre.connect(ws); ws.connect(cab); cab.connect(v); v.connect(g);
}
function caixa(t, g) {
  const s = ctx.createBufferSource(); s.buffer = bufRuido;
  const f = ctx.createBiquadFilter(); f.type = "bandpass"; f.frequency.value = 1900; f.Q.value = 0.7;
  const v = ctx.createGain(); v.gain.setValueAtTime(0.55, t); v.gain.exponentialRampToValueAtTime(0.001, t + 0.2);
  s.connect(f); f.connect(v); v.connect(g); s.start(t); s.stop(t + 0.22);
  const o = ctx.createOscillator(), vo = ctx.createGain(); o.frequency.setValueAtTime(220, t); o.frequency.exponentialRampToValueAtTime(140, t + 0.08);
  vo.gain.setValueAtTime(0.3, t); vo.gain.exponentialRampToValueAtTime(0.001, t + 0.1); o.connect(vo); vo.connect(g); o.start(t); o.stop(t + 0.12);
}
function prato(t, g) {
  const s = ctx.createBufferSource(); s.buffer = bufRuido; s.loop = true;
  const f = ctx.createBiquadFilter(); f.type = "highpass"; f.frequency.value = 5000;
  const v = ctx.createGain(); v.gain.setValueAtTime(0.3, t); v.gain.exponentialRampToValueAtTime(0.001, t + 1.6);
  s.connect(f); f.connect(v); v.connect(g); s.start(t); s.stop(t + 1.7);
}

function ruido() {
  const b = ctx.createBuffer(1, ctx.sampleRate * 0.2, ctx.sampleRate), d = b.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return b;
}
let bufRuido = null;

function bumbo(t, g) {
  const o = ctx.createOscillator(), v = ctx.createGain();
  o.frequency.setValueAtTime(140, t); o.frequency.exponentialRampToValueAtTime(42, t + 0.12);
  v.gain.setValueAtTime(0.9, t); v.gain.exponentialRampToValueAtTime(0.001, t + 0.28);
  o.connect(v); v.connect(g); o.start(t); o.stop(t + 0.3);
}
function chimbal(t, g, forte) {
  const s = ctx.createBufferSource(); s.buffer = bufRuido;
  const f = ctx.createBiquadFilter(); f.type = "highpass"; f.frequency.value = 7000;
  const v = ctx.createGain(); v.gain.setValueAtTime(forte ? 0.22 : 0.12, t); v.gain.exponentialRampToValueAtTime(0.001, t + (forte ? 0.09 : 0.04));
  s.connect(f); f.connect(v); v.connect(g); s.start(t); s.stop(t + 0.1);
}
function palma(t, g) {
  const s = ctx.createBufferSource(); s.buffer = bufRuido;
  const f = ctx.createBiquadFilter(); f.type = "bandpass"; f.frequency.value = 1500; f.Q.value = 0.8;
  const v = ctx.createGain(); v.gain.setValueAtTime(0.35, t); v.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
  s.connect(f); f.connect(v); v.connect(g); s.start(t); s.stop(t + 0.2);
}
function nota(t, freq, dur, g, tipo, vol, corte) {
  const o = ctx.createOscillator(), v = ctx.createGain();
  o.type = tipo; o.frequency.value = freq;
  let saida = o;
  if (corte) { const f = ctx.createBiquadFilter(); f.type = "lowpass"; f.frequency.value = corte; o.connect(f); saida = f; }
  v.gain.setValueAtTime(0, t); v.gain.linearRampToValueAtTime(vol, t + 0.012); v.gain.exponentialRampToValueAtTime(0.001, t + dur);
  saida.connect(v); v.connect(g); o.start(t); o.stop(t + dur + 0.02);
}

// 08/12: o André não quer a trilha gerada no aparelho ("música de videogame"): a única música de fundo é o Back in Black no Spotify.
const TRILHA_DESATIVADA = true;
export function iniciar(volume = 0.16) {
  if (TRILHA_DESATIVADA || !ctx || tocando || !ligada()) return;
  try {
    if (ctx.state === "suspended") ctx.resume();
    tocando = true;
    bufRuido = bufRuido || ruido();
    const t0 = ctx.currentTime + 0.05;
    master = ctx.createGain(); master.gain.setValueAtTime(0, t0);
    master.gain.linearRampToValueAtTime(volume * 1.6, t0 + 1.2);   // abertura mais alta ("sobe som")
    master.gain.linearRampToValueAtTime(volume, t0 + 4);            // e desce para ficar por baixo da voz
    master.connect(ctx.destination);
    // agendador: programa os próximos passos um pouco à frente (batida firme mesmo com o app ocupado)
    let passo = 0, prox = t0 + 0.1;
    timer = setInterval(() => {
      if (!tocando) return;
      while (prox < ctx.currentTime + 0.25) {
        const p32 = passo % 32, p = passo % 16, entrou = passo >= 32; // 2 compassos só de guitarra, depois a banda entra
        const n = RIFF.find(x => x[0] === p32);
        if (n) guitarra(prox, n[1], PASSO * n[2], master, false);
        else if (!RIFF.some(x => p32 > x[0] && p32 < x[0] + x[2]) && p % 2 === 0) guitarra(prox, MI, PASSO * 0.9, master, true);
        if (entrou) {
          if (passo % 64 === 32) prato(prox, master);
          if (p === 0 || p === 6 || p === 8 || p === 10) bumbo(prox, master);
          if (p === 4 || p === 12) caixa(prox, master);
          if (p % 2 === 0) chimbal(prox, master, p % 4 === 2);
          const raiz = (RIFF.filter(x => x[0] <= p32).pop() || [0, MI])[1];
          if (p % 2 === 0) nota(prox, raiz, PASSO * 1.8, master, "sawtooth", 0.2, 300);
        }
        prox += PASSO; passo++;
      }
    }, 60);
  } catch { tocando = false; }
}

export function parar(fade = 1.6) {
  if (!tocando || !ctx) return;
  tocando = false; clearInterval(timer);
  const m = master, ns = nos; nos = []; master = null;
  try {
    const t = ctx.currentTime;
    m.gain.cancelScheduledValues(t); m.gain.setValueAtTime(m.gain.value, t); m.gain.linearRampToValueAtTime(0, t + fade);
  } catch { /* */ }
  setTimeout(() => { ns.forEach(n => { try { n.stop(); } catch { /* */ } }); try { m.disconnect(); } catch { /* */ } }, fade * 1000 + 400);
}

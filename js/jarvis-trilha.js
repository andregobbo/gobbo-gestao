// JARVIS · trilha de fundo do BOM DIA (só na primeira conversa do dia / briefing): música ORIGINAL gerada no próprio
// aparelho (Web Audio), animada, no clima de abertura de apresentação tecnológica — batida eletrônica, baixo pulsante,
// acordes e arpejo brilhante. Começa com um "sobe som", fica por baixo da fala e some no fim.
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

const BPM = 112, PASSO = 60 / BPM / 4; // semicolcheias
// progressão (lá menor → fá → dó → sol), um compasso cada
const ACORDES = [[220, 261.63, 329.63], [174.61, 220, 261.63], [261.63, 329.63, 392], [196, 246.94, 293.66]];
const BAIXO = [55, 43.65, 65.41, 49];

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

export function iniciar(volume = 0.16) {
  if (!ctx || tocando || !ligada()) return;
  try {
    if (ctx.state === "suspended") ctx.resume();
    tocando = true;
    bufRuido = bufRuido || ruido();
    const t0 = ctx.currentTime + 0.05;
    master = ctx.createGain(); master.gain.setValueAtTime(0, t0);
    master.gain.linearRampToValueAtTime(volume * 1.6, t0 + 1.2);   // abertura mais alta ("sobe som")
    master.gain.linearRampToValueAtTime(volume, t0 + 4);            // e desce para ficar por baixo da voz
    master.connect(ctx.destination);
    // varredura de abertura
    const sw = ctx.createOscillator(), swg = ctx.createGain(), swf = ctx.createBiquadFilter();
    sw.type = "sawtooth"; sw.frequency.value = 110; swf.type = "lowpass";
    swf.frequency.setValueAtTime(200, t0); swf.frequency.exponentialRampToValueAtTime(6000, t0 + 1.6);
    swg.gain.setValueAtTime(0.18, t0); swg.gain.exponentialRampToValueAtTime(0.001, t0 + 1.9);
    sw.connect(swf); swf.connect(swg); swg.connect(master); sw.start(t0); sw.stop(t0 + 2); nos.push(sw);
    // agendador: programa os próximos passos um pouco à frente (batida firme mesmo com o app ocupado)
    let passo = 0, prox = t0 + 0.4;
    const ARPEJO = [0, 1, 2, 1, 2, 0, 1, 2];
    timer = setInterval(() => {
      if (!tocando) return;
      while (prox < ctx.currentTime + 0.25) {
        const p = passo % 16, comp = Math.floor(passo / 16) % 4, ac = ACORDES[comp];
        if (p % 4 === 0) bumbo(prox, master);
        if (p === 4 || p === 12) palma(prox, master);
        if (p % 2 === 0) chimbal(prox, master, p % 4 === 2);
        if (p % 2 === 0) nota(prox, BAIXO[comp] * (p % 8 === 6 ? 2 : 1), PASSO * 1.8, master, "sawtooth", 0.22, 380);
        if (p === 0) ac.forEach(f => nota(prox, f, PASSO * 15, master, "triangle", 0.07, 2200));
        nota(prox, ac[ARPEJO[p % 8]] * 2, PASSO * 1.5, master, "square", p % 4 === 0 ? 0.05 : 0.03, 3200);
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

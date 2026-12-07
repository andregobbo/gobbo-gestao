// JARVIS · trilha de fundo do bom dia: música ORIGINAL gerada no próprio aparelho (Web Audio), no clima de HUD
// tecnológico — base grave suave + pulsos eletrônicos. Toca baixinho por trás da fala e some no fim.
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

export function iniciar(volume = 0.07) {
  if (!ctx || tocando || !ligada()) return;
  try {
    if (ctx.state === "suspended") ctx.resume();
    tocando = true;
    const t0 = ctx.currentTime;
    master = ctx.createGain(); master.gain.setValueAtTime(0, t0); master.gain.linearRampToValueAtTime(volume, t0 + 2.5);
    master.connect(ctx.destination);
    // base: acorde aberto (lá menor com nona) passando por um filtro que "respira"
    const filtro = ctx.createBiquadFilter(); filtro.type = "lowpass"; filtro.frequency.value = 850; filtro.Q.value = 0.8; filtro.connect(master);
    const lfo = ctx.createOscillator(); lfo.frequency.value = 0.07;
    const lfoG = ctx.createGain(); lfoG.gain.value = 380; lfo.connect(lfoG); lfoG.connect(filtro.frequency); lfo.start(); nos.push(lfo);
    [55, 110, 164.81, 246.94, 329.63].forEach((f, i) => {
      const o = ctx.createOscillator(); o.type = i % 2 ? "triangle" : "sawtooth"; o.frequency.value = f; o.detune.value = (i - 2) * 5;
      const g = ctx.createGain(); g.gain.value = i === 0 ? 0.25 : 0.12 / i + 0.03;
      o.connect(g); g.connect(filtro); o.start(); nos.push(o);
    });
    // pulsos: arpejo leve, como o "processando" de um HUD
    const notas = [440, 523.25, 659.25, 987.77, 659.25, 523.25, 440, 392];
    let k = 0;
    timer = setInterval(() => {
      if (!tocando) return;
      const t = ctx.currentTime, o = ctx.createOscillator(), g = ctx.createGain();
      o.type = "sine"; o.frequency.value = notas[k++ % notas.length];
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(k % 4 === 1 ? 0.16 : 0.09, t + 0.015); g.gain.exponentialRampToValueAtTime(0.0008, t + 0.45);
      o.connect(g); g.connect(master); o.start(t); o.stop(t + 0.5);
    }, 260);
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
  setTimeout(() => { ns.forEach(n => { try { n.stop(); } catch { /* */ } }); try { m.disconnect(); } catch { /* */ } }, fade * 1000 + 200);
}

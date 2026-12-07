// Planeta do JARVIS: globo de partículas com constelações (agentes) em órbita.
// Canvas 2D puro (leve no iPhone). Estados: pronto (azul), ouvindo, pensando, falando (mostarda).

const CORES = {
  pronto: [0, 229, 255],
  ouvindo: [150, 245, 255],
  pensando: [90, 150, 255],
  falando: [232, 178, 20],
};
const STATUS = { ok: "#2ee6a6", atencao: "#ffc24b", alto: "#ff5468" };
const lerp = (a, b, t) => a + (b - a) * t;
const rgba = (c, a) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;

// rotação 3D: em torno de Y (giro) e depois X (inclinação)
function rot(p, ay, ax) {
  const cy = Math.cos(ay), sy = Math.sin(ay), cx = Math.cos(ax), sx = Math.sin(ax);
  const x = p[0] * cy + p[2] * sy, z0 = -p[0] * sy + p[2] * cy;
  const y = p[1] * cx - z0 * sx, z = p[1] * sx + z0 * cx;
  return [x, y, z];
}

export function criarPlaneta(canvas) {
  const ctx = canvas.getContext("2d");
  const movel = matchMedia("(max-width: 980px)").matches;
  const N = movel ? 650 : 1100;
  let W = 0, H = 0, R = 0, dpr = 1;

  // superfície: esfera de Fibonacci (pontos bem distribuídos)
  const pts = [];
  const ouro = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < N; i++) {
    const y = 1 - (i / (N - 1)) * 2, r = Math.sqrt(1 - y * y), th = ouro * i;
    pts.push({ p: [Math.cos(th) * r, y, Math.sin(th) * r], lat: Math.asin(y), lon: th % (Math.PI * 2),
      ini: [(Math.random() - .5) * 8, (Math.random() - .5) * 8, (Math.random() - .5) * 8] }); // posição da partida
  }
  // anéis orbitais
  const aneis = [{ r: 1.32, inc: .42, n: 140, v: .25 }, { r: 1.48, inc: -.3, n: 90, v: -.15 }];
  // estrelas de fundo
  const fundo = Array.from({ length: movel ? 90 : 160 }, () => ({ x: Math.random(), y: Math.random(), s: Math.random() * 1.2 + .2, f: Math.random() * 6 }));

  // constelações = agentes
  let consts = [];
  function montarConstelacoes(agentes) {
    const antigas = Object.fromEntries(consts.map(c => [c.id, c]));
    consts = agentes.map((a, i) => {
      if (antigas[a.id]) return Object.assign(antigas[a.id], { nome: a.nome, nivel: a.nivel });
      const seed = i * 97 + 13; let s = seed;
      const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
      const n = 4 + Math.floor(rnd() * 4);
      const estrelas = Array.from({ length: n }, () => [(rnd() - .5) * .42, (rnd() - .5) * .32, (rnd() - .5) * .2]);
      const ligas = estrelas.slice(1).map((_, k) => [k, k + 1]);
      if (n > 4) ligas.push([0, Math.floor(n / 2) + 1 < n ? Math.floor(n / 2) + 1 : n - 1]);
      return { id: a.id, nome: a.nome, nivel: a.nivel, estrelas, ligas,
        raio: 1.75 + rnd() * .45, fase: (i / agentes.length) * Math.PI * 2, inc: (rnd() - .5) * .9,
        // no celular (tela estreita) ficam em faixas acima e abaixo do planeta
        alt: movel ? (i % 2 ? 1 : -1) * (1.3 + (i % 4 > 1 ? .3 : 0)) : (rnd() - .5) * .55,
        vel: .035 + rnd() * .03, brilho: rnd() * 6, tela: null };
    });
  }

  let estado = "pronto", cor = [...CORES.pronto], amp = 0, alvoAmp = 0, nivelMic = 0, t0 = performance.now(), boot = 0;
  let giro = 0, giroVel = .12;

  function medir() {
    const r = canvas.getBoundingClientRect();
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = r.width; H = r.height;
    canvas.width = W * dpr; canvas.height = H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    R = Math.min(W * (movel ? .27 : .24), H * (movel ? .23 : .31));
  }
  new ResizeObserver(medir).observe(canvas);
  medir();

  function proj(v, sx = 1) { // perspectiva leve; sx achata a órbita na horizontal quando a tela é estreita
    const f = 3.2 / (3.2 - v[2] * .35);
    return [W / 2 + v[0] * R * f * sx, H / 2 + v[1] * R * f, f];
  }

  function quadro(agora) {
    const t = (agora - t0) / 1000;
    boot = Math.min(1, boot + .012);
    const eb = 1 - Math.pow(1 - boot, 3);
    // cor e energia vão suavemente para o estado atual
    const alvo = CORES[estado] || CORES.pronto;
    for (let k = 0; k < 3; k++) cor[k] = lerp(cor[k], alvo[k], .06);
    if (estado === "falando") alvoAmp = Math.max(alvoAmp * .93, .35 + .25 * Math.sin(t * 9) * Math.sin(t * 3.7));
    else if (estado === "ouvindo") alvoAmp = Math.max(alvoAmp * .9, .15 + nivelMic * 1.4);
    else if (estado === "pensando") alvoAmp = .25;
    else alvoAmp *= .92;
    amp = lerp(amp, alvoAmp, .18);
    giroVel = lerp(giroVel, estado === "pensando" ? .9 : estado === "falando" ? .3 : .12, .04);
    giro += giroVel / 60;
    const inc = -.38;

    ctx.clearRect(0, 0, W, H);
    // estrelas de fundo
    fundo.forEach(e => {
      ctx.fillStyle = `rgba(190,230,255,${.15 + .35 * (.5 + .5 * Math.sin(t * .8 + e.f))})`;
      ctx.fillRect(e.x * W, e.y * H, e.s, e.s);
    });
    // brilho atmosférico
    const g = ctx.createRadialGradient(W / 2, H / 2, R * .2, W / 2, H / 2, R * (1.9 + amp * .5));
    g.addColorStop(0, rgba(cor, .22 + amp * .25)); g.addColorStop(.45, rgba(cor, .07 + amp * .08)); g.addColorStop(1, rgba(cor, 0));
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);

    // constelações: calcula posição; as de trás são desenhadas antes do planeta
    const sx = Math.min(1, (W / 2 - 120) / (2.35 * R)); // cabe com o nome do agente
    const cs = consts.map(c => {
      const a = c.fase + t * c.vel;
      const centro = [Math.cos(a) * c.raio, c.alt + Math.sin(a * 1.3) * .08, Math.sin(a) * c.raio];
      const inclinado = rot(centro, 0, c.inc * .4 + inc * .5);
      const estrelas = c.estrelas.map(e => proj(rot([centro[0] + e[0], centro[1] + e[1], centro[2] + e[2]], 0, c.inc * .4 + inc * .5), sx));
      return { c, z: inclinado[2], estrelas };
    });
    const desenharConst = (o, frente) => {
      const al = (frente ? .95 : .22) * eb;
      ctx.strokeStyle = rgba(cor, .35 * al); ctx.lineWidth = 1;
      ctx.beginPath();
      o.c.ligas.forEach(([i, j]) => { ctx.moveTo(o.estrelas[i][0], o.estrelas[i][1]); ctx.lineTo(o.estrelas[j][0], o.estrelas[j][1]); });
      ctx.stroke();
      o.estrelas.forEach((s, k) => {
        const tw = .6 + .4 * Math.sin(t * 2 + o.c.brilho + k);
        ctx.fillStyle = rgba([255, 255, 255], al * tw);
        ctx.beginPath(); ctx.arc(s[0], s[1], (k === 0 ? 2.2 : 1.4) * s[2], 0, 7); ctx.fill();
      });
      // rótulo do agente
      const [x, y] = o.estrelas[0];
      ctx.font = `600 ${movel ? 9 : 10}px ui-monospace, Menlo, monospace`;
      ctx.fillStyle = STATUS[o.c.nivel] || "#6f93a8";
      ctx.globalAlpha = al; ctx.beginPath(); ctx.arc(x + 7, y - 9, 3, 0, 7); ctx.fill();
      ctx.fillStyle = rgba([207, 239, 255], 1); ctx.fillText(o.c.nome.toUpperCase(), x + 13, y - 6);
      ctx.globalAlpha = 1;
      o.c.tela = { x, y, w: ctx.measureText(o.c.nome).width + 24, frente };
    };
    cs.filter(o => o.z < 0).forEach(o => desenharConst(o, false));

    // anéis (metade de trás)
    const anel = (a, lado) => {
      for (let i = 0; i < a.n; i++) {
        const th = (i / a.n) * Math.PI * 2 + t * a.v;
        const v = rot(rot([Math.cos(th) * a.r, 0, Math.sin(th) * a.r], 0, a.inc), giro * .2, inc);
        if ((v[2] >= 0) !== lado) continue;
        const [x, y, f] = proj(v);
        ctx.fillStyle = rgba(cor, (lado ? .55 : .2) * eb * (i % 3 ? 1 : .4));
        ctx.fillRect(x, y, 1.3 * f, 1.3 * f);
      }
    };
    aneis.forEach(a => anel(a, false));

    // planeta
    const onda = amp * .11;
    for (const q of pts) {
      let d = 1 + onda * Math.sin(q.lat * 6 + t * 7) * Math.cos(q.lon * 3 - t * 4) + amp * .04;
      const base = [q.p[0] * d, q.p[1] * d, q.p[2] * d];
      const p = eb < 1 ? [lerp(q.ini[0], base[0], eb), lerp(q.ini[1], base[1], eb), lerp(q.ini[2], base[2], eb)] : base;
      const v = rot(p, giro, inc);
      const [x, y, f] = proj(v);
      const luz = Math.max(0, Math.min(1, .5 + .5 * v[2])); // frente mais clara
      if (v[2] < -.15 && eb === 1) { ctx.fillStyle = rgba(cor, .1); ctx.fillRect(x, y, 1, 1); continue; }
      ctx.fillStyle = rgba(cor, (.25 + .75 * luz) * eb);
      const s = Math.max(.3, (.55 + luz * .75) * f);
      ctx.beginPath(); ctx.arc(x, y, s, 0, 6.3); ctx.fill();
    }
    // contorno da atmosfera
    ctx.strokeStyle = rgba(cor, .25 + amp * .4); ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.arc(W / 2, H / 2, R * (1.04 + amp * .06), 0, 7); ctx.stroke();

    aneis.forEach(a => anel(a, true));
    // órbitas de cometa (linha fina + ponto brilhante viajando)
    [[1.62, .95, .5, .9], [1.9, -.55, -.32, 1.7]].forEach(([r, incl, vel, fase]) => {
      ctx.strokeStyle = rgba(cor, .28 * eb); ctx.lineWidth = 1; ctx.beginPath();
      for (let i = 0; i <= 90; i++) {
        const th = (i / 90) * Math.PI * 2;
        const [x, y] = proj(rot(rot([Math.cos(th) * r, 0, Math.sin(th) * r], 0, incl), .4, inc));
        i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
      }
      ctx.stroke();
      const th = t * vel + fase;
      const [x, y, f] = proj(rot(rot([Math.cos(th) * r, 0, Math.sin(th) * r], 0, incl), .4, inc));
      const gc = ctx.createRadialGradient(x, y, 0, x, y, 9 * f);
      gc.addColorStop(0, rgba([255, 255, 255], .95 * eb)); gc.addColorStop(.3, rgba(cor, .6 * eb)); gc.addColorStop(1, rgba(cor, 0));
      ctx.fillStyle = gc; ctx.beginPath(); ctx.arc(x, y, 9 * f, 0, 6.3); ctx.fill();
    });
    cs.filter(o => o.z >= 0).forEach(o => desenharConst(o, true));
    requestAnimationFrame(quadro);
  }
  requestAnimationFrame(quadro);

  return {
    setEstado(e) { estado = e; },
    setAgentes: montarConstelacoes,
    pulso(f = 1) { alvoAmp = Math.min(1.2, alvoAmp + .5 * f); },
    setMic(v) { nivelMic = v; },
    // devolve o agente tocado (ou null)
    agenteEm(x, y) {
      const hits = consts.filter(c => c.tela && x >= c.tela.x - 8 && x <= c.tela.x + c.tela.w && y >= c.tela.y - 20 && y <= c.tela.y + 10);
      hits.sort((a, b) => (b.tela.frente ? 1 : 0) - (a.tela.frente ? 1 : 0));
      return hits[0]?.id || null;
    },
  };
}

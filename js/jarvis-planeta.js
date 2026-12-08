// Planeta do JARVIS: globo de partículas com constelações (agentes) em órbita.
// Canvas 2D puro (leve no iPhone). Estados: pronto (azul), ouvindo (branco azulado), pensando, falando (branco levemente amarelado).

const CORES = {
  pronto: [0, 229, 255],
  ouvindo: [205, 240, 255],
  pensando: [90, 150, 255],
  falando: [255, 238, 196],
  mudo: [255, 84, 104],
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

  // ---------- modo DISCO (disco de acreção em volta de um buraco negro; habilidades num arco) ----------
  let modo = localStorage.getItem("jarvis_modo") || "cerebro";
  if (!localStorage.getItem("jarvis_modo_cerebro")) { modo = "cerebro"; localStorage.setItem("jarvis_modo_cerebro", "1"); localStorage.setItem("jarvis_modo", modo); }
  const NR = movel ? 55 : 90;
  const disco = [];
  for (let k = 0; k < NR; k++) {
    const rn = .2 + .8 * (k / (NR - 1)), n = Math.round(14 + k * (movel ? .5 : .62));
    for (let i = 0; i < n; i++) disco.push({ rn: rn + (Math.random() - .5) * .006, a: Math.random() * Math.PI * 2, w: .32 / Math.sqrt(rn), s: Math.random() < .12 ? 1.6 : 1 });
  }
  let itens = [], hover = null;
  // lupa estilo Dock do MacBook (09/12): o item perto do dedo/mouse cresce; no iPhone a área de toque é bem maior
  const lupa = (x, y, sel) => { if (sel) return movel ? 2.2 : 1.8; if (!hover) return 1; const d = Math.hypot(hover.x - x, hover.y - y), alc = movel ? 95 : 70;
    return 1 + (movel ? 1.3 : 0.9) * Math.max(0, 1 - d / alc) ** 1.6; };
  canvas.addEventListener("pointermove", e => { const r = canvas.getBoundingClientRect(); hover = { x: e.clientX - r.left, y: e.clientY - r.top }; });
  canvas.addEventListener("pointerleave", () => { hover = null; });

  function desenharDisco(t, eb) {
    const cx = movel ? W / 2 - 12 : W * .44, cy = H / 2;
    const Ro = movel ? Math.min(H * .4, (W - cx - 26) / 1.1) : Math.min(H * .43, (W - cx - 160) / 1.1);
    const tilt = -.42, ys = .9, ct = Math.cos(tilt), st = Math.sin(tilt);
    // halo
    const g = ctx.createRadialGradient(cx, cy, Ro * .1, cx, cy, Ro * 1.25);
    g.addColorStop(0, rgba(cor, .18 + amp * .2)); g.addColorStop(.5, rgba(cor, .06)); g.addColorStop(1, rgba(cor, 0));
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    // anéis concêntricos finos (o "disco" do visual)
    const quente = [255, 244, 222];
    ctx.save(); ctx.translate(cx, cy); ctx.rotate(tilt);
    for (let k = 0; k < NR; k += 2) {
      const rn = .2 + .8 * (k / (NR - 1)), rr = Ro * rn * (1 + amp * .045 * Math.sin(rn * 22 - t * 9)) * (eb < 1 ? lerp(2.2, 1, eb) : 1);
      const mix = Math.max(0, 1 - rn * 1.4) * .7;
      ctx.strokeStyle = rgba([lerp(cor[0], quente[0], mix), lerp(cor[1], quente[1], mix), lerp(cor[2], quente[2], mix)], (.05 + .22 * (1 - rn) + (k % 6 === 0 ? .06 : 0)) * eb);
      ctx.lineWidth = k % 6 === 0 ? 1.2 : .7;
      ctx.beginPath(); ctx.ellipse(0, 0, rr, rr * ys, 0, 0, 6.3); ctx.stroke();
    }
    ctx.restore();
    // partículas do disco (giram mais rápido perto do centro)
    for (const p of disco) {
      const rn = p.rn * (1 + amp * .045 * Math.sin(p.rn * 22 - t * 9));
      const r = Ro * rn * (eb < 1 ? lerp(2.2, 1, eb) : 1);
      const th = p.a + t * p.w * (estado === "pensando" ? 2.2 : 1);
      const ex = Math.cos(th) * r, ey = Math.sin(th) * r * ys;
      const x = cx + ex * ct - ey * st, y = cy + ex * st + ey * ct;
      const brilho = (.45 + .55 * (1 - p.rn)) * (.6 + .4 * Math.cos(th + .6)) * eb;
      const mix = Math.max(0, 1 - p.rn * 1.4) * .7;
      ctx.fillStyle = rgba([lerp(cor[0], quente[0], mix), lerp(cor[1], quente[1], mix), lerp(cor[2], quente[2], mix)], Math.min(1, brilho + .08));
      ctx.fillRect(x, y, p.s * 1.3, p.s * 1.3);
    }
    // buraco negro + anel de fótons
    const rb = Ro * .15;
    const sombra = ctx.createRadialGradient(cx, cy, rb * .8, cx, cy, rb * 2.2);
    sombra.addColorStop(0, "rgba(2,4,10,1)"); sombra.addColorStop(1, "rgba(2,4,10,0)");
    ctx.fillStyle = sombra; ctx.beginPath(); ctx.arc(cx, cy, rb * 2.2, 0, 6.3); ctx.fill();
    ctx.fillStyle = "#02040a"; ctx.beginPath(); ctx.arc(cx, cy, rb, 0, 6.3); ctx.fill();
    ctx.shadowColor = rgba(cor, 1); ctx.shadowBlur = 18 + amp * 25;
    ctx.strokeStyle = rgba([lerp(cor[0], 255, .5), lerp(cor[1], 255, .5), lerp(cor[2], 255, .5)], .95); ctx.lineWidth = 2 + amp * 2;
    ctx.beginPath(); ctx.arc(cx, cy, rb * 1.08, 0, 6.3); ctx.stroke(); ctx.shadowBlur = 0;

    // arco de habilidades (agentes + comandos)
    const Ra = Ro * 1.1, a0 = -1.12, a1 = 1.12;
    ctx.strokeStyle = rgba(cor, .35); ctx.lineWidth = 1;
    ctx.beginPath(); ctx.arc(cx, cy, Ra, a0 - .08, a1 + .08); ctx.stroke();
    let perto = null;
    // Dock: perto do dedo/mouse os itens se afastam (lente olho de peixe no arco) e não se encavalam
    let ah = null;
    if (hover) { const dh = Math.hypot(hover.x - cx, hover.y - cy); if (Math.abs(dh - Ra) < (movel ? 70 : 45)) ah = Math.max(a0, Math.min(a1, Math.atan2(hover.y - cy, hover.x - cx))); }
    itens.forEach((it, i) => {
      let a = itens.length > 1 ? a0 + (a1 - a0) * i / (itens.length - 1) : 0;
      if (ah !== null) { const da = a - ah, sg = movel ? .16 : .12; a = ah + da * (1 + (movel ? 1.5 : 1.1) * Math.exp(-(da * da) / (sg * sg))); }
      const x = cx + Math.cos(a) * Ra, y = cy + Math.sin(a) * Ra;
      it.tela = { x, y };
      if (hover && Math.hypot(hover.x - x, hover.y - y) < (movel ? 30 : 16)) perto = it;
    });
    const maisPerto = hover ? itens.reduce((m, it) => (it.tela && (!m || Math.hypot(hover.x - it.tela.x, hover.y - it.tela.y) < Math.hypot(hover.x - m.tela.x, hover.y - m.tela.y)) ? it : m), null) : null;
    itens.forEach(it => {
      const { x, y } = it.tela, fixo = it.id === selC, sel = it === perto || fixo, k = lupa(x, y, fixo);
      const st = it.nivel ? (STATUS[it.nivel] || "#6f93a8") : rgba(cor, 1);
      ctx.fillStyle = sel ? st : "rgba(5,12,22,.9)"; ctx.strokeStyle = st; ctx.lineWidth = 1.5;
      if (sel || k > 1.3) { ctx.shadowColor = st; ctx.shadowBlur = 12; }
      ctx.beginPath(); ctx.arc(x, y, (movel ? 5.5 : 4.2) * k, 0, 6.3); ctx.fill(); ctx.stroke(); ctx.shadowBlur = 0;
      const principal = fixo || it === perto || (hover && it === maisPerto);
      if (!movel || principal || k > 1.3) {
        const fs = Math.round(11 * (principal ? Math.min(Math.max(k, 1.5), 1.9) : Math.min(k, 1.15)));
        ctx.font = `${sel || k > 1.4 ? 600 : 400} ${fs}px ui-monospace, Menlo, monospace`;
        const txt = it.nome.toLowerCase(), w = ctx.measureText(txt).width;
        const tx = x + 10 * k + w > W - 4 ? x - 10 * k - w : x + 10 * k; // no iPhone não sai da tela
        if (movel || k > 1.3) { ctx.fillStyle = "rgba(2,6,14,.72)"; ctx.fillRect(tx - 4, y - fs * .8, w + 8, fs * 1.35); }
        ctx.fillStyle = sel || k > 1.4 ? "#ffffff" : "rgba(207,239,255,.8)";
        ctx.fillText(txt, tx, y + fs * .33);
        if (fixo && movel) { ctx.font = `400 10px ui-monospace, Menlo, monospace`; ctx.fillStyle = "rgba(207,239,255,.7)"; ctx.fillText("toque de novo para abrir", tx, y + fs * .33 + 14); }
      }
    });
  }

  // ---------- modo CÉREBRO (rede de tudo o que o JARVIS sabe e faz; passe o mouse para ver as ligações) ----------
  let grafo = { nos: [], ligas: [] }, telaC = {}, posNo = {}, vizinhos = {}, giroC = 0, incC = -.25, zoomC = 1, selC = null, focoC = null;
  let arrasto = null, arrastou = false;
  const dica = document.createElement("div"); dica.className = "cerebro-dica"; dica.hidden = true;
  canvas.parentElement?.appendChild(dica);
  // nuvem de fundo com forma de cérebro (dois hemisférios)
  const nuvem = Array.from({ length: movel ? 420 : 800 }, () => {
    const u = Math.random() * 2 - 1, th = Math.random() * Math.PI * 2, r = Math.sqrt(1 - u * u);
    const lado = Math.cos(th) * r >= 0 ? 1 : -1;
    const k = .92 + Math.random() * .1;
    return [(Math.cos(th) * r * 1.22 + lado * .06) * k, (u * .86 + .05 * Math.sin(th * 5)) * k, Math.sin(th) * r * 1.02 * k];
  });
  function hash(str) { let h = 2166136261; for (const c of str) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return ((h >>> 0) % 10000) / 10000; }
  function montarGrafo(g) {
    grafo = g; posNo = {}; vizinhos = {};
    g.ligas.forEach(([a, b]) => { (vizinhos[a] ||= new Set()).add(b); (vizinhos[b] ||= new Set()).add(a); });
    const hubs = g.nos.filter(n => n.hub);
    hubs.forEach((h, i) => { // hubs: casca interna, espalhados pela esfera
      const y = hubs.length > 1 ? 1 - (i / (hubs.length - 1)) * 2 : 0, r = Math.sqrt(1 - y * y), th = i * 2.39996;
      posNo[h.id] = [Math.cos(th) * r * .7, y * .58, Math.sin(th) * r * .6];
    });
    g.nos.filter(n => !n.hub && !n.centro).forEach(n => {
      const h = posNo[n.pai] || [0, 0, 0], L = Math.hypot(...h) || 1;
      const a = hash(n.id) * Math.PI * 2, b = (hash(n.id + "b") - .5) * 1.4;
      const d = [h[0] / L + Math.cos(a) * .8 * Math.cos(b), h[1] / L + Math.sin(b) * .8, h[2] / L + Math.sin(a) * .8 * Math.cos(b)];
      const M = Math.hypot(...d) || 1, raio = .95 + hash(n.id + "r") * .28;
      posNo[n.id] = [d[0] / M * raio * 1.2, d[1] / M * raio * .82, d[2] / M * raio];
    });
    g.nos.filter(n => n.centro).forEach(n => { posNo[n.id] = [0, 0, 0]; });
    if (selC && !posNo[selC]) selC = null;
  }
  let toqueIni = null;
  canvas.addEventListener("pointerdown", e => { toqueIni = { x: e.clientX, y: e.clientY }; });
  canvas.addEventListener("pointerup", e => {
    if (e.pointerType !== "touch" || !toqueIni || modo !== "disco") return; // no planeta, arrastar gira
    if (Math.hypot(e.clientX - toqueIni.x, e.clientY - toqueIni.y) < 10) return; // toque simples: o clique cuida
    const r = canvas.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
    let id = null;
    if (modo === "disco") { let melhor = 34; itens.forEach(i => { if (!i.tela) return; const d = Math.hypot(i.tela.x - x, i.tela.y - y); if (d < melhor) { melhor = d; id = i.id; } }); }
    else id = itemNaOrbita(x, y, 36);
    if (id) { selC = id; arrastou = true; } // escolheu deslizando: só seleciona; o próximo toque abre
  });
  canvas.addEventListener("pointerdown", e => { if (modo !== "cerebro") return; arrasto = { x: e.clientX, y: e.clientY, g: giroC, i: incC }; arrastou = false; });
  window.addEventListener("pointermove", e => {
    if (!arrasto) return;
    const dx = e.clientX - arrasto.x, dy = e.clientY - arrasto.y;
    if (Math.hypot(dx, dy) > 6) arrastou = true;
    if (arrastou) { giroC = arrasto.g + dx * .008; incC = Math.max(-1.2, Math.min(1.2, arrasto.i + dy * .006)); }
  });
  window.addEventListener("pointerup", () => { arrasto = null; setTimeout(() => { arrastou = false; }, 0); });
  canvas.addEventListener("wheel", e => { if (modo !== "cerebro") return; e.preventDefault(); zoomC = Math.max(.6, Math.min(2.2, zoomC * (e.deltaY < 0 ? 1.08 : .93))); }, { passive: false });
  canvas.addEventListener("pointerleave", () => { if (modo === "cerebro" && !selC) dica.hidden = true; });

  function desenharCerebro(t, eb) {
    if (!arrasto && !focoC && !selC) giroC += .0016;
    const Rc = R * 1.18 * zoomC * (eb < 1 ? lerp(1.8, 1, eb) : 1);
    const pr = v => { const r = rot(v, giroC, incC); const f = 3.4 / (3.4 - r[2] * .5); return [W / 2 + r[0] * Rc * f, H / 2 + r[1] * Rc * f, f, r[2]]; };
    // halo
    const g = ctx.createRadialGradient(W / 2, H / 2, Rc * .1, W / 2, H / 2, Rc * 1.7);
    g.addColorStop(0, rgba(cor, .16 + amp * .2)); g.addColorStop(1, rgba(cor, 0));
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    // nuvem do cérebro
    for (let i = 0; i < nuvem.length; i++) {
      const q = nuvem[i], ond = 1 + amp * .05 * Math.sin(i + t * 6);
      const [x, y, f, z] = pr([q[0] * ond, q[1] * ond, q[2] * ond]);
      ctx.fillStyle = rgba(cor, (.12 + .3 * (.5 + .5 * z)) * (focoC ? .6 : 1) * eb);
      ctx.fillRect(x, y, 1.1 * f, 1.1 * f);
    }
    // nós na tela
    const tela = {}; telaC = tela;
    grafo.nos.forEach(n => { const p = posNo[n.id]; if (p) tela[n.id] = pr(p); });
    // foco: hover do mouse (ou item selecionado no toque)
    let perto = null;
    if (hover && !arrasto) {
      let melhor = 16;
      grafo.nos.forEach(n => { const q = tela[n.id]; if (!q) return; const d = Math.hypot(q[0] - hover.x, q[1] - hover.y) - (q[3] > 0 ? 2 : 0); if (d < melhor) { melhor = d; perto = n.id; } });
    }
    focoC = perto || selC;
    const viz = focoC ? vizinhos[focoC] || new Set() : null;
    const ativo = id => !focoC || id === focoC || viz.has(id);
    // ligações (impulsos viajando)
    grafo.ligas.forEach(([a, b], k) => {
      const A = tela[a], B = tela[b]; if (!A || !B) return;
      const acesa = focoC && (a === focoC || b === focoC);
      const prof = .35 + .65 * (.5 + .5 * (A[3] + B[3]) / 2);
      ctx.strokeStyle = rgba(acesa ? [255, 255, 255] : cor, (acesa ? .85 : focoC ? .05 : .2 * prof) * eb);
      ctx.lineWidth = acesa ? 1.4 : .8;
      ctx.beginPath(); ctx.moveTo(A[0], A[1]); ctx.lineTo(B[0], B[1]); ctx.stroke();
      if (!focoC || acesa) { // sinapse
        const u = (t * (acesa ? .9 : .35) + hash(a + b)) % 1;
        ctx.fillStyle = rgba(acesa ? [255, 255, 255] : cor, (acesa ? .95 : .55 * prof) * eb);
        ctx.beginPath(); ctx.arc(lerp(A[0], B[0], u), lerp(A[1], B[1], u), acesa ? 2 : 1.3, 0, 6.3); ctx.fill();
      }
    });
    // nós (de trás para frente)
    const ordem = grafo.nos.filter(n => tela[n.id]).sort((a, b) => tela[a.id][3] - tela[b.id][3]);
    ordem.forEach(n => {
      const [x, y, f, z] = tela[n.id], on = ativo(n.id), foco = n.id === focoC;
      const st = n.nivel ? (STATUS[n.nivel] || "#6f93a8") : null;
      const base = n.centro ? [255, 238, 196] : n.hub ? [lerp(cor[0], 255, .35), lerp(cor[1], 255, .35), lerp(cor[2], 255, .35)] : cor;
      const al = (on ? .55 + .45 * (.5 + .5 * z) : .12) * eb;
      const kz = arrasto ? 1 : Math.min(lupa(x, y, false), 1.6);
      const r = (n.centro ? 7 : n.hub ? 4.8 : 2.6) * f * (foco ? 1.6 : 1) * (n.centro ? 1 + amp * .4 : 1) * kz;
      if (foco || n.centro || (n.hub && !focoC)) { ctx.shadowColor = st || rgba(base, 1); ctx.shadowBlur = foco ? 18 : 10; }
      ctx.fillStyle = st && on ? st : rgba(base, al);
      ctx.globalAlpha = st ? Math.max(al, on ? .8 : .15) : 1;
      ctx.beginPath(); ctx.arc(x, y, r, 0, 6.3); ctx.fill(); ctx.shadowBlur = 0; ctx.globalAlpha = 1;
      // rótulos: centro e hubs sempre; folhas quando ligadas ao foco (ou na frente, no computador)
      const mostra = n.centro || n.hub || foco || (focoC && on) || (!movel && !focoC && z > .55 && zoomC > 1.15);
      if (mostra) {
        ctx.font = `${n.hub || n.centro || foco ? 600 : 400} ${Math.round((n.centro ? 12 : n.hub ? 11 : (movel ? 10.5 : 10)) * kz)}px ui-monospace, Menlo, monospace`;
        ctx.fillStyle = foco ? "#ffffff" : rgba([207, 239, 255], on ? (n.hub || n.centro ? .95 : .8) : .25);
        const txt = n.hub || n.centro ? n.nome.toUpperCase() : n.nome;
        ctx.fillText(txt.length > 28 ? txt.slice(0, 27) + "…" : txt, x + r + 5, y + 4);
      }
    });
    // cartão do item em foco
    const nf = focoC && grafo.nos.find(n => n.id === focoC);
    if (nf && tela[nf.id]) {
      const [x, y] = tela[nf.id];
      if (dica.dataset.id !== nf.id) {
        dica.dataset.id = nf.id;
        const ligados = [...(vizinhos[nf.id] || [])].map(id => grafo.nos.find(n => n.id === id)?.nome).filter(Boolean);
        dica.innerHTML = `<small>${esc(nf.grupo || "")}</small><b>${esc(nf.nome)}</b>` +
          (nf.info ? `<p>${esc(nf.info)}</p>` : "") +
          (ligados.length ? `<em>ligado a: ${esc(ligados.slice(0, 8).join(" · "))}${ligados.length > 8 ? ` +${ligados.length - 8}` : ""}</em>` : "") +
          (nf.acao ? `<i>${movel ? "toque de novo" : "clique"}: ${esc(nf.acao)}</i>` : "");
      }
      dica.hidden = false;
      const bw = dica.offsetWidth || 220, bh = dica.offsetHeight || 80;
      dica.style.left = Math.max(6, Math.min(W - bw - 6, x + 16)) + "px";
      dica.style.top = Math.max(6, Math.min(H - bh - 6, y - bh / 2)) + "px";
    } else if (!dica.hidden) { dica.hidden = true; dica.dataset.id = ""; }
  }
  const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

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

  // ---------- modo PLANETA: os assuntos ficam soltos em várias órbitas que se cruzam, girando devagar ----------
  // Dedo/mouse em cima: tudo para. Arrastar: o sistema inteiro (globo e órbitas) vira junto, até o assunto ficar na frente.
  let ultT = 0, giroArr = 0, arrP = null;
  // velocidade parecida com a dos antigos cometas (09/12: "rodando igual aquelas 2 estrelas brilhantes")
  const ORBS = [{ r: 1.42, incl: -.62, ry: 0, v: .3 }, { r: 1.7, incl: -1.05, ry: .9, v: -.22 }, { r: 1.95, incl: -.38, ry: -.7, v: .17 },
    { r: 1.58, incl: -1.35, ry: 2.1, v: -.26 }, { r: 1.84, incl: -.8, ry: -2.0, v: .2 }];
  const faseOrb = ORBS.map(() => 0);
  const rMax = Math.max(...ORBS.map(o => o.r));
  function orbitaAssuntos(t, eb, frente) {
    if (!frente) {
      const dt = Math.min(.1, Math.max(0, t - ultT)); ultT = t;
      if (!hover && !selC && !arrP) ORBS.forEach((o, k) => { faseOrb[k] += dt * o.v; });
    }
    const sxo = Math.min(1, (W / 2 - 14) / (rMax * 1.08 * R));
    const ponto = (o, th) => { const v = rot(rot(rot([Math.cos(th) * o.r, 0, Math.sin(th) * o.r], 0, o.incl), o.ry, 0), giroArr, -.3); const [x, y, f] = proj(v, sxo); return { x, y, f, z: v[2] / o.r }; };
    if (!frente) ORBS.forEach(o => { // as linhas das órbitas
      ctx.strokeStyle = rgba(cor, .16 * eb); ctx.lineWidth = 1; ctx.beginPath();
      for (let i = 0; i <= 100; i++) { const q = ponto(o, i / 100 * Math.PI * 2); i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y); }
      ctx.stroke();
    });
    const nO = ORBS.length, porOrb = ORBS.map(() => 0);
    itens.forEach((it, i) => { const k = i % nO; porOrb[k]++; });
    const cont = ORBS.map(() => 0);
    itens.forEach((it, i) => {
      const k = i % nO, j = cont[k]++, o = ORBS[k];
      const th = faseOrb[k] + (j / porOrb[k]) * Math.PI * 2 + hash(it.id) * (Math.PI * 2 / porOrb[k]) * .8; // solto, sem fila
      it.orb = ponto(o, th); it.orbTh = th; it.orbK = k;
    });
    const lista = itens.filter(it => it.orb && (it.orb.z >= -.05) === frente).sort((a, b) => a.orb.z - b.orb.z);
    const maisPerto = frente && hover ? lista.reduce((m, it) => (!m || Math.hypot(hover.x - it.orb.x, hover.y - it.orb.y) < Math.hypot(hover.x - m.orb.x, hover.y - m.orb.y)) ? it : m, null) : null;
    lista.forEach(it => {
      const { x, y, f, z } = it.orb, fixo = it.id === selC, k = frente ? lupa(x, y, fixo) : 1;
      const st = it.nivel ? (STATUS[it.nivel] || "#6f93a8") : rgba(cor, 1);
      const al = (frente ? .55 + .45 * Math.max(0, z) : .22) * eb;
      ctx.globalAlpha = Math.min(1, al + (k > 1.2 ? .4 : 0));
      // cometa: rastro pela órbita + cabeça brilhante (como as estrelas que corriam antes)
      const o = ORBS[it.orbK], sent = Math.sign(o.v) || 1, parado = hover || selC || arrP;
      if (!parado) for (let q = 1; q <= 7; q++) {
        const p2 = ponto(o, it.orbTh - sent * q * .045);
        ctx.fillStyle = rgba(cor, (frente ? .5 : .18) * (1 - q / 8) * eb);
        ctx.beginPath(); ctx.arc(p2.x, p2.y, Math.max(.6, (2.4 - q * .25) * p2.f), 0, 6.3); ctx.fill();
      }
      const rg = (movel ? 10 : 9) * f * Math.min(k, 1.8);
      const gc = ctx.createRadialGradient(x, y, 0, x, y, rg);
      gc.addColorStop(0, rgba([255, 255, 255], (frente ? .95 : .45) * eb)); gc.addColorStop(.35, it.nivel ? st : rgba(cor, .7 * eb)); gc.addColorStop(1, rgba(cor, 0));
      ctx.fillStyle = gc; ctx.beginPath(); ctx.arc(x, y, rg, 0, 6.3); ctx.fill();
      if (frente && (fixo || k > 1.3)) { ctx.strokeStyle = st; ctx.lineWidth = 1.5; ctx.shadowColor = st; ctx.shadowBlur = 14; ctx.beginPath(); ctx.arc(x, y, (movel ? 6 : 5) * f * k, 0, 6.3); ctx.stroke(); ctx.shadowBlur = 0; }
      if (frente) {
        const principal = fixo || (it === maisPerto && k > 1.2);
        const fs = Math.round(10.5 * (principal ? Math.min(Math.max(k, 1.5), 1.9) : Math.min(k, 1.1)));
        ctx.font = `${principal ? 600 : 400} ${fs}px ui-monospace, Menlo, monospace`;
        const txt = it.nome.toLowerCase(), w = ctx.measureText(txt).width;
        const tx = Math.max(4, Math.min(W - w - 4, x - w / 2)), ty = y - 8 * k * f;
        if (principal) { ctx.fillStyle = "rgba(2,6,14,.75)"; ctx.fillRect(tx - 4, ty - fs * .85, w + 8, fs * 1.3); }
        ctx.fillStyle = principal ? "#ffffff" : rgba([207, 239, 255], .45 + .5 * Math.max(0, z));
        ctx.fillText(txt, tx, ty);
        if (fixo && movel) { ctx.font = "400 10px ui-monospace, Menlo, monospace"; ctx.fillStyle = "rgba(207,239,255,.75)"; ctx.fillText("toque de novo para abrir", Math.max(4, Math.min(W - 150, x - 70)), y + 22); }
      }
      ctx.globalAlpha = 1;
    });
  }
  const itemNaOrbita = (x, y, raio) => { let id = null, melhor = raio; itens.forEach(i => { if (!i.orb || i.orb.z < -.05) return; const d = Math.hypot(i.orb.x - x, i.orb.y - 6 - y); if (d < melhor) { melhor = d; id = i.id; } }); return id; };
  // arrastar no modo planeta: gira o sistema inteiro
  canvas.addEventListener("pointerdown", e => { if (modo !== "planeta") return; arrP = { x: e.clientX, g: giroArr }; arrastou = false; });
  window.addEventListener("pointermove", e => {
    if (!arrP) return;
    const dx = e.clientX - arrP.x;
    if (Math.abs(dx) > 6) arrastou = true;
    if (arrastou) giroArr = arrP.g + dx * .012;
  });
  window.addEventListener("pointerup", () => { if (arrP) { arrP = null; setTimeout(() => { arrastou = false; }, 0); } });

  function quadro(agora) {
    const t = (agora - t0) / 1000;
    boot = Math.min(1, boot + .012);
    const eb = 1 - Math.pow(1 - boot, 3);
    // cor e energia vão suavemente para o estado atual
    const alvo = CORES[estado] || CORES.pronto;
    for (let k = 0; k < 3; k++) cor[k] = lerp(cor[k], alvo[k], .06);
    // falando: o globo "respira" com a voz; ouvindo: reage ao microfone (no iPhone, onde não há medidor, oscila sozinho)
    if (estado === "falando") alvoAmp = Math.max(alvoAmp * .93, .5 + .3 * Math.abs(Math.sin(t * 9) * Math.sin(t * 3.7)) + .15 * Math.sin(t * 2.3));
    else if (estado === "ouvindo") alvoAmp = Math.max(alvoAmp * .9, nivelMic > 0 ? .2 + nivelMic * 1.4 : .25 + .2 * Math.abs(Math.sin(t * 5.5) * Math.cos(t * 2.1)));
    else if (estado === "pensando") alvoAmp = .25;
    else alvoAmp *= .92;
    amp = lerp(amp, alvoAmp, .18);
    giroVel = lerp(giroVel, estado === "pensando" ? .9 : estado === "falando" ? .45 : estado === "ouvindo" ? .25 : .12, .04);
    giro += giroVel / 60;
    const inc = -.38;

    ctx.clearRect(0, 0, W, H);
    // estrelas de fundo
    fundo.forEach(e => {
      ctx.fillStyle = `rgba(190,230,255,${.15 + .35 * (.5 + .5 * Math.sin(t * .8 + e.f))})`;
      ctx.fillRect(e.x * W, e.y * H, e.s, e.s);
    });
    if (modo === "disco") { desenharDisco(t, eb); requestAnimationFrame(quadro); return; }
    if (modo === "cerebro") { desenharCerebro(t, eb); requestAnimationFrame(quadro); return; }
    if (!dica.hidden) dica.hidden = true;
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
      const fixo = o.c.id === selC, k = frente ? lupa(x + 20, y - 8, fixo) : 1, fs = Math.round((movel ? 11 : 10) * Math.min(k, 1.9));
      ctx.font = `600 ${fs}px ui-monospace, Menlo, monospace`;
      ctx.fillStyle = STATUS[o.c.nivel] || "#6f93a8";
      ctx.globalAlpha = Math.max(al, k > 1.2 ? 1 : 0); ctx.beginPath(); ctx.arc(x + 7, y - 9, 3 * Math.min(k, 1.8), 0, 7); ctx.fill();
      ctx.fillStyle = rgba([207, 239, 255], 1); ctx.fillText(o.c.nome.toUpperCase(), x + 13 + 3 * (k - 1), y - 6 + 2 * (k - 1));
      if (fixo && movel) { ctx.font = `400 10px ui-monospace, Menlo, monospace`; ctx.fillText("toque de novo para abrir", x + 13, y + 10 + 4 * (k - 1)); }
      ctx.globalAlpha = 1;
      o.c.tela = { x, y, w: ctx.measureText(o.c.nome).width * Math.min(k, 1.9) + 24, frente };
    };
    orbitaAssuntos(t, eb, false);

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
      const v = rot(p, giro + giroArr, inc);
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
    orbitaAssuntos(t, eb, true);
    requestAnimationFrame(quadro);
  }
  requestAnimationFrame(quadro);

  return {
    setEstado(e) { estado = e; },
    setAgentes: montarConstelacoes,
    setHabilidades(l) { const ant = Object.fromEntries(itens.map(i => [i.id, i])); itens = l.map(i => Object.assign(ant[i.id] || {}, i)); },
    setModo(m) { modo = m; localStorage.setItem("jarvis_modo", m); boot = Math.min(boot, .4); selC = null; },
    setGrafo: montarGrafo,
    arrastou: () => arrastou,
    selecionado: () => selC,
    selecionar(id) { selC = id; dica.dataset.id = ""; },
    getModo() { return modo; },
    pulso(f = 1) { alvoAmp = Math.min(1.2, alvoAmp + .5 * f); },
    setMic(v) { nivelMic = v; },
    // devolve o agente tocado (ou null)
    agenteEm(x, y) {
      if (modo === "disco") { let id = null, melhor = movel ? 30 : 16; itens.forEach(i => { if (!i.tela) return; const d = Math.hypot(i.tela.x - x, i.tela.y - y); if (d < melhor) { melhor = d; id = i.id; } }); return id; }
      if (modo === "cerebro") {
        let id = null, melhor = movel ? 26 : 16;
        grafo.nos.forEach(n => { const q = telaC[n.id]; if (!q) return; const d = Math.hypot(q[0] - x, q[1] - y) - (q[3] > 0 ? 2 : 0); if (d < melhor) { melhor = d; id = n.id; } });
        return id ? "no:" + id : null;
      }
      return itemNaOrbita(x, y, movel ? 30 : 18);
      const m = movel ? 14 : 0; // dedo: área de toque maior
      const hits = consts.filter(c => c.tela && x >= c.tela.x - 8 - m && x <= c.tela.x + c.tela.w + m && y >= c.tela.y - 20 - m && y <= c.tela.y + 10 + m);
      hits.sort((a, b) => (b.tela.frente ? 1 : 0) - (a.tela.frente ? 1 : 0));
      return hits[0]?.id || null;
    },
  };
}

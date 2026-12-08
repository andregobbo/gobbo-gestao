// JARVIS · Cérebro: mapa vivo da base de conhecimento (public.cerebro_notas, só sócios).
// Cada ponto é uma nota que o André ensinou ("guarda isso no cérebro"); as notas se ligam entre si e ao "dono"
// (André, holding ou empresa), que aparece como um núcleo maior — o organograma do conhecimento.
import * as db from "./db.js";

const $ = id => document.getElementById(id);
const COR = { projeto: "#00e5ff", area: "#2ee6a6", recurso: "#b48cff", arquivo: "#6f8ea3", hub: "#e8fdff" };
const NOME_TIPO = { projeto: "Projeto", area: "Área", recurso: "Recurso", arquivo: "Arquivo" };
const cv = $("grafo"), g = cv.getContext("2d");
let nos = [], arestas = [], porId = new Map(), cam = { x: 0, y: 0, z: 1 }, sel = null, filtro = "", calor = 1;
const sem = s => (s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const esc = s => String(s || "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

function tamanho() {
  const r = cv.getBoundingClientRect(), d = devicePixelRatio || 1;
  cv.width = r.width * d; cv.height = r.height * d; g.setTransform(d, 0, 0, d, 0, 0);
}

function montar(notas) {
  nos = []; arestas = []; porId = new Map();
  const donos = new Map();
  for (const n of notas) {
    const no = { id: n.id, n, tit: n.titulo, tipo: n.tipo, x: (Math.random() - .5) * 400, y: (Math.random() - .5) * 400, vx: 0, vy: 0, grau: 0 };
    nos.push(no); porId.set(n.id, no);
    const d = (n.dono || "André").trim();
    if (!donos.has(d)) {
      const h = { id: "dono:" + d, tit: d, tipo: "hub", x: (Math.random() - .5) * 200, y: (Math.random() - .5) * 200, vx: 0, vy: 0, grau: 0 };
      donos.set(d, h); nos.push(h); porId.set(h.id, h);
    }
    arestas.push({ a: no, b: donos.get(d), hub: true });
  }
  const vistas = new Set();
  for (const n of notas) for (const l of n.ligacoes || []) {
    const k = [n.id, l].sort().join("|");
    if (porId.has(l) && !vistas.has(k)) { vistas.add(k); arestas.push({ a: porId.get(n.id), b: porId.get(l) }); }
  }
  // holding no centro, quando existir
  for (const [d, h] of donos) if (/holding/i.test(d)) { h.x = 0; h.y = 0; h.fixo = true; }
  for (const e of arestas) { e.a.grau++; e.b.grau++; }
  calor = 1;
}

const raio = no => no.tipo === "hub" ? 13 + Math.min(10, no.grau) : 5 + Math.min(7, no.grau * 1.2);

function simular() {
  if (calor < 0.02) return;
  for (let i = 0; i < nos.length; i++) for (let j = i + 1; j < nos.length; j++) {
    const a = nos[i], b = nos[j]; let dx = b.x - a.x, dy = b.y - a.y; const d2 = dx * dx + dy * dy + 0.01;
    if (d2 > 250000) continue;
    const f = (a.tipo === "hub" && b.tipo === "hub" ? 9000 : 2600) / d2, d = Math.sqrt(d2);
    dx /= d; dy /= d; a.vx -= dx * f; a.vy -= dy * f; b.vx += dx * f; b.vy += dy * f;
  }
  for (const e of arestas) {
    const alvo = e.hub ? 110 : 70, dx = e.b.x - e.a.x, dy = e.b.y - e.a.y, d = Math.sqrt(dx * dx + dy * dy) || 1;
    const f = (d - alvo) * (e.hub ? 0.012 : 0.02);
    e.a.vx += dx / d * f; e.a.vy += dy / d * f; e.b.vx -= dx / d * f; e.b.vy -= dy / d * f;
  }
  for (const n of nos) {
    n.vx -= n.x * 0.0015; n.vy -= n.y * 0.0015; // puxa de leve para o centro
    if (n.fixo || n === arrasto?.no) { n.vx = n.vy = 0; continue; }
    n.x += n.vx * calor; n.y += n.vy * calor; n.vx *= 0.82; n.vy *= 0.82;
  }
  calor *= 0.995;
}

function casa(no) {
  if (!filtro) return true;
  const n = no.n || {};
  return sem(no.tit + " " + (n.tags || []).join(" ") + " " + n.resumo + " " + n.dono).includes(filtro);
}

function desenhar(t) {
  const w = cv.clientWidth, h = cv.clientHeight;
  g.clearRect(0, 0, w, h);
  g.save(); g.translate(w / 2 + cam.x, h / 2 + cam.y); g.scale(cam.z, cam.z);
  const vizinho = new Set();
  if (sel) for (const e of arestas) { if (e.a === sel) vizinho.add(e.b); if (e.b === sel) vizinho.add(e.a); }
  for (const e of arestas) {
    const ativo = sel && (e.a === sel || e.b === sel);
    g.strokeStyle = ativo ? "rgba(143,246,255,.75)" : e.hub ? "rgba(0,229,255,.10)" : "rgba(0,229,255,.28)";
    g.lineWidth = (ativo ? 1.6 : 1) / cam.z;
    g.beginPath(); g.moveTo(e.a.x, e.a.y); g.lineTo(e.b.x, e.b.y); g.stroke();
  }
  for (const no of nos) {
    const r = raio(no), apaga = (filtro && !casa(no)) || (sel && no !== sel && !vizinho.has(no));
    g.globalAlpha = apaga ? 0.18 : 1;
    const pulso = no.tipo === "hub" ? 1 + Math.sin(t / 700 + no.x) * 0.06 : 1;
    g.shadowColor = COR[no.tipo] || COR.recurso; g.shadowBlur = no === sel ? 22 : no.tipo === "hub" ? 16 : 8;
    g.fillStyle = COR[no.tipo] || COR.recurso;
    g.beginPath(); g.arc(no.x, no.y, r * pulso, 0, Math.PI * 2); g.fill();
    if (no.tipo === "hub") { g.shadowBlur = 0; g.strokeStyle = "rgba(0,229,255,.5)"; g.lineWidth = 1 / cam.z;
      g.beginPath(); g.arc(no.x, no.y, r * pulso + 6, 0, Math.PI * 2); g.stroke(); }
    g.shadowBlur = 0;
    if (cam.z > 0.55 || no.tipo === "hub" || no === sel) {
      g.fillStyle = no.tipo === "hub" ? "#e8fdff" : "#bfe9f7";
      g.font = `${no.tipo === "hub" ? 600 : 400} ${(no.tipo === "hub" ? 12 : 10.5) / Math.max(cam.z, .7)}px -apple-system, sans-serif`;
      g.textAlign = "center";
      const txt = no.tit.length > 34 ? no.tit.slice(0, 32) + "…" : no.tit;
      g.fillText(txt, no.x, no.y + r + 13 / Math.max(cam.z, .7));
    }
  }
  g.globalAlpha = 1; g.restore();
}

function laco(t) { simular(); desenhar(t); requestAnimationFrame(laco); }

// ---- interação: arrastar (fundo = mover o mapa; ponto = mover o ponto), roda/pinça = zoom, toque = abrir nota ----
let arrasto = null; const toques = new Map(); let pinca = null;
const mundo = (px, py) => ({ x: (px - cv.clientWidth / 2 - cam.x) / cam.z, y: (py - cv.clientHeight / 2 - cam.y) / cam.z });
function noEm(px, py) {
  const p = mundo(px, py); let melhor = null, md = Infinity;
  for (const no of nos) { const d = Math.hypot(no.x - p.x, no.y - p.y); if (d < raio(no) + 8 / cam.z && d < md) { md = d; melhor = no; } }
  return melhor;
}
cv.addEventListener("pointerdown", e => {
  cv.setPointerCapture(e.pointerId); toques.set(e.pointerId, { x: e.offsetX, y: e.offsetY });
  if (toques.size === 2) { const [a, b] = [...toques.values()]; pinca = { d: Math.hypot(a.x - b.x, a.y - b.y), z: cam.z }; arrasto = null; return; }
  const no = noEm(e.offsetX, e.offsetY);
  arrasto = { no, x0: e.offsetX, y0: e.offsetY, cx: cam.x, cy: cam.y, moveu: false };
  cv.classList.add("arrastando");
});
cv.addEventListener("pointermove", e => {
  if (toques.has(e.pointerId)) toques.set(e.pointerId, { x: e.offsetX, y: e.offsetY });
  if (pinca && toques.size === 2) { const [a, b] = [...toques.values()]; cam.z = Math.min(3, Math.max(.25, pinca.z * Math.hypot(a.x - b.x, a.y - b.y) / pinca.d)); return; }
  if (!arrasto) return;
  const dx = e.offsetX - arrasto.x0, dy = e.offsetY - arrasto.y0;
  if (Math.abs(dx) + Math.abs(dy) > 4) arrasto.moveu = true;
  if (arrasto.no) { const p = mundo(e.offsetX, e.offsetY); arrasto.no.x = p.x; arrasto.no.y = p.y; calor = Math.max(calor, .3); }
  else { cam.x = arrasto.cx + dx; cam.y = arrasto.cy + dy; }
});
function soltar(e) {
  toques.delete(e.pointerId); if (toques.size < 2) pinca = null;
  if (!arrasto) return;
  if (!arrasto.moveu) abrir(arrasto.no);
  arrasto = null; cv.classList.remove("arrastando");
}
cv.addEventListener("pointerup", soltar); cv.addEventListener("pointercancel", soltar);
cv.addEventListener("wheel", e => {
  e.preventDefault();
  const antes = mundo(e.offsetX, e.offsetY);
  cam.z = Math.min(3, Math.max(.25, cam.z * Math.exp(-e.deltaY * 0.0015)));
  const depois = mundo(e.offsetX, e.offsetY);
  cam.x += (depois.x - antes.x) * cam.z; cam.y += (depois.y - antes.y) * cam.z;
}, { passive: false });

function abrir(no) {
  sel = no || null;
  if (!no) { $("nota").hidden = true; return; }
  const ligados = arestas.filter(e => e.a === no || e.b === no).map(e => e.a === no ? e.b : e.a);
  $("nota").hidden = false;
  if (no.tipo === "hub") {
    $("notaTipo").textContent = "Núcleo"; $("notaTit").textContent = no.tit; $("notaTags").innerHTML = "";
    $("notaResumo").textContent = `${ligados.length} ${ligados.length === 1 ? "conhecimento ligado" : "conhecimentos ligados"} a ${no.tit}.`;
    $("notaConteudo").textContent = ""; $("notaFonte").textContent = "";
  } else {
    const n = no.n;
    $("notaTipo").textContent = (NOME_TIPO[n.tipo] || n.tipo) + " · " + (n.dono || "André");
    $("notaTit").textContent = n.titulo;
    $("notaTags").innerHTML = (n.tags || []).map(t => `<span>${esc(t)}</span>`).join("");
    $("notaResumo").textContent = n.resumo || "";
    $("notaConteudo").textContent = n.conteudo || "";
    $("notaFonte").textContent = (n.fonte ? "Aprendido via " + n.fonte : "") + (n.atualizado_em ? " · atualizado em " + new Date(n.atualizado_em).toLocaleString("pt-BR") : "");
  }
  $("notaLigs").innerHTML = ligados.map((l, i) => `<li data-i="${i}">${l.tipo === "hub" ? "◎ " : "◦ "}${esc(l.tit)}</li>`).join("") || "<li>—</li>";
  $("notaLigs").onclick = e => { const i = e.target.closest("li")?.dataset.i; if (i != null) { const l = ligados[+i]; abrir(l); centrar(l); } };
}
function centrar(no) { cam.x = -no.x * cam.z; cam.y = -no.y * cam.z; }
$("fechar").onclick = () => abrir(null);
$("busca").addEventListener("input", e => {
  filtro = sem(e.target.value.trim());
  const achado = filtro && nos.find(n => n.tipo !== "hub" && casa(n));
  if (achado) centrar(achado);
});
addEventListener("resize", tamanho);
addEventListener("keydown", e => { if (e.key === "Escape") abrir(null); });

async function iniciar() {
  tamanho(); requestAnimationFrame(laco);
  if (location.hash === "#demo") { // só para conferir o visual (dados fictícios, nada do banco)
    const d = (i, titulo, tipo, dono, lig = []) => ({ id: "d" + i, titulo, tipo, dono, tags: ["exemplo"], resumo: "Nota fictícia de demonstração.", conteudo: "", ligacoes: lig.map(x => "d" + x) });
    montar([d(1, "Meta do mês", "projeto", "Holding", [2, 3]), d(2, "Frota", "area", "Empresa A", [4]), d(3, "Financeiro", "area", "Holding", [5]),
      d(4, "Manutenção preventiva", "recurso", "Empresa A"), d(5, "Fluxo de caixa", "recurso", "Holding", [6]), d(6, "Reforma tributária", "recurso", "Holding"),
      d(7, "Contrato antigo", "arquivo", "Empresa B", [6]), d(8, "Comercial", "area", "Empresa B", [1])]);
    $("contagem").textContent = "demonstração"; return;
  }
  try {
    if (!(await db.sessaoAtual())) {
      $("contagem").textContent = "sem login";
      $("vazio").hidden = false;
      document.querySelector(".vazio-box p").innerHTML = "Entre primeiro no JARVIS (login de sócio) e depois volte aqui.";
      return;
    }
    const cli = await db.supabase();
    const { data, error } = await cli.from("cerebro_notas")
      .select("id,titulo,tipo,dono,tags,resumo,conteudo,fonte,ligacoes,atualizado_em").order("atualizado_em", { ascending: false }).limit(1000);
    if (error) throw error;
    montar(data || []);
    $("contagem").textContent = `${data.length} ${data.length === 1 ? "nota" : "notas"} · ${nos.length - data.length} núcleos`;
    $("vazio").hidden = !!data.length;
    cam.z = innerWidth < 640 ? 0.8 : 1;
  } catch (e) {
    $("contagem").textContent = "erro";
    $("vazio").hidden = false;
    document.querySelector(".vazio-box p").textContent = "Não consegui abrir o cérebro agora (" + (e.message || e) + "). Tente de novo em instantes.";
  }
}
iniciar();

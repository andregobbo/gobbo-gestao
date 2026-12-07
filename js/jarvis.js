// J.A.R.V.I.S. – prévia do painel central da Gobbo.
// Lê os mesmos dados do app (Supabase, com o login já feito neste aparelho). Nada de dados neste arquivo.
import * as db from "./db.js";
import * as C from "./calc.js";
import { criarPlaneta } from "./jarvis-planeta.js";

const $ = id => document.getElementById(id);
const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const D = () => db.dados();
const hoje = () => C.hojeISO();
let vozLigada = localStorage.getItem("jarvis_voz") !== "0";
const planeta = criarPlaneta($("planeta"));
const COR_ESTADO = { pronto: "#00e5ff", ouvindo: "#96f5ff", pensando: "#5a96ff", falando: "#e8b214" };
let estadoAtual = "pronto";

// ---------------- leitura dos dados ----------------
const pago = m => !m.status || m.status === "pago";
// mês de referência: o atual; se ainda não tem dados (ex.: demonstração), o último mês com dados
function mesRef(tipo = "fretes") {
  const ym = C.mesDe(hoje());
  const datas = (tipo === "caixa" ? (D().movimentos || []).filter(pago) : (D().fretes || [])).map(x => x.data).filter(x => x && x <= hoje());
  if (datas.some(d => C.noMes(d, ym))) return ym;
  const ult = datas.sort().pop();
  return ult ? C.mesDe(ult) : ym;
}
const nomeMes = ym => C.MESES[Number(ym.slice(5, 7)) - 1] + "/" + ym.slice(0, 4);

function caixaMes(ym) {
  const ms = (D().movimentos || []).filter(m => C.noMes(m.data, ym) && pago(m));
  const ent = C.soma(ms.filter(m => ["receita", "aporte", "emprestimo_entrada"].includes(m.tipo)), m => m.valor);
  const sai = C.soma(ms.filter(m => ["despesa", "retirada", "emprestimo_pagamento"].includes(m.tipo)), m => m.valor);
  return { ent, sai, res: ent - sai, n: ms.length };
}

function semanaAtual() {
  const h = hoje();
  return (D().semanas || []).find(s => s.inicio <= h && s.fim >= h)
    || [...(D().semanas || [])].sort((a, b) => b.inicio.localeCompare(a.inicio))[0];
}

function bonusPend() {
  let lista = [];
  try { lista = C.semanasBonus(D()).filter(x => !x.futuro); } catch { lista = []; }
  return { alertas: lista.filter(x => x.alerta), semLanc: lista.filter(x => !x.alerta && x.valor > 0 && !x.desp) };
}

function agentes() {
  const d = D(), h = hoje(), ymc = mesRef("caixa");
  const movs = d.movimentos || [];
  const ultMov = movs.map(m => m.data).filter(x => x && x <= h).sort().pop();
  const diasSem = ultMov ? Math.round((new Date(h) - new Date(ultMov)) / 86400000) : 99;
  const naoConf = movs.filter(m => m.data >= C.addDias(h, -30) && !m.conferido_em).length;
  const semAbertas = (d.semanas || []).filter(s => s.status === "aberta" && s.fim < h);
  const aRec = C.aReceberTotal(d);
  const sem = semanaAtual();
  const frSem = sem ? (d.fretes || []).filter(f => f.semana_id === sem.id) : [];
  const b = bonusPend();
  const pend = (d.pendencias || []).filter(p => p.status === "aguardando");
  const venc = (d.despesas || []).filter(x => x.status !== "pago" && x.vencimento && x.vencimento < h);
  const frota = C.alertas(d).filter(a => a.rota === "frota");
  return [
    { id: "lanc", nome: "Lançamentos", nivel: diasSem <= 2 ? "ok" : diasSem <= 5 ? "atencao" : "alto",
      st: ultMov ? `último em ${C.dataBR(ultMov)} · ${naoConf} sem conferência (30 dias)` : "sem lançamentos",
      fala: ultMov ? `O último lançamento é de ${C.dataBR(ultMov)}. Há ${naoConf} lançamentos dos últimos 30 dias sem conferência.` : "Não encontrei lançamentos." },
    { id: "lev", nome: "Levíssima", nivel: semAbertas.length ? "atencao" : "ok",
      st: `${C.brl0(aRec)} a receber · ${semAbertas.length} semana(s) sem fechamento`,
      fala: `A receber da Levíssima: ${C.brl(aRec)}. ${semAbertas.length ? semAbertas.length + " semana(s) já terminaram sem fechamento: " + semAbertas.map(s => s.codigo).join(", ") + "." : "Todas as semanas encerradas têm fechamento."}` },
    { id: "fretes", nome: "Fretes da semana", nivel: "ok",
      st: sem ? `${sem.codigo} · ${frSem.length} fretes · ${C.brl0(C.soma(frSem, f => f.valor))}` : "sem semana cadastrada",
      fala: sem ? `Semana ${sem.codigo}: ${frSem.length} fretes, total de ${C.brl(C.soma(frSem, f => f.valor))}.` : "Não há semana cadastrada." },
    { id: "bonus", nome: "Bônus de média", nivel: b.alertas.length ? "alto" : b.semLanc.length ? "atencao" : "ok",
      st: `${b.alertas.length} média(s) fora do normal · ${b.semLanc.length} sem lançamento`,
      fala: b.alertas.length || b.semLanc.length
        ? `Bônus: ${b.alertas.length} média(s) fora do normal${b.alertas.length ? " (" + b.alertas.slice(0, 3).map(x => x.m.nome + " " + C.dataBR(x.sabado)).join("; ") + ")" : ""} e ${b.semLanc.length} bônus ainda sem lançamento.`
        : "Bônus de média em dia, sem pendências." },
    { id: "contas", nome: "Contas a pagar", nivel: venc.length ? "alto" : "ok",
      st: `${venc.length} vencida(s) · ${C.brl0(C.soma(venc, x => x.valor))}`,
      fala: venc.length ? `Há ${venc.length} conta(s) vencida(s), somando ${C.brl(C.soma(venc, x => x.valor))}.` : "Nenhuma conta vencida." },
    { id: "frota", nome: "Frota", nivel: frota.some(a => a.nivel === "alto") ? "alto" : frota.some(a => a.nivel === "medio") ? "atencao" : "ok",
      st: `${frota.length} aviso(s) de documentos/manutenção`,
      fala: frota.length ? "Frota: " + frota.slice(0, 4).map(a => a.texto).join(". ") + "." : "Frota sem avisos." },
    { id: "pend", nome: "Pendências", nivel: pend.length ? "atencao" : "ok",
      st: `${pend.length} pergunta(s) aguardando você`,
      fala: pend.length ? `Você tem ${pend.length} pendência(s): ` + pend.slice(0, 3).map(p => p.pergunta).join(" | ") : "Nenhuma pendência aguardando resposta." },
    { id: "caixa", nome: "Holding / caixa", nivel: caixaMes(ymc).res < 0 ? "atencao" : "ok",
      st: `${nomeMes(ymc)}: resultado ${C.brl0(caixaMes(ymc).res)}`,
      fala: (() => { const c = caixaMes(ymc), ym = ymc; return `Em ${nomeMes(ym)}, todas as empresas: entradas de ${C.brl(c.ent)}, saídas de ${C.brl(c.sai)}, resultado de ${C.brl(c.res)}.`; })() },
  ];
}

// ---------------- desenho ----------------
function desenhar() {
  const ym = mesRef(), ymc = mesRef("caixa"), r = C.resumoMes(D(), ym), c = caixaMes(ymc);
  const mc = ymc === ym ? "" : " · " + nomeMes(ymc);
  $("mesRef").textContent = nomeMes(ym);
  const k = (rot, v, det = "", cls = "") => `<div class="kpi ${cls}"><div class="r">${esc(rot)}</div><div class="v">${esc(v)}</div><div class="d">${esc(det)}</div></div>`;
  $("kpis").innerHTML = [
    k("Faturamento fretes", C.brl0(r.fat), `${r.nFretes} fretes`),
    k("Margem logística", C.pct(r.margem), C.brl0(r.lucro), r.lucro < 0 ? "neg" : "pos"),
    k("Entradas (todas)", C.brl0(c.ent), `${c.n} lançamentos${mc}`),
    k("Saídas (todas)", C.brl0(c.sai), `resultado ${C.brl0(c.res)}${mc}`, c.res < 0 ? "neg" : ""),
    k("A receber Levíssima", C.brl0(r.aReceber)),
    k("Contas vencidas", C.brl0(r.vencidas), `próx. 7 dias: ${C.brl0(r.prox7)}`, r.vencidas > 0 ? "neg" : ""),
  ].join("");
  const al = C.alertas(D());
  $("alertas").innerHTML = al.length ? al.slice(0, 12).map(a => `<li class="${a.nivel}">${esc(a.texto)}</li>`).join("")
    : `<li class="vazio">Tudo em ordem. Nenhum alerta.</li>`;
  planeta.setAgentes(agentes());
  const mem = memoria();
  $("memCont").textContent = mem.length ? `(${mem.length})` : "";
  $("memoria").innerHTML = mem.length ? mem.slice(-5).reverse().map(m => `<li>${esc(m.texto)}<small>${C.dataBR(m.em)}</small></li>`).join("")
    : `<li class="vazio">Diga “Jarvis, aprenda que …” para me ensinar algo.</li>`;
  $("agentes").innerHTML = agentes().map(a => `<div class="agente ${a.nivel}" data-id="${a.id}"><span class="luz"></span>
    <span class="nome">${esc(a.nome)}</span><span class="st">${esc(a.st)}</span></div>`).join("");
  document.querySelectorAll(".agente").forEach(el => el.onclick = () => {
    const a = agentes().find(x => x.id === el.dataset.id); if (a) responder(a.fala, `Status: ${a.nome}`);
  });
}

// ---------------- conversa ----------------
function msg(texto, quem) {
  const el = document.createElement("div"); el.className = "msg " + quem; el.textContent = texto;
  $("conversa").appendChild(el); $("conversa").scrollTop = $("conversa").scrollHeight;
}
function responder(texto, pergunta) {
  if (pergunta) msg(pergunta, "u");
  estado("pensando");
  setTimeout(() => { msg(texto, "j"); if (!falar(texto)) estado("pronto"); }, pergunta ? 650 : 250);
}
const sem = s => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

function saudacao() {
  const h = new Date().getHours();
  return h < 12 ? "Bom dia" : h < 18 ? "Boa tarde" : "Boa noite";
}
function resumoGeral() {
  const ag = agentes(), probl = ag.filter(a => a.nivel !== "ok");
  const ym = mesRef(), r = C.resumoMes(D(), ym);
  return `${saudacao()}, André. ${nomeMes(ym)}: ${r.nFretes} fretes, faturamento de ${C.brl(r.fat)}. `
    + (probl.length ? `${probl.length} área(s) pedem atenção: ` + probl.map(a => a.nome).join(", ") + ". Toque num agente para detalhes."
      : "Todas as áreas estão em ordem.");
}

// ---------------- modo aprendizado: o que o André ensina fica no banco (notas_internas, só sócios) ----------------
const CHAVE_MEM = "jarvis_memoria";
function memoria() {
  try { return JSON.parse(D().notas_internas?.find(x => x.chave === CHAVE_MEM)?.texto || "[]"); } catch { return []; }
}
async function gravarMemoria(lista) {
  await db.salvarMuitos("notas_internas", [{ chave: CHAVE_MEM, texto: JSON.stringify(lista), atualizado_em: new Date().toISOString() }], "chave");
}
const palavras = t => sem(t).split(/[^a-z0-9]+/).filter(w => w.length > 3 && !["voce", "sobre", "quanto", "quando", "qual", "quais", "como", "para", "esta", "esse", "essa", "isso", "jarvis"].includes(w));
async function aprender(txt) {
  const fato = txt.trim().replace(/^que\s+/i, "");
  if (fato.length < 4) return "O que você quer que eu aprenda? Diga, por exemplo: “Jarvis, aprenda que o fechamento da Levíssima é na quinta”.";
  const lista = memoria(); lista.push({ em: hoje(), texto: fato });
  await gravarMemoria(lista);
  return `Aprendido. Vou lembrar que ${fato}`;
}
async function esquecer(txt) {
  const ws = palavras(txt), lista = memoria();
  const fica = lista.filter(m => !ws.length || !ws.every(w => sem(m.texto).includes(w)));
  if (fica.length === lista.length) return "Não encontrei nada parecido na minha memória.";
  await gravarMemoria(fica);
  return `Esqueci ${lista.length - fica.length} lembrança(s).`;
}
function lembrar(txt) { // fatos ensinados que combinam com a pergunta
  const ws = palavras(txt);
  if (!ws.length) return [];
  return memoria().map(m => ({ m, n: ws.filter(w => sem(m.texto).includes(w)).length })).filter(x => x.n > 0)
    .sort((a, b) => b.n - a.n).slice(0, 3).map(x => x.m.texto);
}

// Entende várias perguntas na mesma frase ("faturamento e bônus") e responde cada uma.
function interpretar(txt) {
  const t = sem(txt), ag = id => agentes().find(a => a.id === id).fala, ym = mesRef();
  if (/(abrir|abre) .*(app|sistema|gestao)/.test(t)) { setTimeout(() => location.href = "index.html", 1200); return "Abrindo o Gobbo Gestão."; }
  const ap = txt.match(/^\s*(?:jarvis[\s,]*)?(?:aprenda|aprende|memorize|guarde|anote|lembre-se|lembre|grave)\s+(?:que\s+|isso:?\s*)?(.*)$/i);
  if (ap) return aprender(ap[1]);
  const es = txt.match(/^\s*(?:jarvis[\s,]*)?(?:esqueca|esqueça|apague da memoria|apague da memória)\s+(?:que\s+)?(.*)$/i);
  if (es) return esquecer(es[1]);
  if (/(o que (voce )?(aprendeu|sabe|lembra)|sua memoria|memoria)/.test(t)) {
    const m = memoria();
    return m.length ? `Aprendi ${m.length} coisa(s) com você:\n` + m.slice(-8).map(x => "• " + x.texto).join("\n") : "Ainda não aprendi nada. Diga “Jarvis, aprenda que …” para me ensinar.";
  }
  const temas = [
    [/(alerta|aviso|problema)/, () => { const al = C.alertas(D()); return al.length ? `${al.length} alerta(s). ` + al.slice(0, 5).map(a => a.texto).join(". ") + "." : "Nenhum alerta no momento."; }],
    [/(frete|faturamento|faturou|margem|lucro)/, () => { const r = C.resumoMes(D(), ym);
      return `${nomeMes(ym)}: ${r.nFretes} fretes, faturamento de ${C.brl(r.fat)}, custo de ${C.brl(r.custo)}, resultado de ${C.brl(r.lucro)} (margem de ${C.pct(r.margem)}).`; }],
    [/(semana)/, () => ag("fretes")],
    [/(levissima|receber)/, () => ag("lev")],
    [/(bonus|media|consumo)/, () => ag("bonus")],
    [/(conta|pagar|vencid|boleto)/, () => ag("contas")],
    [/(pendenc|pergunta)/, () => ag("pend")],
    [/(frota|caminh|seguro|licenciamento|manutenc)/, () => ag("frota")],
    [/(lancamento|conferenc|conferid)/, () => ag("lanc")],
    [/(motorista)/, () => { const l = C.porMotorista(D(), ym).filter(x => x.n);
      return l.length ? `${nomeMes(ym)} por motorista: ` + l.map(x => `${x.m.nome}: ${x.n} fretes, ${C.brl(x.fat)}`).join("; ") + "." : "Sem fretes por motorista no mês."; }],
    [/(caixa|saldo|entrada|saida|holding|empresa)/, () => ag("caixa")],
  ];
  const resp = temas.filter(([re]) => re.test(t)).map(([, f]) => f());
  const lemb = lembrar(txt);
  if (lemb.length) resp.push("Pelo que você me ensinou: " + lemb.join(" | "));
  if (resp.length) return resp.join("\n\n");
  if (/(resumo|status|bom dia|boa tarde|boa noite|como esta|situacao|briefing|tudo bem)/.test(t)) return resumoGeral();
  if (/(obrigad|valeu)/.test(t)) return "Às ordens, André.";
  return "Ainda não sei isso. Você pode me ensinar: “Jarvis, aprenda que …”. Também respondo sobre: resumo, alertas, caixa, fretes, semana, Levíssima, contas, bônus, frota, motoristas e pendências. Na próxima fase vou conversar livremente e acionar os agentes.";
}

// ---------------- voz ----------------
function estado(e) {
  estadoAtual = e;
  planeta.setEstado(e);
  document.documentElement.style.setProperty("--cor-estado", COR_ESTADO[e] || COR_ESTADO.pronto);
  $("bMic").classList.toggle("on", e === "ouvindo");
  $("estado").textContent = { ouvindo: "ouvindo", falando: "falando", pensando: "pensando", pronto: sentinela ? "sentinela" : "pronto" }[e] || e;
  document.querySelectorAll("#chips [data-e]").forEach(c => c.classList.toggle("on", c.dataset.e === e));
}
// barras da onda sob o planeta (seguem o nível da voz)
let nivelOnda = 0;
const barras = Array.from({ length: 21 }, () => { const i = document.createElement("i"); $("onda").appendChild(i); return i; });
(function animarOnda() {
  const t = performance.now() / 1000;
  const base = estadoAtual === "falando" ? .55 : estadoAtual === "ouvindo" ? .2 + nivelOnda * 2 : estadoAtual === "pensando" ? .25 : .04;
  barras.forEach((b, i) => {
    const centro = 1 - Math.abs(i - 10) / 11;
    const h = 3 + 19 * Math.min(1, base * centro * (.55 + .45 * Math.abs(Math.sin(t * 7 + i * .9) * Math.cos(t * 3.1 + i * .4))));
    b.style.height = h.toFixed(1) + "px";
  });
  requestAnimationFrame(animarOnda);
})();

let vozPt = null;
function escolherVoz() {
  const vs = speechSynthesis.getVoices().filter(v => v.lang && v.lang.toLowerCase().startsWith("pt"));
  vozPt = vs.find(v => /br/i.test(v.lang) && /(luciana|felipe|google|daniel)/i.test(v.name)) || vs.find(v => /br/i.test(v.lang)) || vs[0] || null;
}
if ("speechSynthesis" in window) { escolherVoz(); speechSynthesis.onvoiceschanged = escolherVoz; }
function falar(texto) {
  if (!vozLigada || !("speechSynthesis" in window)) return false;
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(texto.replace(/R\$\s?/g, "").replace(/\s\|\s/g, ". "));
  u.lang = "pt-BR"; if (vozPt) u.voice = vozPt; u.rate = 1.05;
  u.onstart = () => estado("falando");
  u.onboundary = () => planeta.pulso(.6); // cada palavra dá um pulso no planeta
  u.onend = u.onerror = () => { estado("pronto"); retomarSentinela(); };
  pausarSentinela();
  speechSynthesis.speak(u);
  return true;
}

const Rec = window.SpeechRecognition || window.webkitSpeechRecognition;
const ehIOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
let rec = null, ouvindo = false, medidor = null;

async function ligarMedidor() {
  if (ehIOS || medidor || !navigator.mediaDevices?.getUserMedia) return;
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const ac = new (window.AudioContext || window.webkitAudioContext)();
    const an = ac.createAnalyser(); an.fftSize = 512;
    ac.createMediaStreamSource(stream).connect(an);
    const buf = new Uint8Array(an.fftSize);
    medidor = { stream, ac, timer: setInterval(() => {
      an.getByteTimeDomainData(buf);
      let soma = 0; for (const v of buf) soma += ((v - 128) / 128) ** 2;
      nivelOnda = Math.min(1, Math.sqrt(soma / buf.length) * 4); planeta.setMic(nivelOnda);
    }, 50) };
  } catch { medidor = null; }
}
function desligarMedidor() {
  if (!medidor) return;
  clearInterval(medidor.timer); medidor.stream.getTracks().forEach(t => t.stop()); medidor.ac.close();
  medidor = null; nivelOnda = 0; planeta.setMic(0);
}

function ouvir() {
  if (!Rec) return responder("Este navegador não tem reconhecimento de voz. Use o Safari ou o Chrome, ou digite a pergunta.");
  if (ouvindo) { rec.stop(); return; }
  if ("speechSynthesis" in window) speechSynthesis.cancel();
  pausarSentinela();
  rec = new Rec(); rec.lang = "pt-BR"; rec.interimResults = true; rec.maxAlternatives = 1;
  rec.onstart = () => { ouvindo = true; estado("ouvindo"); ligarMedidor(); };
  rec.onresult = e => {
    const r = e.results[e.results.length - 1]; $("texto").value = r[0].transcript;
    planeta.pulso(.3);
    if (r.isFinal) { desligarMedidor(); enviar(r[0].transcript); }
  };
  rec.onerror = e => { if (e.error === "not-allowed") responder("Preciso de permissão do microfone para ouvir você."); };
  rec.onend = () => { ouvindo = false; desligarMedidor(); if (estadoAtual === "ouvindo") { estado("pronto"); retomarSentinela(); } };
  rec.start();
}

// ---------------- modo sentinela: fica ouvindo e responde quando ouve "Jarvis" ----------------
let sentinela = false, recSent = null, sentPausada = false;
function iniciarSentinela() {
  if (!sentinela || sentPausada || recSent || !Rec) return;
  recSent = new Rec(); recSent.lang = "pt-BR"; recSent.continuous = true; recSent.interimResults = false;
  recSent.onresult = e => {
    const frase = e.results[e.results.length - 1][0].transcript;
    const m = sem(frase).match(/(?:jarvis|jarviz|jervis|djarvis)[\s,.!?]*(.*)$/);
    if (!m) return;
    planeta.pulso(1);
    if (m[1].trim().length > 2) enviar(m[1]);
    else { pausarSentinela(); responder("Pois não, André?"); setTimeout(() => { if (!ouvindo) ouvir(); }, 1600); }
  };
  recSent.onend = () => { recSent = null; if (sentinela && !sentPausada) setTimeout(iniciarSentinela, 400); };
  recSent.onerror = e => { if (e.error === "not-allowed") { alternarSentinela(false); responder("Preciso de permissão do microfone para o modo sentinela."); } };
  try { recSent.start(); } catch { recSent = null; }
}
function pausarSentinela() { sentPausada = true; if (recSent) { try { recSent.abort(); } catch { /* */ } recSent = null; } }
function retomarSentinela() { sentPausada = false; if (sentinela) setTimeout(iniciarSentinela, 500); }
function alternarSentinela(liga) {
  sentinela = liga;
  $("bSent").classList.toggle("off", !liga); $("chipSent").classList.toggle("on", liga);
  if (liga) { sentPausada = false; iniciarSentinela(); responder("Modo sentinela ativado. Diga “Jarvis” e a sua pergunta."); }
  else { pausarSentinela(); estado("pronto"); }
}

function enviar(txt) {
  txt = (txt || "").trim(); if (!txt) return;
  $("texto").value = "";
  Promise.resolve().then(() => interpretar(txt))
    .then(r => responder(r, txt))
    .catch(e => responder("Não consegui gravar agora (" + e.message + "). Tente de novo.", txt));
}

// ---------------- início ----------------
function relogio() {
  const d = new Date();
  $("hora").textContent = d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  $("data").textContent = d.toLocaleDateString("pt-BR", { weekday: "long", day: "2-digit", month: "long" });
}
function conexao(txt, cls) { const el = $("conexao"); el.textContent = txt; el.className = "pill " + (cls || ""); }
function telaAviso(html) { document.body.innerHTML = `<div class="aviso-tela">${html}</div>`; }

async function iniciar() {
  relogio(); setInterval(relogio, 15000);
  $("bVoz").classList.toggle("off", !vozLigada);
  $("bVoz").onclick = () => { vozLigada = !vozLigada; localStorage.setItem("jarvis_voz", vozLigada ? "1" : "0");
    $("bVoz").classList.toggle("off", !vozLigada); if (!vozLigada && "speechSynthesis" in window) speechSynthesis.cancel(); };
  $("bMic").onclick = ouvir;
  $("planeta").onclick = e => {
    const r = $("planeta").getBoundingClientRect();
    const id = planeta.agenteEm(e.clientX - r.left, e.clientY - r.top);
    const a = id && agentes().find(x => x.id === id);
    if (a) responder(a.fala, `Status: ${a.nome}`); else ouvir();
  };
  $("bSent").onclick = () => alternarSentinela(!sentinela);
  if (!Rec) $("bSent").style.display = "none";
  $("form").onsubmit = e => { e.preventDefault(); enviar($("texto").value); };
  $("atalhos").innerHTML = ["Resumo do dia", "O que você aprendeu?", "Alertas", "Caixa do mês", "Fretes do mês", "Levíssima", "Contas", "Bônus", "Motoristas"]
    .map(a => `<button type="button">${a}</button>`).join("");
  $("atalhos").querySelectorAll("button").forEach(b => b.onclick = () => enviar(b.textContent));

  let demo = false;
  try { demo = new URLSearchParams(location.search).has("demo") || localStorage.getItem("gobbo_modo") === "demo"; } catch { /* */ }
  try {
    if (demo) { await db.iniciarDemo(); conexao("demonstração", "aviso"); }
    else {
      if (!(await db.bancoPronto())) {
        if (db.abrirCopia()) conexao("sem rede · última cópia", "aviso");
        else return telaAviso("Sem conexão com o servidor. <a href=''>Tentar de novo</a>");
      } else {
        const s = await db.sessaoAtual();
        if (!s) return telaAviso("Entre no Gobbo Gestão primeiro e depois volte aqui.<br><br><a href='index.html'>Entrar</a>");
        const p = await db.meuPerfil();
        if (p?.papel !== "socio") return telaAviso("Acesso restrito aos sócios.");
        await db.iniciarSupabase(); conexao("online · tempo real", "ok");
      }
    }
  } catch (e) {
    if (db.abrirCopia()) conexao("servidor falhou · última cópia", "aviso");
    else return telaAviso("Não consegui carregar os dados (" + esc(e.message) + "). <a href=''>Tentar de novo</a>");
  }
  $("hud").classList.remove("carregando");
  desenhar();
  db.aoMudar(() => desenhar());
  msg(resumoGeral(), "j"); // fala só depois de um toque (o navegador bloqueia voz automática)
}
iniciar();

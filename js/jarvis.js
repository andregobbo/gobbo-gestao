// J.A.R.V.I.S. – prévia do painel central da Gobbo.
// Lê os mesmos dados do app (Supabase, com o login já feito neste aparelho). Nada de dados neste arquivo.
import * as db from "./db.js";
import * as C from "./calc.js";

const $ = id => document.getElementById(id);
const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const D = () => db.dados();
const hoje = () => C.hojeISO();
let vozLigada = localStorage.getItem("jarvis_voz") !== "0";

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
  msg(texto, "j"); falar(texto);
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

// Entende várias perguntas na mesma frase ("faturamento e bônus") e responde cada uma.
function interpretar(txt) {
  const t = sem(txt), ag = id => agentes().find(a => a.id === id).fala, ym = mesRef();
  if (/(abrir|abre) .*(app|sistema|gestao)/.test(t)) { setTimeout(() => location.href = "index.html", 1200); return "Abrindo o Gobbo Gestão."; }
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
  if (resp.length) return resp.join("\n\n");
  if (/(resumo|status|bom dia|boa tarde|boa noite|como esta|situacao|briefing|tudo bem)/.test(t)) return resumoGeral();
  if (/(obrigad|valeu)/.test(t)) return "Às ordens, André.";
  return "Nesta prévia eu respondo sobre: resumo, alertas, caixa, fretes, semana, Levíssima, contas, bônus, frota, motoristas e pendências. Na próxima fase vou conversar livremente e acionar os agentes.";
}

// ---------------- voz ----------------
function estado(e) {
  $("reator").classList.toggle("ouvindo", e === "ouvindo");
  $("reator").classList.toggle("falando", e === "falando");
  $("bMic").classList.toggle("on", e === "ouvindo");
  $("estado").textContent = { ouvindo: "ouvindo", falando: "falando", pronto: "pronto" }[e] || e;
}
let vozPt = null;
function escolherVoz() {
  const vs = speechSynthesis.getVoices().filter(v => v.lang && v.lang.toLowerCase().startsWith("pt"));
  vozPt = vs.find(v => /br/i.test(v.lang) && /(luciana|felipe|google|daniel)/i.test(v.name)) || vs.find(v => /br/i.test(v.lang)) || vs[0] || null;
}
if ("speechSynthesis" in window) { escolherVoz(); speechSynthesis.onvoiceschanged = escolherVoz; }
function falar(texto) {
  if (!vozLigada || !("speechSynthesis" in window)) return;
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(texto.replace(/R\$\s?/g, "").replace(/\s\|\s/g, ". "));
  u.lang = "pt-BR"; if (vozPt) u.voice = vozPt; u.rate = 1.05;
  u.onstart = () => estado("falando"); u.onend = u.onerror = () => estado("pronto");
  speechSynthesis.speak(u);
}

const Rec = window.SpeechRecognition || window.webkitSpeechRecognition;
let rec = null, ouvindo = false;
function ouvir() {
  if (!Rec) return responder("Este navegador não tem reconhecimento de voz. Use o Safari ou o Chrome, ou digite a pergunta.");
  if (ouvindo) { rec.stop(); return; }
  if ("speechSynthesis" in window) speechSynthesis.cancel();
  rec = new Rec(); rec.lang = "pt-BR"; rec.interimResults = true; rec.maxAlternatives = 1;
  rec.onstart = () => { ouvindo = true; estado("ouvindo"); };
  rec.onresult = e => {
    const r = e.results[e.results.length - 1]; $("texto").value = r[0].transcript;
    if (r.isFinal) enviar(r[0].transcript);
  };
  rec.onerror = e => { if (e.error === "not-allowed") responder("Preciso de permissão do microfone para ouvir você."); };
  rec.onend = () => { ouvindo = false; estado("pronto"); };
  rec.start();
}
function enviar(txt) {
  txt = (txt || "").trim(); if (!txt) return;
  $("texto").value = "";
  responder(interpretar(txt), txt);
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
  $("bMic").onclick = ouvir; $("reator").onclick = ouvir;
  $("form").onsubmit = e => { e.preventDefault(); enviar($("texto").value); };
  $("atalhos").innerHTML = ["Resumo do dia", "Alertas", "Caixa do mês", "Fretes do mês", "Levíssima", "Contas", "Bônus", "Motoristas"]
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

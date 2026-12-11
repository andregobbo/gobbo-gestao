// J.A.R.V.I.S. – prévia do painel central da Gobbo.
// Lê os mesmos dados do app (Supabase, com o login já feito neste aparelho). Nada de dados neste arquivo.
import * as db from "./db.js";
import * as C from "./calc.js";
import { criarPlaneta } from "./jarvis-planeta.js";
import * as trava from "./jarvis-trava.js";
import * as seg from "./jarvis-seguranca.js";
import * as avisos from "./jarvis-avisos.js";
import * as voz from "./jarvis-voz.js";
import * as trilha from "./jarvis-trilha.js";
import * as spotify from "./jarvis-spotify.js";
import * as yt from "./jarvis-youtube.js";
import * as vozid from "./jarvis-vozid.js";

const $ = id => document.getElementById(id);
const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const D = () => db.dados();
const hoje = () => C.hojeISO();
let vozLigada = localStorage.getItem("jarvis_voz") !== "0";
// som ligado (🔊) → responde falando e escrevendo; silenciado (🔇) → só por escrito
let porVoz = false;
const planeta = criarPlaneta($("planeta"));
const COR_ESTADO = { pronto: "#00e5ff", ouvindo: "#cdf0ff", pensando: "#5a96ff", falando: "#ffeec4", mudo: "#ff5468" };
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
const pctN = (a, b) => (b ? Math.max(0, Math.min(1, a / b)) : 1);
function saude() {
  const d = D(), h = hoje(), ym = mesRef(), r = C.resumoMes(d, ym);
  const movs = (d.movimentos || []).filter(m => m.data && m.data >= C.addDias(h, -30) && m.data <= h);
  const abertas = (d.despesas || []).filter(x => x.status !== "pago");
  const venc = abertas.filter(x => x.vencimento && x.vencimento < h);
  let bon = []; try { bon = C.semanasBonus(d).filter(x => !x.futuro).slice(0, 12); } catch { bon = []; }
  const sems = [...(d.semanas || [])].filter(s => s.fim < h).sort((a, b) => b.fim.localeCompare(a.fim)).slice(0, 4);
  const rec = sems.reduce((t, s) => { const i = C.semanaInfo(d, s); return [t[0] + Math.min(i.recebido, i.base), t[1] + i.base]; }, [0, 0]);
  const ag = agentes();
  return {
    conferencia: pctN(movs.filter(m => m.conferido_em).length, movs.length),
    agentesOk: pctN(ag.filter(a => a.nivel === "ok").length, ag.length), agOk: ag.filter(a => a.nivel === "ok").length, agN: ag.length,
    margem: Math.max(0, Math.min(1, r.margem)), margemReal: r.margem,
    contasEmDia: pctN(abertas.length - venc.length, abertas.length),
    bonus: pctN(bon.filter(x => !x.alerta && (x.valor === 0 || x.desp)).length, bon.length),
    levissima: pctN(rec[0], rec[1]),
  };
}
function gauge(rot, v, txt, cor) {
  const c = 2 * Math.PI * 26;
  return `<div class="gauge" title="${esc(rot)}"><svg viewBox="0 0 66 66"><circle class="fundo" cx="33" cy="33" r="26"/>
    <circle class="val" cx="33" cy="33" r="26" stroke="${cor}" stroke-dasharray="${c.toFixed(1)}" stroke-dashoffset="${(c * (1 - v)).toFixed(1)}"/>
    <text x="33" y="33">${esc(txt)}</text></svg><small>${esc(rot)}</small></div>`;
}
const corPct = v => (v >= .8 ? "#2ee6a6" : v >= .5 ? "#ffc24b" : "#ff5468");
function medirArco(id, v) {
  const el = $(id); if (!el) return;
  const L = el.getTotalLength(); el.style.strokeDasharray = L; el.style.strokeDashoffset = L * (1 - v);
}

function desenhar() {
  const ym = mesRef(), ymc = mesRef("caixa"), r = C.resumoMes(D(), ym), c = caixaMes(ymc), sd = saude();
  $("mesRef").textContent = nomeMes(ym); $("mesCx").textContent = nomeMes(ymc);
  const l = (rot, v, cls = "") => `<div class="linha ${cls}"><span class="r">${esc(rot)}</span><span class="v">${esc(v)}</span></div>`;
  const barra = (v, neg) => `<div class="barra ${neg ? "neg" : ""}"><i style="width:${Math.round(Math.max(0, Math.min(1, v)) * 100)}%"></i></div>`;
  $("wCaixa").innerHTML = l("Resultado", C.brl0(c.res), "grande " + (c.res < 0 ? "neg" : "pos"))
    + l("Entradas", C.brl0(c.ent)) + l("Saídas", C.brl0(c.sai)) + barra(c.ent ? c.sai / c.ent : 1, c.sai > c.ent);
  $("kpis").innerHTML = l("Faturamento", C.brl0(r.fat), "grande") + l("Fretes", String(r.nFretes))
    + l("Margem", C.pct(r.margem), r.lucro < 0 ? "neg" : "pos") + l("A receber Levíssima", C.brl0(r.aReceber));
  $("wContas").innerHTML = l("Vencidas", C.brl0(r.vencidas), r.vencidas > 0 ? "neg" : "pos") + l("Próx. 7 dias", C.brl0(r.prox7))
    + l("Total em aberto", C.brl0(r.aPagar));
  const al = C.alertas(D());
  $("nAl").textContent = al.length ? `(${al.length})` : "";
  $("alertas").innerHTML = al.length ? al.slice(0, 14).map(a => `<li class="${a.nivel}">${esc(a.texto)}</li>`).join("")
    : `<li class="vazio">Tudo em ordem. Nenhum alerta.</li>`;
  // medidores em volta do planeta
  $("gAg").textContent = `${sd.agOk}/${sd.agN}`; $("gConf").textContent = Math.round(sd.conferencia * 100) + "%";
  medirArco("arcoEsq", sd.agentesOk); medirArco("arcoDir", sd.conferencia);
  $("gauges").innerHTML = [
    gauge("Margem", sd.margem, C.pct(sd.margemReal).replace(",0", ""), corPct(sd.margem * 5)),
    gauge("Contas em dia", sd.contasEmDia, Math.round(sd.contasEmDia * 100) + "%", corPct(sd.contasEmDia)),
    gauge("Bônus ok", sd.bonus, Math.round(sd.bonus * 100) + "%", corPct(sd.bonus)),
    gauge("Levíssima paga", sd.levissima, Math.round(sd.levissima * 100) + "%", corPct(sd.levissima)),
  ].join("");
  planeta.setAgentes(agentes());
  const mem = memoria();
  $("memCont").textContent = mem.length ? `(${mem.length})` : "";
  $("memoria").innerHTML = mem.length ? mem.slice(-6).reverse().map(m => `<li>${esc(m.texto)}<small>${C.dataBR(m.em)}</small></li>`).join("")
    : `<li class="vazio">Diga “Jarvis, aprenda que …” para me ensinar algo.</li>`;
  $("agentes").innerHTML = agentes().map(a => `<div class="agente ${a.nivel}" data-id="${a.id}" title="${esc(a.st)}"><span class="luz"></span>
    <span class="nome">${esc(a.nome)}</span><span class="st">${esc(a.st)}</span></div>`).join("");
  document.querySelectorAll(".agente").forEach(el => el.onclick = () => {
    const a = agentes().find(x => x.id === el.dataset.id); if (a) responder(a.fala, `Status: ${a.nome}`);
  });
  desenharFila();
  desenharCalendario();
  desenharObjetivos();
  planeta.setHabilidades(habilidades());
  atualizarCerebro();
  const nf = pendentesFila().length; $("abaFila").textContent = nf ? `(${nf})` : "";
  subEstado();
}
// ---------------- calendário: vencimentos, fechamentos da Levíssima e bônus de sábado ----------------
function eventos() {
  const d = D(), out = [];
  (d.despesas || []).filter(x => x.status !== "pago" && x.vencimento).forEach(x =>
    out.push({ data: x.vencimento, texto: x.descricao || x.categoria || "Conta", valor: C.n(x.valor), tipo: "conta" }));
  (d.semanas || []).forEach(s => out.push({ data: s.fim, texto: `Fechamento Levíssima ${s.codigo}`, tipo: "semana", feito: s.status !== "aberta" }));
  return out;
}
function desenharCalendario() {
  const h = hoje(), [y, m] = h.split("-").map(Number);
  const ini = new Date(y, m - 1, 1), dias = new Date(y, m, 0).getDate(), pad = ini.getDay();
  const ev = eventos(), porDia = {};
  ev.forEach(e => { (porDia[e.data] = porDia[e.data] || []).push(e); });
  // sábados: bônus de média
  for (let dd = 1; dd <= dias; dd++) { const iso = `${y}-${String(m).padStart(2, "0")}-${String(dd).padStart(2, "0")}`;
    if (new Date(iso + "T12:00:00").getDay() === 6) (porDia[iso] = porDia[iso] || []).push({ data: iso, texto: "Bônus de média (14h)", tipo: "bonus" }); }
  let html = ["D", "S", "T", "Q", "Q", "S", "S"].map(x => `<span class="dsem">${x}</span>`).join("");
  for (let i = 0; i < pad; i++) html += `<span class="dia fora"></span>`;
  for (let dd = 1; dd <= dias; dd++) {
    const iso = `${y}-${String(m).padStart(2, "0")}-${String(dd).padStart(2, "0")}`, e = porDia[iso] || [];
    const contas = e.filter(x => x.tipo === "conta"), atras = iso < h && contas.length;
    html += `<span class="dia${iso === h ? " hoje" : ""}${e.length ? " ev" : ""}${atras ? " alto" : ""}" title="${esc(e.map(x => x.texto + (x.valor ? " " + C.brl(x.valor) : "")).join("\n"))}">${dd}</span>`;
  }
  $("wCal").innerHTML = html;
  $("calResumo").textContent = C.MESES[m - 1].toLowerCase();
  const prox = Object.values(porDia).flat().filter(e => e.data >= h && !e.feito).sort((a, b) => a.data.localeCompare(b.data)).slice(0, 4);
  $("calEventos").innerHTML = prox.length ? prox.map(e => `<li><b>${e.data.slice(8, 10)}/${e.data.slice(5, 7)}</b><span>${esc(e.texto)}</span><i>${e.valor ? C.brl0(e.valor) : ""}</i></li>`).join("")
    : `<li><span class="r">Sem compromissos nos próximos dias.</span></li>`;
}

// ---------------- objetivos do mês (meta de faturamento ensinável: "Jarvis, meta de faturamento é 120 mil") ----------------
function metas() { try { return JSON.parse(D().notas_internas?.find(x => x.chave === "jarvis_metas")?.texto || "{}"); } catch { return {}; } }
function metaFaturamento() {
  const m = metas(); if (m.faturamento) return { valor: m.faturamento, auto: false };
  const ym = mesRef(); const ant = [1, 2, 3].map(k => { const d = new Date(ym + "-15T12:00:00"); d.setMonth(d.getMonth() - k); return C.resumoMes(D(), d.toISOString().slice(0, 7)).fat; }).filter(v => v > 0);
  return { valor: ant.length ? ant.reduce((a, b) => a + b, 0) / ant.length : 0, auto: true };
}
async function definirMeta(txt) {
  const m = txt.replace(/\./g, "").replace(",", ".").match(/([\d.]+)\s*(mil|k)?/i);
  if (!m) return "Qual é o valor? Diga, por exemplo: “Jarvis, meta de faturamento é 120 mil”.";
  const v = parseFloat(m[1]) * (m[2] ? 1000 : 1);
  const atual = metas(); atual.faturamento = v;
  await db.salvarMuitos("notas_internas", [{ chave: "jarvis_metas", texto: JSON.stringify(atual), atualizado_em: new Date().toISOString() }], "chave");
  return `Meta de faturamento definida: ${C.brl(v)} por mês.`;
}
function desenharObjetivos() {
  const ym = mesRef(), r = C.resumoMes(D(), ym), sd = saude(), mf = metaFaturamento();
  const o = (nome, v, txt, det) => `<div class="obj"><div class="t"><span>${esc(nome)}</span><b>${esc(txt)}</b></div>
    <div class="barra ${v < .5 ? "neg" : ""}"><i style="width:${Math.round(Math.min(1, Math.max(0, v)) * 100)}%"></i></div>${det ? `<small>${esc(det)}</small>` : ""}</div>`;
  $("wObj").innerHTML = [
    mf.valor ? o("Faturamento", r.fat / mf.valor, Math.round(r.fat / mf.valor * 100) + "%", `${C.brl0(r.fat)} de ${C.brl0(mf.valor)}${mf.auto ? " (média 3 meses)" : ""}`) : "",
    o("Conferência dos lançamentos", sd.conferencia, Math.round(sd.conferencia * 100) + "%", "últimos 30 dias"),
    o("Contas em dia", sd.contasEmDia, Math.round(sd.contasEmDia * 100) + "%"),
    o("Levíssima recebida", sd.levissima, Math.round(sd.levissima * 100) + "%", "últimas 4 semanas"),
  ].join("");
}

// habilidades no arco do modo disco: agentes + comandos
const COMANDOS = ["Nova conversa", "Histórico de conversas", "Bom dia", "Checkup", "Notícias", "Clima", "Alertas", "Fila", "O que você aprendeu?", "Motoristas"];
function habilidades() {
  return [...agentes().map(a => ({ id: a.id, nome: a.nome, nivel: a.nivel })), ...COMANDOS.map(c => ({ id: "cmd:" + c, nome: c.replace("?", "") }))];
}

// ---------------- cérebro: rede de tudo o que o JARVIS sabe e faz (pedido do André, 08/12) ----------------
// Passar o mouse mostra o item e tudo ligado a ele; clicar executa (só age quando o André clica ou fala).
const acoesNo = {};
function grafoCerebro() {
  const nos = [{ id: "jarvis", nome: "JARVIS", centro: true, grupo: "núcleo", info: "Seu assistente. Passe o mouse para explorar; arraste para girar; role para aproximar.", acao: "falar comigo" }];
  const ligas = [];
  for (const k in acoesNo) delete acoesNo[k];
  acoesNo.jarvis = () => ouvir();
  const hub = (id, nome, info) => { nos.push({ id, nome, hub: true, grupo: "área", info }); ligas.push(["jarvis", id]); };
  const folha = (pai, id, nome, o = {}) => { nos.push({ id, nome, pai, grupo: o.grupo, info: o.info, nivel: o.nivel, acao: o.acao }); ligas.push([pai, id]); if (o.fn) acoesNo[id] = o.fn; };
  const pedir = t => () => enviar(t);
  // gestão da Gobbo: áreas com status
  hub("h:gestao", "Gestão Gobbo", "Áreas acompanhadas pelos agentes, com a situação de cada uma.");
  const ags = agentes();
  ags.forEach(a => folha("h:gestao", "ag:" + a.id, a.nome, { grupo: "área da gestão", info: a.st, nivel: a.nivel, acao: "ver o status",
    fn: () => { if (trava.emIntruso()) return; if (seg.emCoacao()) return responder(fachada("status")); trava.confirmarPedido("status de " + a.nome).then(ok => ok && responder(a.fala, `Status: ${a.nome}`)); } }));
  // equipe de agentes (conversa direta)
  if (equipe.length) {
    hub("h:equipe", "Equipe", "Especialistas que fazem a rotina de cada área e se reúnem todo dia.");
    equipe.forEach(a => folha("h:equipe", "eq:" + a.id, a.nome, { grupo: "agente", info: a.cargo, acao: "conversar direto com " + a.nome,
      fn: () => { definirAgente(a); msg(`Conversa direta com ${a.nome}, ${a.cargo}. Pode perguntar, André. Pra voltar, diga "volta pro Jarvis".`, "j"); } }));
  }
  // rotina do dia
  hub("h:dia", "Seu dia", "Bom dia, briefing, agenda, e-mails, clima e notícias.");
  [["Bom dia", "bom dia completo, com a música"], ["Briefing do dia", "o resumo preparado às 5h"], ["Agenda", "seus compromissos"], ["E-mails", "os importantes do Outlook"],
   ["Clima", "tempo agora e previsão"], ["Notícias", "as do dia"], ["Dólar", "cotação agora"], ["Palmeiras", "próximo jogo e notícia do clube"]]
    .forEach(([n, i]) => folha("h:dia", "dia:" + n, n, { grupo: "seu dia", info: i, acao: "pedir " + n.toLowerCase(), fn: pedir(n === "Briefing do dia" ? "briefing do dia" : n === "Palmeiras" ? "como está o Palmeiras?" : n === "Dólar" ? "cotação do dólar" : n) }));
  // música
  hub("h:musica", "Música", "Spotify da sua conta: é só pedir.");
  [["Solta o som", "suas curtidas"], ["Back in Black", "AC/DC, a do bom dia"], ["Pausa", "para a música"], ["Próxima", "pula a faixa"], ["Que música é essa?", "o que está tocando"]]
    .forEach(([n, i]) => folha("h:musica", "mu:" + n, n, { grupo: "música", info: i, acao: n.toLowerCase(), fn: pedir(n === "Back in Black" ? "toca Back in Black do AC/DC" : n) }));
  // memória (o que ele aprendeu) — ligada às áreas citadas
  const mem = memoria().slice(-14);
  if (mem.length) {
    hub("h:memoria", "Memória", `${memoria().length} lembrança(s) que você me ensinou.`);
    mem.forEach((m, i) => {
      const id = "mem:" + i, txt = String(m.texto || "");
      folha("h:memoria", id, txt.length > 34 ? txt.slice(0, 33) + "…" : txt, { grupo: `lembrança · ${m.em || ""}`, info: txt, acao: "ver inteira", fn: () => msg(txt, "j") });
      const w = sem(txt);
      ags.forEach(a => { if (sem(a.nome).split(/\s+/).some(p => p.length > 3 && w.includes(p))) ligas.push([id, "ag:" + a.id]); });
    });
  }
  // conversa de agora: cada assunto vira um ponto, ligado à área que ele cita (09/12, "conversa vira mapa mental")
  const falas = hist.filter(h => h.role === "user").slice(-8);
  if (falas.length) {
    hub("h:conversa", "Conversa de agora", `${falas.length} assunto(s) desta conversa.`);
    falas.forEach((h, i) => {
      const id = "cv:" + i, txt = String(h.content || "").replace(/^\s*jarvis[\s,]*/i, "");
      folha("h:conversa", id, txt.length > 34 ? txt.slice(0, 33) + "…" : txt, { grupo: "assunto da conversa", info: txt, acao: "retomar esse assunto", fn: pedir(txt) });
      const w = sem(txt);
      ags.forEach(a => { if (sem(a.nome).split(/\s+/).some(p => p.length > 3 && w.includes(p))) ligas.push([id, "ag:" + a.id]); });
      if (i) ligas.push(["cv:" + (i - 1), id]);
    });
  }
  // fila de tarefas do Claude
  const fila = pendentesFila();
  hub("h:fila", "Tarefas", fila.length ? `${fila.length} na fila do Claude.` : "Fila vazia.");
  fila.slice(0, 10).forEach((x, i) => folha("h:fila", "fila:" + i, String(x.texto || "").slice(0, 34), { grupo: `tarefa · ${x.status === "nova" ? "aguardando" : "em andamento"}`, info: x.texto, acao: "ver a fila", fn: pedir("minhas tarefas") }));
  folha("h:fila", "fila:nova", "Nova tarefa", { grupo: "tarefa", info: "Diga: “Jarvis, tarefa: …”", acao: "ditar uma tarefa", fn: () => ouvir() });
  // comandos e sistema
  hub("h:sistema", "Sistema", "Checkup, alertas, avisos, conversas e segurança.");
  [["Checkup", "varredura de todas as áreas"], ["Alertas", "o que pede atenção"], ["Meus avisos", "avisos guardados"], ["Nova conversa", "começa do zero"],
   ["Histórico de conversas", "onde ficam as conversas"], ["O que você aprendeu?", "tudo da memória"], ["Status do sistema", "rotinas, Mac e backup"]]
    .forEach(([n, i]) => folha("h:sistema", "sis:" + n, n.replace("?", ""), { grupo: "sistema", info: i, acao: n.toLowerCase().replace("?", ""), fn: pedir(n) }));
  // ligações entre assuntos
  ligas.push(["dia:Bom dia", "mu:Back in Black"], ["dia:Bom dia", "dia:Clima"], ["dia:Bom dia", "dia:Notícias"], ["dia:Bom dia", "dia:Palmeiras"], ["dia:Briefing do dia", "dia:Agenda"],
    ["dia:Briefing do dia", "dia:E-mails"], ["sis:Alertas", "h:gestao"], ["sis:Checkup", "h:gestao"], ["sis:O que você aprendeu?", "h:memoria"], ["sis:Meus avisos", "h:fila"]);
  if (equipe.length) ligas.push(["h:equipe", "h:gestao"]);
  const ids = new Set(nos.map(n => n.id));
  return { nos, ligas: ligas.filter(([a, b]) => ids.has(a) && ids.has(b)) };
}
let grafoAss = "";
function atualizarCerebro() {
  const g = grafoCerebro(), ass = JSON.stringify(g.nos.map(n => [n.id, n.info, n.nivel]));
  if (ass !== grafoAss) { grafoAss = ass; planeta.setGrafo(g); }
}

let perguntasHoje = 0;
function subEstado() {
  const sd = saude();
  $("subEstado").textContent = `${perguntasHoje} pergunta(s) · ${memoria().length} lembrança(s) · ${sd.agOk}/${sd.agN} agentes ok`;
  metricas();
}
// Painel de status (11/12, ideia de "command center" adaptada): Claude do Mac, voz, fila, propostas esperando OK e
// tempo de resposta de hoje. Toque em cada item leva ao lugar certo.
let propostasAguardando = null, propostasEm = 0;
async function contarPropostas() {
  if (db.getModo() !== "supabase" || Date.now() - propostasEm < 60000) return;
  propostasEm = Date.now();
  try { const cli = await db.supabase(); const { count } = await cli.from("agentes_propostas").select("id", { count: "exact", head: true }).eq("status", "aguardando"); propostasAguardando = count ?? null; metricas(); } catch { /* */ }
}
function respostaHoje() {
  try {
    const l = JSON.parse(D().notas_internas?.find(x => x.chave === "jarvis_latencias")?.texto || "[]");
    const h = new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10); // dia de Brasília
    const v = l.filter(x => String(x.em).startsWith(h) && x.resp).map(x => x.resp).sort((a, b) => a - b);
    return v.length ? v[Math.floor(v.length / 2)] / 1000 : null;
  } catch { return null; }
}
function metricas() {
  const el = $("metricas"); if (!el) return;
  contarPropostas();
  const fila = pendentesFila().length, rs = respostaHoje();
  const itens = [
    { k: "CLAUDE", v: ponteViva ? (estadoAtual === "pensando" ? "PENSANDO" : "ONLINE") : "RESERVA", c: ponteViva ? "ok" : "alerta", t: ponteViva ? "Claude do Mac conectado" : "Mac dormindo: respondo pela reserva", a: () => enviar("checkup") },
    { k: "VOZ", v: vozid.cadastrada() ? "RECONHECE" : "CADASTRAR", c: vozid.cadastrada() ? "ok" : "alerta", t: vozid.cadastrada() ? "sua voz está cadastrada neste aparelho" : "toque para cadastrar sua voz", a: () => vozid.cadastrada() ? enviar("você reconhece minha voz") : enviar("cadastrar minha voz") },
    { k: "FILA", v: String(fila), c: fila ? "info" : "ok", t: "tarefas na fila do Claude", a: () => enviar("minhas tarefas") },
    { k: "SEU OK", v: propostasAguardando == null ? "–" : String(propostasAguardando), c: propostasAguardando ? "alerta" : "ok", t: "propostas dos agentes esperando sua decisão", a: () => { location.href = "agentes.html"; } },
    { k: "RESPOSTA", v: rs == null ? "–" : rs.toFixed(1).replace(".", ",") + " s", c: rs == null ? "info" : rs <= 8 ? "ok" : rs <= 13 ? "info" : "alerta", t: "tempo médio de resposta hoje (do fim da sua fala até a 1ª palavra)", a: null },
  ];
  el.innerHTML = itens.map((x, i) => `<button type="button" class="met ${x.c}" data-i="${i}" title="${esc(x.t)}"><span>${x.k}</span><b>${esc(x.v)}</b></button>`).join("");
  el.querySelectorAll(".met").forEach(b => { const x = itens[+b.dataset.i]; if (x.a) b.onclick = x.a; else b.disabled = true; });
}
setInterval(() => { if (!document.hidden) metricas(); }, 30000);

// briefing: cartão que abre no topo do planeta (como no início do dia)
function briefing() {
  const ag = agentes(), probl = ag.filter(a => a.nivel !== "ok"), al = C.alertas(D()).filter(a => a.nivel === "alto");
  $("bHora").textContent = new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  $("bTitulo").textContent = probl.length ? `${saudacao()}, André. ${probl.length} área(s) pedem atenção` : `${saudacao()}, André. O dia está em ordem`;
  const itens = [...probl.slice(0, 4).map(a => `${a.nome}: ${a.st}`), ...al.slice(0, 2).map(a => a.texto)];
  $("bItens").innerHTML = (itens.length ? itens : ["Nenhuma pendência importante agora."]).map(t => `<li>${esc(t)}</li>`).join("");
  $("briefing").hidden = false;
  clearTimeout(briefing.t); briefing.t = setTimeout(() => { $("briefing").hidden = true; }, 15000); // some sozinho e libera o globo
}

// checkup: varredura de todas as áreas, como um diagnóstico do sistema
function checkup() {
  const ag = agentes(), ok = ag.filter(a => a.nivel === "ok"), aten = ag.filter(a => a.nivel !== "ok");
  const sd = saude();
  return `Checkup completo: ${ag.length} áreas verificadas, ${ok.length} em ordem e ${aten.length} com atenção.\n`
    + aten.map(a => `• ${a.nome}: ${a.st}`).join("\n")
    + `\nConferência dos lançamentos (30 dias): ${Math.round(sd.conferencia * 100)}%. Contas em dia: ${Math.round(sd.contasEmDia * 100)}%.`;
}

// ---------------- conversa ----------------
function abrirAba(nome) {
  document.querySelectorAll(".abas button").forEach(b => b.classList.toggle("on", b.dataset.aba === nome));
  document.querySelectorAll(".aba").forEach(a => a.classList.toggle("on", a.dataset.aba === nome));
  document.body.dataset.aba = nome; // no iPhone a aba "Painel" mostra clima, calendário, objetivos, alertas e notícias
}
// ---- cada conversa é separada: a tela zera quando ela termina, e o registro fica no Claude do Mac ----
const CONVERSA_PARADA_MS = 3 * 60 * 1000; // 3 min sem falar nada = a conversa terminou
const novaConv = () => ({ id: crypto.randomUUID(), inicio: new Date().toISOString(), ultima: Date.now(), msgs: [] });
let conv = novaConv(), timerSalvar = null;
const temPergunta = () => conv.msgs.some(m => m.quem === "u");
// A conversa fica registrada só no Claude do Mac (o JARVIS é o entreposto): o app não guarda nada dela no banco.
function salvarConversa() { /* nada a guardar aqui */ }
// Conversando: no celular a caixa de conversa sobe para o topo (principal) e o planeta encolhe; ao encerrar, volta.
function emConversa() {
  const h = document.documentElement;
  if (h.classList.contains("conversando")) return;
  h.classList.add("conversando"); $("briefing").hidden = true;
  if (matchMedia("(max-width: 1100px)").matches) window.scrollTo({ top: 0, behavior: "smooth" });
}
/** Avisa a ponte que a conversa terminou: ela abre a conversa no aplicativo Claude do Mac. */
async function fimNoClaude(id) {
  try {
    const cli = await db.supabase();
    await cli.from("jarvis_perguntas").insert({ aparelho: trava.aparelho(), pergunta: "#fim", conversa: id, historico: [], contexto: "", profundo: false });
  } catch { /* sem rede: a conversa continua guardada no Claude do Mac */ }
}
let perguntaDoCerebro = false; // o Claude terminou perguntando algo: a próxima fala vai para ele
function encerrarConversa(aviso = true) {
  clearTimeout(timerSalvar);
  document.documentElement.classList.remove("conversando");
  const tinha = temPergunta();
  if (tinha) salvarConversa(true);
  if (conv.noClaude) fimNoClaude(conv.id); // a conversa vai para o aplicativo Claude (conversas recentes)
  conv = novaConv(); perguntaDoCerebro = false; hist.length = 0; escutarDepois = false; aguardandoMais = false;
  if (agenteAtivo && !new URLSearchParams(location.search).get("agente")) definirAgente(null, false);
  $("conversa").innerHTML = "";
  legenda(""); // tela limpa (09/12): a caixa fecha e fica só o 💬 lá em cima e o cérebro no meio para abrir outra
}
/** 💬 no topo: abre uma caixa de conversa nova (se havia uma aberta, ela é encerrada antes). */
function novaConversaTopo() {
  if (document.documentElement.classList.contains("conversando")) encerrarConversa(false);
  emConversa(); abrirAba("conversa");
  const el = document.createElement("div"); el.className = "msg sis"; el.textContent = "Nova conversa. Fale (toque no cérebro ou no microfone) ou digite.";
  $("conversa").appendChild(el);
  const i = document.querySelector("#form input, #form textarea"); if (i && !matchMedia("(pointer: coarse)").matches) i.focus();
}
const semMd = t => String(t || "").replace(/\[([^\]]+)\]\((https?:[^)]+)\)/g, "$1").replace(/\*\*([^*]+)\*\*/g, "$1");
function msg(texto, quem, voz = false) {
  texto = semMd(texto);
  if (quem === "u" || quem === "j") emConversa();
  if (!document.querySelector('.abas [data-aba="conversa"]').classList.contains("on")) abrirAba("conversa");
  $("conversa").querySelector(".msg.sis")?.remove();
  $("conversa").querySelector(".msg.ao-vivo")?.remove();
  const el = document.createElement("div"); el.className = "msg " + quem + (voz ? " voz" : ""); el.textContent = (voz && quem === "u" ? "🎙 " : "") + texto;
  if (quem === "j" && texto.trim()) { const b = document.createElement("button"); b.type = "button"; b.className = "ouvir-msg"; b.title = "Ouvir esta resposta"; b.textContent = "🔊";
    b.onclick = e => { e.stopPropagation(); ouvirResposta(texto); }; el.appendChild(b); }
  if (quem === "u" || quem === "j") { // rodapé estilo WhatsApp (09/12): hora + certinhos
    const pe = document.createElement("span"); pe.className = "pe";
    pe.innerHTML = `<time>${new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}</time><i class="tk"></i>`;
    el.appendChild(pe); marcarMsg(el, quem === "j" ? "lida" : "relogio");
  }
  $("conversa").appendChild(el); $("conversa").scrollTop = $("conversa").scrollHeight;
  if (quem === "j" && painelPendente) { desenharPainel(painelPendente); painelPendente = null; }
  conv.msgs.push({ quem, texto, voz: !!voz, em: new Date().toISOString() }); conv.ultima = Date.now();
  clearTimeout(timerSalvar); timerSalvar = setTimeout(() => salvarConversa(), 1500);
  return el;
}
// Certinhos (09/12, como no WhatsApp): 🕓 ainda no aparelho · ✓ enviada (chegou no servidor) · ✓✓ o JARVIS recebeu
// (o Mac pegou a pergunta) · ✓✓ azul respondida. Sem internet fica no 🕓 até a conexão voltar.
const TICKS = { relogio: "🕓", enviada: "✓", recebida: "✓✓", lida: "✓✓" };
const ORDEM_TK = ["relogio", "enviada", "recebida", "lida"];
const TITULO_TK = { relogio: "aguardando envio", enviada: "enviada", recebida: "o JARVIS recebeu", lida: "respondida" };
let bolhaAtual = null; // { el, txt, offline }
function marcarMsg(el, st) {
  if (!el) return; const atual = el.dataset.st;
  if (atual && ORDEM_TK.indexOf(st) <= ORDEM_TK.indexOf(atual)) return; // nunca volta para trás
  el.dataset.st = st; const tk = el.querySelector(".tk"); if (tk) { tk.textContent = TICKS[st]; tk.className = "tk " + st; tk.title = TITULO_TK[st]; }
}
const marcarAtual = st => { if (bolhaAtual && !bolhaAtual.offline) marcarMsg(bolhaAtual.el, st); };
/** Mostra a pergunta na hora em que ele manda (antes só aparecia junto com a resposta). */
function mostrarPergunta(txt) { bolhaAtual = { el: msg(txt, "u", porVoz), txt, offline: false }; if (navigator.onLine && db.getModo() !== "supabase") marcarMsg(bolhaAtual.el, "enviada"); }
/** Mostra a fala sendo transcrita ao vivo, antes de enviar. */
function falaAoVivo(texto) {
  emConversa();
  let el = $("conversa").querySelector(".msg.ao-vivo");
  if (!el) { el = document.createElement("div"); el.className = "msg u voz ao-vivo"; $("conversa").appendChild(el); }
  el.textContent = "🎙 " + texto + " …"; $("conversa").scrollTop = $("conversa").scrollHeight;
}
async function historicoConversas() {
  return "André, as conversas ficam registradas no aplicativo Claude do Mac, nas conversas recentes, na pasta jarvis-conversas. Lá você vê cada uma completa e pode até continuar por lá.";
}
// Mac dormindo: botão que abre o Claude (app do iPhone ou site) já com a pergunta, para responder na hora.
let linkClaude = "";
function botaoClaude(pergunta) {
  const a = document.createElement("a");
  a.className = "btn-claude"; a.target = "_blank"; a.rel = "noopener";
  a.href = "https://claude.ai/new?q=" + encodeURIComponent(pergunta);
  a.textContent = "Encaminhar ao Claude do iPhone ↗";
  $("conversa").appendChild(a); $("conversa").scrollTop = $("conversa").scrollHeight;
}
function responder(texto, pergunta) {
  const jaMostrada = pergunta && bolhaAtual && bolhaAtual.txt === pergunta && bolhaAtual.el.isConnected;
  if (jaMostrada) { if (!bolhaAtual.offline) marcarMsg(bolhaAtual.el, "lida"); bolhaAtual = null; }
  else if (pergunta) msg(pergunta, "u", porVoz);
  estado("pensando");
  // com o som ligado (🔊) o JARVIS sempre responde falando, mesmo se a pergunta foi pelo ditado do teclado
  const lk = linkClaude; linkClaude = "";
  setTimeout(() => { msg(texto, "j", porVoz); if (lk) botaoClaude(lk); if (!(porVoz || vozLigada) || !falar(texto)) estado("pronto"); if (encerrarDepois) { encerrarDepois = false; fecharAoTerminar(); } }, pergunta && !jaMostrada ? 650 : 250);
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
function memoriaTudo() {
  try { return JSON.parse(D().notas_internas?.find(x => x.chave === CHAVE_MEM)?.texto || "[]"); } catch { return []; }
}
// Memória com linha do tempo (09/12, ideia vista nos assistentes "JARVIS" mais completos): quando o André ensina algo
// que atualiza um fato antigo ("meu carro agora é…"), o antigo não some: fica guardado como "valia até tal dia".
const memoria = () => memoriaTudo().filter(m => !m.ate);
async function gravarMemoria(lista) {
  await db.salvarMuitos("notas_internas", [{ chave: CHAVE_MEM, texto: JSON.stringify(lista), atualizado_em: new Date().toISOString() }], "chave");
}
const palavras = t => sem(t).split(/[^a-z0-9]+/).filter(w => w.length > 3 && !["voce", "sobre", "quanto", "quando", "qual", "quais", "como", "para", "esta", "esse", "essa", "isso", "jarvis"].includes(w));
async function aprender(txt) {
  const fato = txt.trim().replace(/^que\s+/i, "");
  if (fato.length < 4) return "O que você quer que eu aprenda? Diga, por exemplo: “Jarvis, aprenda que o fechamento da Levíssima é na quinta”.";
  const lista = memoriaTudo(), wn = palavras(fato);
  // mesmo assunto: a maioria das palavras importantes em comum com um fato ainda válido → o novo substitui o antigo
  const velho = lista.filter(m => !m.ate).map(m => { const wv = palavras(m.texto), c = wn.filter(w => wv.includes(w)).length;
    return { m, c, f: c / Math.max(1, Math.min(wn.length, wv.length)) }; }).filter(x => x.c >= 2 && x.f >= 0.6).sort((a, b) => b.f - a.f)[0];
  if (velho && sem(velho.m.texto) === sem(fato)) return "Isso eu já sabia, André. Tá guardado.";
  if (velho) { velho.m.ate = hoje(); velho.m.trocado_por = fato; }
  lista.push({ em: hoje(), texto: fato });
  await gravarMemoria(lista);
  return velho ? `Atualizado, André. Antes eu sabia que ${velho.m.texto}; agora fica: ${fato}. O antigo guardei no histórico.` : `Aprendido. Vou lembrar que ${fato}`;
}
// ---------------- caderno de estilo: respostas que o André marcou como "é assim que eu gosto" ----------------
// Ficam em notas_internas (jarvis_estilo_exemplos). A ponte manda os exemplos parecidos com cada assunto para o Claude
// seguir o mesmo jeito, e a conversa "J.A.R.V.I.S. – desenvolvimento" usa a lista para afinar o JARVIS.
const CHAVE_ESTILO = "jarvis_estilo_exemplos";
const RE_ESTILO = /(gostei (dessa|desta|disso|da sua|dessa sua|muito dessa) (resposta|forma|jeito)|gostei (desse|deste) (jeito|estilo)|(guard|salv|grav|anot)[ae]r? (esse|este|essa|esta|o|a) (estilo|jeito|resposta|conversa)|adicion[ae]r? (essa|esta|a) (conversa|resposta)|jarvis desenvolvimento|caderno de estilo|responda sempre (assim|desse jeito)|e assim que eu gosto|e desse jeito que eu gosto)/;
// Correção: "Jarvis, gostaria que você tivesse respondido assim…" → guarda a pergunta, a resposta e como ele queria,
// e o Claude refaz na hora do jeito pedido. As correções valem mais que os exemplos nas próximas conversas.
const RE_CORRECAO = /(gostaria que (voce )?(tivesse )?(respondido|falado|respondesse|falasse|dito)|queria que (voce )?(tivesse )?(respondido|falado|respondesse|falasse|dito)|deveria ter (respondido|falado|dito)|era (pra|para) (voce )?(ter )?(respondido|falado|dito)|da proxima vez,? (responda|fale|me responda|diga)|nao gostei (dessa|desta|da|dessa sua) (resposta|forma|jeito)|nao gostei (do|desse|deste) jeito|prefiro que (voce )?(responda|fale)|nao e (assim|desse jeito) que eu (quero|gosto)|corrig(e|ir|indo) (sua|essa|a) resposta)/;
async function guardarCorrecao(txt) {
  let i = hist.length - 1;
  while (i >= 1 && (hist[i].role !== "assistant" || RE_ESTILO.test(sem(hist[i - 1].content || "")) || RE_CORRECAO.test(sem(hist[i - 1].content || "")))) i--;
  if (i < 1 || hist[i].role !== "assistant") return "André, nesta conversa ainda não tenho resposta minha pra corrigir. Pergunta algo e, se não curtir, me fala: gostaria que você tivesse respondido assim, assim.";
  let resposta = String(hist[i].content).trim();
  for (const f of FECHOS) if (resposta.endsWith(f)) resposta = resposta.slice(0, -f.length).trim();
  const lista = exemplosEstilo();
  lista.push({ tipo: "correcao", em: new Date().toISOString(), pergunta: String(hist[i - 1].content).slice(0, 600), resposta: resposta.slice(0, 2500), como_queria: txt.trim().slice(0, 800) });
  await db.salvarMuitos("notas_internas", [{ chave: CHAVE_ESTILO, texto: JSON.stringify(lista.slice(-80)), atualizado_em: new Date().toISOString() }], "chave");
  const ok = umDe(["Anotado, André! Ajuste registrado no meu caderno.", "Entendido, parceiro. Correção anotada, não repito o erro.", "Fechado! Já guardei como você quer."]);
  if (db.getModo() === "supabase" && await verPonte()) {
    const r = await cerebro(`O André corrigiu sua última resposta. Pergunta dele: "${String(hist[i - 1].content).slice(0, 600)}". O que ele disse sobre como queria: "${txt.trim()}". ` +
      "Refaça AGORA a resposta exatamente do jeito que ele pediu (mesmo assunto, no jeitão JARVIS), sem pedir desculpas longas e sem explicar a correção; no máximo uma tirada curta de que entendeu.");
    if (r && !/^André, (o Mac|detectei|não consegui)/.test(r)) return ok + " Refazendo do seu jeito:\n\n" + r;
  }
  return ok + " Daqui pra frente eu respondo desse jeito.";
}
function exemplosEstilo() {
  try { return JSON.parse(D().notas_internas?.find(x => x.chave === CHAVE_ESTILO)?.texto || "[]"); } catch { return []; }
}
async function guardarEstilo(txt) {
  // a última troca de verdade (pula as confirmações do próprio caderno)
  let i = hist.length - 1;
  while (i >= 1 && (hist[i].role !== "assistant" || RE_ESTILO.test(sem(hist[i - 1].content || "")) || RE_CORRECAO.test(sem(hist[i - 1].content || "")))) i--;
  if (i < 1 || hist[i].role !== "assistant") return "André, nesta conversa ainda não tenho uma resposta minha pra guardar. Manda uma pergunta e, se curtir, é só falar: gostei dessa, guarda o estilo.";
  let resposta = String(hist[i].content).trim();
  for (const f of FECHOS) if (resposta.endsWith(f)) resposta = resposta.slice(0, -f.length).trim(); // tira o "mais alguma coisa?" do app
  const lista = exemplosEstilo();
  if (lista.some(x => x.resposta === resposta.slice(0, 2500))) return "Essa já está no meu caderno de estilo, André. Tô ligado no jeito!";
  lista.push({ em: new Date().toISOString(), pergunta: String(hist[i - 1].content).slice(0, 600), resposta: resposta.slice(0, 2500), comentario: txt.trim().slice(0, 300) });
  await db.salvarMuitos("notas_internas", [{ chave: CHAVE_ESTILO, texto: JSON.stringify(lista.slice(-80)), atualizado_em: new Date().toISOString() }], "chave");
  return umDe([
    "Anotado, André! Essa foi pro meu caderno de estilo. Quando o assunto for parecido, já sei o jeito que você curte.",
    "Fechado! Guardei essa conversa como referência. Vou seguindo nessa pegada.",
    "Boa! Essa entrou pra coleção das que você aprovou. Daqui pra frente, nesse tipo de assunto, é assim que eu respondo.",
  ]);
}
async function esquecer(txt) {
  const ws = palavras(txt), lista = memoriaTudo();
  const fica = lista.filter(m => m.ate || !ws.length || !ws.every(w => sem(m.texto).includes(w)));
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

// ---------------- clima (Open-Meteo: só recebe a localização, nenhum dado da empresa) ----------------
const TEMPO = { 0: "céu limpo", 1: "poucas nuvens", 2: "parcialmente nublado", 3: "nublado", 45: "neblina", 48: "neblina", 51: "garoa", 53: "garoa", 55: "garoa forte",
  61: "chuva fraca", 63: "chuva", 65: "chuva forte", 80: "pancadas de chuva", 81: "pancadas de chuva", 82: "temporal", 95: "trovoadas", 96: "pancadas fortes com trovoadas", 99: "pancadas fortes com trovoadas" }; // o código de granizo do Open-Meteo não é confiável no Brasil (08/12)
let clima = null, climaAqui = null; // clima = Americana-SP (casa); climaAqui = onde o André está, quando estiver longe
const CASA = { lat: -22.7392, lon: -47.3311, nome: "Americana" };
const LONGE_KM = 25;
function pegarPosicao() {
  return new Promise(ok => {
    if (!navigator.geolocation) return ok(null);
    navigator.geolocation.getCurrentPosition(p => ok({ lat: p.coords.latitude, lon: p.coords.longitude }), () => ok(null), { timeout: 8000, maximumAge: 10 * 60 * 1000 });
  });
}
function km(a, b) {
  const r = x => x * Math.PI / 180, R = 6371, dLat = r(b.lat - a.lat), dLon = r(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
async function nomeDoLugar(p) {
  try {
    const j = await (await fetch(`https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${p.lat.toFixed(3)}&longitude=${p.lon.toFixed(3)}&localityLanguage=pt`)).json();
    const cid = (j.city && !/^Regi[aã]o/i.test(j.city) ? j.city : j.locality) || j.city || "", uf = (j.principalSubdivisionCode || "").replace(/^BR-/, "");
    return cid ? cid + (uf && j.countryCode === "BR" ? " – " + uf : j.countryName && j.countryCode !== "BR" ? ", " + j.countryName : "") : "onde você está";
  } catch { return "onde você está"; }
}
// Previsão de outros dias (08/12: "dia 11 de dezembro vai chover?" ficava sem resposta): Open-Meteo, 16 dias, Americana.
let ultimaPrevisaoEm = 0;
const DIAS_SEM = ["domingo", "segunda", "terca", "quarta", "quinta", "sexta", "sabado"];
const NOME_DIA = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];
function pedidoPrevisaoDia(t) {
  if (!/(chov|chuva|tempo|previs|temperatura|calor|frio|clima|\bsol\b|garoa|tempestade|esfri|esquent)/.test(t)) return null;
  if (/(tempo de viagem|quanto tempo|tempo pra chegar|tempo ate|faz tempo|tempo livre|tempo de entrega)/.test(t)) return null;
  const base = new Date(); base.setHours(12, 0, 0, 0);
  const mais = n => { const d = new Date(base); d.setDate(d.getDate() + n); return d; };
  if (/depois de amanha/.test(t)) return [mais(2)];
  if (/\bamanha\b/.test(t)) return [mais(1)];
  if (/(fim de semana|final de semana|fds)/.test(t)) { const ate = (6 - base.getDay() + 7) % 7 || 7; return base.getDay() === 6 ? [mais(0), mais(1)] : base.getDay() === 0 ? [mais(0)] : [mais(ate), mais(ate + 1)]; }
  if (/(essa semana|esta semana|proximos dias|semana que vem|proxima semana)/.test(t)) { const ini = /(semana que vem|proxima semana)/.test(t) ? (8 - base.getDay()) % 7 || 7 : 1; return [0, 1, 2, 3, 4].map(i => mais(ini + i)); }
  const md = t.match(/\bdia (\d{1,2})\b/);
  if (md) { const n = +md[1]; if (n < 1 || n > 31) return null; const d = new Date(base); if (n < d.getDate()) d.setMonth(d.getMonth() + 1); d.setDate(n); return [d]; }
  const ds = DIAS_SEM.findIndex(x => new RegExp("\\b" + x + "(-feira)?\\b").test(t));
  if (ds >= 0) return [mais((ds - base.getDay() + 7) % 7 || 7)];
  return null;
}
async function previsaoDosDias(dias) {
  const loc = CASA;
  const u = `https://api.open-meteo.com/v1/forecast?latitude=${loc.lat}&longitude=${loc.lon}&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max,precipitation_sum,weather_code&timezone=America%2FSao_Paulo&forecast_days=16`;
  const j = await (await fetch(u)).json(), d = j.daily;
  const iso = x => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`;
  const linhas = dias.map(x => {
    const i = d.time.indexOf(iso(x)), nome = `${NOME_DIA[x.getDay()]}, ${String(x.getDate()).padStart(2, "0")}/${String(x.getMonth() + 1).padStart(2, "0")}`;
    if (i < 0) return `${nome}: ainda está longe demais, a previsão confiável vai até 16 dias.`;
    const ch = d.precipitation_probability_max[i] ?? 0, mm = d.precipitation_sum[i] ?? 0;
    return `${nome}: ${TEMPO[d.weather_code[i]] || "tempo variável"}, máxima de ${Math.round(d.temperature_2m_max[i])} e mínima de ${Math.round(d.temperature_2m_min[i])} graus, `
      + (ch >= 60 ? `chance alta de chuva (${ch}%${mm >= 1 ? `, uns ${Math.round(mm)} mm` : ""})` : ch >= 30 ? `chance média de chuva (${ch}%)` : `pouca chance de chuva (${ch}%)`);
  });
  return `Previsão pra Americana (Open-Meteo):\n` + linhas.join("\n");
}
async function previsao(loc) {
  // clima completo (Open-Meteo, gratuito, sem chave): sensação, janela de chuva hora a hora, UV, rajadas, nascer e pôr do sol
  const u = `https://api.open-meteo.com/v1/forecast?latitude=${loc.lat.toFixed(2)}&longitude=${loc.lon.toFixed(2)}`
    + `&current=temperature_2m,apparent_temperature,weather_code,wind_speed_10m,relative_humidity_2m`
    + `&hourly=precipitation_probability,temperature_2m&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max,precipitation_sum,weather_code,uv_index_max,wind_gusts_10m_max,sunrise,sunset`
    + `&timezone=auto&forecast_days=1`;
  const j = await (await fetch(u)).json();
  const d = j.daily || {}, hr = j.hourly || {};
  // janela de chuva: horas de hoje (a partir de agora) com chance >= 50%
  const agoraH = new Date().getHours(), horasChuva = [];
  (hr.time || []).forEach((t, i) => { const hh = +t.slice(11, 13); if (hh >= agoraH && (hr.precipitation_probability?.[i] ?? 0) >= 50) horasChuva.push(hh); });
  return { local: loc.nome, temp: Math.round(j.current.temperature_2m), sens: Math.round(j.current.apparent_temperature ?? j.current.temperature_2m),
    cod: j.current.weather_code, vento: Math.round(j.current.wind_speed_10m), umid: j.current.relative_humidity_2m,
    max: Math.round(d.temperature_2m_max[0]), min: Math.round(d.temperature_2m_min[0]), chuva: d.precipitation_probability_max[0], codDia: d.weather_code[0],
    mm: d.precipitation_sum?.[0] ?? 0, uv: Math.round(d.uv_index_max?.[0] ?? 0), rajada: Math.round(d.wind_gusts_10m_max?.[0] ?? 0),
    nasce: (d.sunrise?.[0] || "").slice(11, 16), poe: (d.sunset?.[0] || "").slice(11, 16),
    janela: horasChuva.length ? [horasChuva[0], horasChuva[horasChuva.length - 1] + 1] : null };
}
// toque de mordomo: o que o clima pede hoje (guarda-chuva, protetor, agasalho, água)
function dicaClima(c) {
  const d = [];
  if (c.janela) d.push(`leva o guarda-chuva: chuva mais provável entre ${c.janela[0]}h e ${c.janela[1]}h`);
  else if (c.chuva >= 40) d.push("deixa um guarda-chuva no carro, só por garantia");
  if (c.uv >= 8) d.push(`índice UV ${c.uv}, bem alto: protetor solar e óculos`);
  if (c.min <= 14) d.push("começa friozinho, vale um agasalho");
  if (c.max >= 32) d.push("calor forte, capricha na água");
  if (c.rajada >= 50) d.push(`rajadas de até ${c.rajada} km/h, atenção na estrada com carga alta`);
  return d.length ? " " + d.slice(0, 2).join("; ").replace(/^./, x => x.toUpperCase()) + "." : "";
}
/** Sempre Americana-SP; se a localização do aparelho estiver a mais de 25 km, também o clima de onde o André está. */
async function carregarClima(pedirPosicao = false) {
  const [casa, pos] = await Promise.all([previsao(CASA), pedirPosicao || localStorage.getItem("jarvis_posicao_ok") ? pegarPosicao() : null]);
  clima = casa; climaAqui = null;
  if (pos) {
    localStorage.setItem("jarvis_posicao_ok", "1");
    if (km(CASA, pos) > LONGE_KM) { const nome = await nomeDoLugar(pos); climaAqui = await previsao({ ...pos, nome }); }
  }
  const quadro = c => `<span class="temp">${c.temp}°</span><span class="det"><b>${esc(TEMPO[c.cod] || "—")}</b>
    <span>máx ${c.max}° · mín ${c.min}°</span><span>chuva ${c.chuva}%${c.janela ? ` (${c.janela[0]}h–${c.janela[1]}h)` : ""} · vento ${c.vento} km/h</span><span>UV ${c.uv} · sol ${c.nasce}–${c.poe}</span></span>`;
  $("climaLocal").textContent = climaAqui ? climaAqui.local : "Americana – SP";
  $("wClima").innerHTML = climaAqui ? quadro(climaAqui) + `<span class="det" style="opacity:.75">Americana: ${clima.temp}° · ${esc(TEMPO[clima.cod] || "")}</span>` : quadro(clima);
  return clima;
}
const fala1 = c => `${c.temp} graus agora${Math.abs((c.sens ?? c.temp) - c.temp) >= 3 ? `, sensação de ${c.sens}` : ""}, ${TEMPO[c.cod] || ""}; máxima de ${c.max} e mínima de ${c.min}, com ${c.chuva}% de chance de chuva`;
const falaClima = c => !c ? "Não consegui obter o clima agora, André."
  : climaAqui ? `Em Americana: ${fala1(clima)}. E em ${climaAqui.local}, onde você está agora: ${fala1(climaAqui)}.${dicaClima(climaAqui)}`
  : `Em Americana: ${fala1(c)}.${dicaClima(c)}`;

// ---------------- Apple Saúde (Atalho do iPhone → função jarvis-saude → notas_internas 'jarvis_corpo') ----------------
// O token é gerado AQUI no aparelho; o servidor só guarda o hash. Aparece uma única vez, na tela do André, para colar no Atalho.
const URL_SAUDE = "https://uafyxzseyyevvdwnctfm.supabase.co/functions/v1/jarvis-saude";
const RE_LIGAR_SAUDE = /(ligar|conectar|configurar|ativar|integrar|vincular).{0,15}(apple )?(saude|health)\b/;
const RE_CORPO = /\b(como (eu )?dormi|meu sono|quanto (eu )?dormi|meus passos|quantos passos|minha saude|meus dados de saude|batimentos?)\b/;
async function ligarSaude() {
  if (db.getModo() !== "supabase") return "André, o Apple Saúde só conecta com o login real.";
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  const token = btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const hash = [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token)))].map(b => b.toString(16).padStart(2, "0")).join("");
  const cli = await db.supabase();
  const { data, error } = await cli.rpc("jarvis_definir_token_saude", { hash });
  if (error || data !== "ok") return "André, não consegui preparar a ligação com o Apple Saúde agora (" + (error?.message || data) + ").";
  await new Promise(res => {
    const el = document.createElement("div"); el.className = "cofre";
    el.innerHTML = `<div class="cofre-box" style="max-height:88vh;overflow:auto"><div class="cofre-tit">◈ Ligar o Apple Saúde ao JARVIS</div>
      <div class="cofre-sub">No iPhone, app <b>Atalhos</b> → <b>Automação</b> → <b>+</b> → <b>Hora do Dia</b>: <b>04:50</b>, <b>Diariamente</b>, <b>Executar Imediatamente</b>. Depois adicione estas ações:<br><br>
      <b>1. Sono:</b> “Buscar Amostras de Saúde” → Tipo <b>Análise do Sono</b>, Data de Início <b>está nos últimos 1 dia</b>, Valor <b>não é Em Cama</b> e <b>não é Acordado</b>. Em seguida “Obter Detalhes das Amostras de Saúde” → <b>Duração</b>, e “Calcular Estatísticas” → <b>Soma</b>. Renomeie a variável para <b>Sono</b>.<br>
      <b>2. Passos:</b> “Buscar Amostras de Saúde” → Tipo <b>Passos</b>, Data de Início <b>está ontem</b>; “Calcular Estatísticas” → <b>Soma</b>. Variável <b>Passos</b>.<br>
      <b>3. Coração:</b> “Buscar Amostras de Saúde” → Tipo <b>Frequência Cardíaca em Repouso</b>, ordenar pela <b>mais recente</b>, Limite <b>1</b>. Variável <b>FC</b>.<br>
      <b>4. Enviar:</b> “Obter Conteúdo do URL” → URL abaixo, Método <b>POST</b>, Cabeçalho <b>x-jarvis-saude</b> = o token abaixo, Corpo <b>JSON</b> com <b>sono</b> = Sono, <b>passos</b> = Passos, <b>fc_repouso</b> = FC.<br><br>
      Na primeira vez o iPhone pede para permitir o acesso à Saúde: toque em Permitir.</div>
      <div class="cofre-sub"><b>URL</b></div><input readonly value="${URL_SAUDE}">
      <div class="cofre-sub"><b>Token pessoal</b> (só aparece agora; não compartilhe)</div><input readonly class="tk" value="${token}">
      <div class="cofre-acoes"><button type="button" class="trava-link cp-url">copiar URL</button><button type="button" class="trava-link cp-tk">copiar token</button><button type="button" class="trava-btn ok">Pronto</button></div></div>`;
    document.body.appendChild(el);
    const copiar = (v, b) => navigator.clipboard?.writeText(v).then(() => { b.textContent = "copiado ✓"; }).catch(() => {});
    el.querySelector(".cp-url").onclick = e => copiar(URL_SAUDE, e.target);
    el.querySelector(".cp-tk").onclick = e => copiar(token, e.target);
    el.querySelector(".ok").onclick = () => { el.querySelector(".tk").value = ""; el.remove(); res(); };
  });
  return "Fechado, André! Quando o Atalho rodar, eu passo a cuidar do seu sono, dos passos e do coração no bom dia. Se um dia quiser trocar o token, é só pedir “ligar Apple Saúde” de novo.";
}
async function dadosCorpo() {
  try {
    const cli = await db.supabase();
    const { data } = await Promise.race([cli.from("notas_internas").select("texto").eq("chave", "jarvis_corpo").maybeSingle(), new Promise(r => setTimeout(() => r({}), 2000))]);
    return JSON.parse(data?.texto || "[]");
  } catch { return []; }
}
const hm = h => { const t = Math.round(h * 60); return `${Math.floor(t / 60)}h${String(t % 60).padStart(2, "0")}`; };
// toque de mordomo sobre o corpo: sono, passos e coração, comparando com a média da semana
async function falaCorpo(completo = false) {
  const l = await dadosCorpo(), d = l.find(x => x.data === hoje());
  if (!d) return completo ? "Ainda não recebi seus dados do Apple Saúde hoje, André. Se ainda não ligou, diga “ligar Apple Saúde” que eu te mostro o passo a passo." : "";
  const sem7 = l.filter(x => x.data !== d.data).slice(-7), media = k => { const v = sem7.map(x => x[k]).filter(x => x != null); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
  const f = [];
  if (d.sono_h != null) f.push(`você dormiu ${hm(d.sono_h)}` + (d.sono_h < 6 ? ", pouco; hoje vale pegar leve no café da tarde e tentar deitar mais cedo" : d.sono_h >= 7.5 ? ", noite de rei" : ""));
  if (d.passos != null) { const m = media("passos"); f.push(`ontem foram ${d.passos.toLocaleString("pt-BR")} passos` + (m && d.passos < m * 0.7 ? `, abaixo da sua média de ${Math.round(m).toLocaleString("pt-BR")}; que tal uma caminhada curta hoje?` : d.passos >= 10000 ? ", meta batida com folga" : "")); }
  if (d.fc_repouso != null && completo) { const m = media("fc_repouso"); f.push(`coração em repouso a ${d.fc_repouso} batimentos` + (m && d.fc_repouso > m + 6 ? `, um pouco acima do seu normal (${Math.round(m)}); pode ser cansaço, fica de olho` : "")); }
  return f.length ? "No seu corpo: " + f.join("; ") + "." : "";
}

// Spotify: play de verdade pela API oficial (conectar uma vez; tocar, pausar, pular, volume, o que está tocando) em js/jarvis-spotify.js

// ---------------- notícias do setor (função jarvis-bomdia no Supabase: busca manchetes públicas) ----------------
let noticias = null;
async function carregarNoticias() {
  try {
    const cli = await db.supabase();
    const { data, error } = await cli.functions.invoke("jarvis-bomdia");
    if (error) throw error;
    noticias = data.temas || [];
  } catch { noticias = []; }
  const itens = noticias.flatMap(t => t.itens.slice(0, 2).map(i => ({ ...i, tema: t.tema })));
  $("wNoticias").innerHTML = itens.length ? itens.slice(0, 8).map(i => `<li><small>${esc(i.tema)} · ${esc(i.fonte)}</small><a href="${esc(i.link)}" target="_blank" rel="noopener">${esc(i.titulo)}</a></li>`).join("")
    : `<li class="r">Não consegui buscar as notícias agora.</li>`;
  return noticias;
}

// e-mails e agenda do Outlook: resumidos pela rotina do Claude no Mac em notas_internas "jarvis_emails" (só sócios leem)
function caixaEmail() { try { return JSON.parse(D().notas_internas?.find(x => x.chave === "jarvis_emails")?.texto || "null"); } catch { return null; } }
function falaEmails(curto = false) {
  const cx = caixaEmail();
  if (!cx) return curto ? "" : "Ainda não recebi o resumo dos seus e-mails, André. A rotina do Claude no Mac atualiza isso todo dia.";
  const imp = cx.importantes || [], ag = (cx.agenda || []).filter(e => (e.quando || "").slice(0, 10) >= hoje());
  const quando = new Date(cx.em).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
  if (curto) return [imp.length ? `E-mails: ${imp.length} importante(s), ${imp.slice(0, 2).map(e => e.assunto + " (" + e.de + ")").join("; ")}.` : "",
    ag.length ? `Agenda: ${ag.slice(0, 3).map(e => e.titulo + " " + e.quando.slice(11, 16)).join("; ")}.` : ""].filter(Boolean).join(" ");
  return (imp.length ? `E-mails importantes (resumo de ${quando}):\n` + imp.slice(0, 6).map(e => `• ${e.assunto}, de ${e.de}: ${e.resumo}${e.acao ? " → " + e.acao : ""}`).join("\n") : `Nenhum e-mail importante no resumo de ${quando}.`)
    + (cx.organizados ? `\n${cx.organizados}` : "")
    + (ag.length ? `\n\nAgenda:\n` + ag.slice(0, 6).map(e => `• ${e.quando.replace("T", " ").slice(0, 16)}: ${e.titulo}`).join("\n") : "");
}

const periodo = () => { const h = new Date().getHours(); return h < 12 ? "manha" : h < 18 ? "tarde" : "noite"; };
const AJUDA = "O que manda?";
// Ciclo de conversa (como o JARVIS do filme): chamou → "Pois não, André. Em que posso ajudar?" → diálogo →
// toda resposta termina perguntando se precisa de mais alguma coisa → "não, obrigado" → despedida e a caixa zera.
// Tom (pedido do André, 07/12/2026, vídeo de referência): parceiro e amigo, descontraído e bem-humorado, rápido,
// sempre servindo e organizando o dia dele. Trata por "André" (nunca "senhor").
const FECHOS = ["Mais alguma coisa, André, ou posso voltar a me aperfeiçoar aqui?", "Quer que eu veja mais alguma coisa, André?",
  "Algo mais, parceiro, ou fechamos por aqui?"];
const DESPEDIDAS = ["Fechado, André. Tô por aqui, é só chamar.", "Beleza, André. Conversa salva no Claude. Qualquer coisa, me chama.",
  "Tranquilo, André. Vou ficar aqui me aperfeiçoando enquanto isso."];
// a piada do vídeo: se ele sai enquanto o JARVIS ainda falava
const FALANDO_SOZINHO = ["Tudo bem, André… me deixou falando sozinho mais uma vez.", "Tá bom, André. Falando sozinho de novo… já tô acostumado."];
let interrompidoEm = 0;
let aguardandoMais = false, nFecho = 0;
const umDe = l => l[Math.floor(Math.random() * l.length)];
function fecho(r) {
  if (encerrarDepois || !r) { aguardandoMais = false; return r; }
  aguardandoMais = true;
  if (/\?\s*$/.test(r)) { if (perguntaDoCerebro) aguardandoMais = false; return r; } // já termina perguntando (ex.: "Em que posso ajudar?")
  return r + "\n\n" + FECHOS[nFecho++ % FECHOS.length];
}
async function bomDia(completo = true) {
  const [c, n] = await Promise.all([carregarClima(true).catch(() => clima), noticias || carregarNoticias()]);
  const pegar = (tema, q = 2) => (n.find(t => t.tema === tema)?.itens || []).slice(0, q).map(i => i.titulo.replace(/[.!]+$/, ""));
  const manchetes = completo
    ? [...pegar("Transporte e logística"), ...pegar("Diesel e combustíveis"), ...pegar("Economia", 1), ...pegar("Mundo", 1)]
    : [...pegar("Transporte e logística", 1), ...pegar("Diesel e combustíveis", 1), ...pegar("Economia", 1)];
  briefing();
  const ag = agentes(), probl = ag.filter(a => a.nivel !== "ok");
  const h = hoje(), prox = eventos().filter(e => e.data >= h && e.data <= C.addDias(h, 1) && !e.feito);
  const partes = [`${saudacao()}, André.`, falaClima(c)];
  if (manchetes.length) partes.push((completo ? "Principais notícias para o seu negócio:\n" : "Atualização das notícias:\n") + manchetes.map(t => "• " + t + ".").join("\n"));
  if (prox.length) partes.push(`Para hoje e amanhã: ` + prox.slice(0, 4).map(e => e.texto + (e.valor ? " – " + C.brl(e.valor) : "")).join("; ") + ".");
  const em = falaEmails(true); if (em) partes.push(em);
  const mf = metaFaturamento(), fatMes = C.resumoMes(D(), mesRef()).fat;
  if (mf.valor > 0) partes.push(fatMes >= mf.valor ? `Meta de faturamento do mês batida: ${C.brl(fatMes)}.` : `Faturamento do mês: ${C.brl(fatMes)}, ${Math.round(fatMes / mf.valor * 100)}% da meta; faltam ${C.brl(mf.valor - fatMes)}.`);
  partes.push(probl.length ? `Na gestão, ${probl.length} área(s) pedem atenção: ${probl.map(a => a.nome).join(", ")}.` : "Na gestão, todas as áreas estão em ordem.");
  if (pendentesFila().length) partes.push(`Há ${pendentesFila().length} tarefa(s) na fila do Claude.`);
  partes.push(AJUDA);
  const basico = partes.join("\n\n");
  // Com o Claude do Mac ligado, o briefing é montado por ele: pesquisa as notícias do dia da região e do setor
  // e entrega como o JARVIS do filme. Sem a ponte (ou se falhar), fica o briefing local acima.
  if (completo && db.getModo() === "supabase" && await verPonte()) {
    const pedido = `BRIEFING DO DIA. Monte o briefing de ${saudacao().toLowerCase()} do André, como o J.A.R.V.I.S. do Homem de Ferro: elegante, natural e objetivo, até 18 frases, sem markdown.
Ordem: 1) comece exatamente com "${saudacao()}, André." e o clima de hoje em Americana (dados abaixo; se ele estiver em outra cidade, cite as duas); 2) pesquise na internet as notícias de HOJE (ou das últimas 24 horas) que importam para ele: região (Americana, Santa Bárbara d'Oeste, Nova Odessa, Sumaré, Campinas e RMC), setor dele (transporte rodoviário de cargas, logística, diesel e combustíveis, pedágios e rodovias paulistas, ANTT, frete) e economia (dólar, Selic, inflação); escolha até 6, uma frase cada, citando a fonte; 3) agenda, compromissos e e-mails importantes; 4) situação da gestão: faturamento e meta, áreas que pedem atenção, contas a vencer, tarefas na fila; 5) termine exatamente com "Em que posso ser útil?".
Dados do painel para usar:\n${basico}`;
    const r = await perguntarPonte(pedido, { historico: [], contexto: contextoGestao(), profundo: false }).catch(() => null);
    if (r && r.length > 80) return /\?\s*$/.test(r) ? r : r + "\n\n" + AJUDA;
  }
  return basico;
}
// Primeira saudação do dia vale para os dois aparelhos (iPhone e Mac): a data fica em notas_internas "jarvis_saudacao_dia".
async function primeiraDoDia() {
  const h = hoje();
  if (localStorage.getItem("jarvis_saudacao_dia") === h) return false;
  localStorage.setItem("jarvis_saudacao_dia", h);
  if (db.getModo() !== "supabase") return true;
  try {
    const cli = await db.supabase();
    const { data } = await cli.from("notas_internas").select("texto").eq("chave", "jarvis_saudacao_dia").maybeSingle();
    if (data?.texto === h) return false; // já foi dada no outro aparelho
    await db.salvarMuitos("notas_internas", [{ chave: "jarvis_saudacao_dia", texto: h, atualizado_em: new Date().toISOString() }], "chave");
  } catch { /* sem rede: vale o controle do aparelho */ }
  return true;
}
// Saudação do dia: só a previsão do tempo de Americana e, se ele estiver em outra cidade, também a de onde está.
async function climaDoDia() {
  const novo = carregarClima(true).catch(() => clima);
  const c = clima || await Promise.race([novo, new Promise(r => setTimeout(() => r(clima), 2500))]);
  briefing();
  return `${saudacao()}, André. ${falaClima(c)}\n\n${AJUDA}`;
}
// Bom dia de parceiro (pedido do André, 07/12/2026): a rotina da madrugada do Claude deixa pronto em notas_internas
// "jarvis_briefing_dia" as notícias (até 3, a última leve), a agenda, os e-mails importantes e os lembretes; aqui só
// juntamos com o clima ao vivo, então a resposta sai na hora. Sem o briefing do dia, fica o clima + agenda + e-mails.
async function briefingDoDia() {
  let txt = D().notas_internas?.find(x => x.chave === "jarvis_briefing_dia")?.texto || "";
  if (db.getModo() === "supabase") try {
    const cli = await db.supabase();
    const { data } = await Promise.race([cli.from("notas_internas").select("texto").eq("chave", "jarvis_briefing_dia").maybeSingle(),
      new Promise(r => setTimeout(() => r({}), 2000))]);
    if (data?.texto) txt = data.texto;
  } catch { /* fica o que já estava carregado */ }
  try { const b = JSON.parse(txt || "null"); return b && b.data === hoje() ? b : null; } catch { return null; }
}
// cotação do dólar ao vivo (fonte pública gratuita, sem chave); sem rede, usa a do briefing da madrugada
async function dolarAgora() {
  try {
    const r = await Promise.race([fetch("https://economia.awesomeapi.com.br/json/last/USD-BRL"), new Promise((_, n) => setTimeout(() => n(new Error("lento")), 2500))]);
    const d = (await r.json()).USDBRL, v = +d.bid, p = +d.pctChange;
    if (!(v > 0)) return null;
    const val = v.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const pct = Math.abs(p).toLocaleString("pt-BR", { maximumFractionDigits: 2 });
    return `No câmbio, o dólar está em ${val} reais${Math.abs(p) < 0.05 ? ", praticamente estável" : `, ${p > 0 ? "em alta" : "em queda"} de ${pct}%`}.`;
  } catch { return null; }
}
async function bomDiaParceiro() {
  trilhaBomDia(); // abertura SÓ no bom dia e no briefing: Back in Black, do AC/DC, no Spotify (sem Spotify, fala sem música)
  const novo = carregarClima(true).catch(() => clima);
  const [c, b, usd] = await Promise.all([clima ? Promise.resolve(clima) : Promise.race([novo, new Promise(r => setTimeout(() => r(clima), 2500))]), briefingDoDia(), dolarAgora()]);
  briefing();
  const abre = b?.abertura || (periodo() === "manha" ? "Tudo pronto por aqui pra começar o dia." : "Bom te ver por aqui.");
  const fc = falaClima(c);
  const corpo = await falaCorpo().catch(() => "");
  const partes = [`${saudacao()}, André! ${abre}`, "Vamos lá fora. " + fc];
  if (corpo) partes.push(corpo);
  const lista = (l, n) => (Array.isArray(l) ? l : []).slice(0, n);
  const nots = lista(b?.noticias, 3);
  const dolar = usd || b?.dolar || "";
  if (nots.length) {
    // o dólar entra antes da última notícia (que é a leve, para fechar)
    const falas = nots.map(x => x.fala + (x.fonte ? ` (${x.fonte})` : ""));
    if (dolar) falas.splice(Math.max(falas.length - 1, 1), 0, dolar);
    partes.push("Agora as notícias. " + falas.map((f, i) => (i === falas.length - 1 && falas.length > 2 ? "E por último: " + f.replace(/^e\s+/i, "").replace(/^./, x => x.toLowerCase()) : f)).join(" "));
  } else if (dolar) partes.push(dolar);
  const ag = lista(b?.agenda_hoje, 5);
  if (ag.length) partes.push("Na sua agenda de hoje: " + ag.map(e => (e.hora ? e.hora + ", " : "") + e.titulo).join("; ") + ".");
  else if (b) partes.push("Sua agenda de hoje está livre.");
  const em = lista(b?.emails, 3);
  if (em.length) partes.push(`Nos e-mails, ${em.length === 1 ? "tem um que merece atenção" : `tem ${em.length} que merecem atenção`}: ` + em.map(e => `${e.assunto}, de ${e.de}${e.acao ? " (" + e.acao + ")" : ""}`).join("; ") + ".");
  else if (!b) { const e2 = falaEmails(true); if (e2) partes.push(e2); }
  const lb = lista(b?.lembretes, 3);
  if (lb.length) partes.push("E já te lembrando: " + lb.map(l => `${l.quando}, ${l.titulo}`).join("; ") + ".");
  // a gestão da Gobbo só entra se o André perguntar (pedido de 07/12: responder só o que ele pediu)
  // fecho palmeirense: próximo jogo e a notícia do clube (pesquisados na rotina das 5h)
  const pal = typeof b?.palmeiras === "string" ? b.palmeiras : b?.palmeiras?.fala;
  if (pal) partes.push("E pro palmeirense aqui: " + pal.replace(/^e pro palmeirense aqui:?\s*/i, ""));
  partes.push(b?.fecho || "Bora organizar o dia? O que manda primeiro?");
  return partes.join("\n\n");
}
async function saudar() {
  // primeira saudação do dia (em qualquer aparelho): o bom dia completo de parceiro; as seguintes são só cumprimento
  if (await primeiraDoDia()) return bomDiaCompleto();
  if (jaSaudou()) return `Tô aqui, André. ${AJUDA}`;
  marcarSaudou();
  return `${saudacao()}, André. ${conversaNova && trava.configurada() ? "Identidade confirmada. Está tudo bem? " : ""}${AJUDA}`;
}
const CHAMADOS = ["Fala, André!", "Opa, tô aqui, André.", "Pronto pra ação, André.", "Diz aí, André."];
const chamado = () => conversaNova && trava.configurada() ? `${umDe(CHAMADOS)} Identidade confirmada. Está tudo bem? ${AJUDA}` : `${umDe(CHAMADOS)} ${AJUDA}`;

// ---------------- cérebro: pedidos livres vão ao Claude (função jarvis-cerebro, só sócio) ----------------
const hist = [];
let encerrarDepois = false;
function fecharAoTerminar() {
  const esperar = () => (("speechSynthesis" in window) && speechSynthesis.speaking) ? setTimeout(esperar, 400) : setTimeout(() => encerrarConversa(), 2500);
  esperar();
}
function contextoGestao() {
  const ym = mesRef(), r = C.resumoMes(D(), ym), h = hoje();
  const linhas = [
    `Mês de referência ${nomeMes(ym)}: ${r.nFretes} fretes, faturamento ${C.brl(r.fat)}, custo ${C.brl(r.custo)}, resultado ${C.brl(r.lucro)}, margem ${C.pct(r.margem)}.`,
    "Agentes: " + agentes().map(a => `${a.nome} (${a.nivel}): ${a.fala}`).join(" | "),
    "Alertas: " + (C.alertas(D()).slice(0, 8).map(a => a.texto).join("; ") || "nenhum"),
    "Próximos 7 dias: " + (eventos().filter(e => e.data >= h && e.data <= C.addDias(h, 7) && !e.feito).slice(0, 10).map(e => `${C.dataBR(e.data)} ${e.texto}${e.valor ? " " + C.brl(e.valor) : ""}`).join("; ") || "nada"),
    "O que o André me ensinou: " + (memoria().slice(-15).map(m => m.texto).join("; ") || "nada"),
    "Fila do Claude: " + (pendentesFila().map(x => x.texto).join("; ") || "vazia"),
    clima ? "Clima: " + falaClima(clima) : "",
    "E-mails e agenda do Outlook (resumo da rotina): " + (falaEmails(true) || "sem resumo"),
    conversasRecentes ? "Conversas anteriores com o André (data e assunto): " + conversasRecentes : "",
  ];
  return linhas.filter(Boolean).join("\n");
}
// cérebro ativo = chave da Anthropic no cofre do JARVIS (só a função do servidor lê o valor)
// Ponte pelo Mac: o programa jarvis_ponte.py responde com o Claude da assinatura do André (sem custo de API).
let cerebroAtivo = false, chaveNuvem = false, ponteViva = false, conversasRecentes = "", ponteVistaEm = 0;
async function verPonte() {
  if (db.getModo() !== "supabase") return false;
  if (Date.now() - ponteVistaEm < 30000) return ponteViva;
  try {
    const cli = await db.supabase();
    const { data } = await cli.from("jarvis_ponte").select("visto_em").eq("id", 1).maybeSingle();
    ponteViva = !!data && Date.now() - new Date(data.visto_em).getTime() < 75000;
  } catch { ponteViva = false; }
  ponteVistaEm = Date.now(); cerebroAtivo = ponteViva || chaveNuvem;
  return ponteViva;
}
/** Pergunta ao Claude do Mac pela ponte. Devolve o texto ou null (ponte falhou: usa outro caminho). */
async function perguntarPonte(txt, corpo) {
  const cli = await db.supabase();
  const { data: p, error } = await cli.from("jarvis_perguntas").insert({ aparelho: trava.aparelho(), pergunta: corpo.pergunta || txt, conversa: conv.id, anexos: corpo.anexos || [],
    historico: corpo.historico, contexto: corpo.contexto, profundo: corpo.profundo }).select("id").single();
  if (error) return null;
  ultimaPerguntaId = p.id; marcarAtual("enviada");
  const inicio = Date.now(), ate = inicio + (corpo.anexos?.length ? 720000 : 260000); // arquivo/vídeo leva mais tempo
  while (Date.now() < ate) {
    await new Promise(r => setTimeout(r, Date.now() - inicio < 40000 ? 450 : 1200)); // 09/12: confere 2x por segundo no começo (resposta sai antes)
    const { data: r } = await cli.from("jarvis_perguntas").select("status, resposta").eq("id", p.id).maybeSingle();
    if (r?.status === "pensando") marcarAtual("recebida");
    if (r?.status === "pronta") { // já começa a gerar o áudio da 1ª frase enquanto o app termina de preparar a resposta
      marcarAtual("recebida"); try { const f1 = frases(String(r.resposta || "").replace(/\[\[ENCERRAR\]\]/g, ""))[0]; if (f1 && (porVoz || vozLigada)) voz.preparar([f1]); } catch { /* */ }
      return r.resposta; }
    if (r?.status === "erro") { ultimoErroPonte = r.resposta || ""; return null; }
    if (r?.status === "nova" && Date.now() - inicio > 6000) { ponteVistaEm = 0; if (!(await verPonte())) { ultimoErroPonte = "dormindo"; return null; } } // ninguém pegou: Mac dormindo (a pergunta fica com ele)
  }
  ultimoErroPonte = "demorou demais"; return null;
}
let ultimoErroPonte = "", ultimaPerguntaId = null;
/** Reserva na nuvem (Google Gemini → ChatGPT) quando o Claude do Mac não pode responder: garante a resposta na hora.
 *  Anexos e "guarda no cérebro" continuam esperando o Claude. idPendente = pergunta deixada para o Mac: vira respondida. */
async function reserva(corpo, idPendente) {
  respostaDoCerebro = true; // a reserva também fala no jeito JARVIS
  if (corpo.anexos?.length || String(corpo.pergunta || "").includes("[CEREBRO] ")) return "";
  try {
    const cli = await db.supabase();
    $("subEstado").textContent = "consultando a reserva…";
    const { data, error } = await cli.functions.invoke("jarvis-reserva", { body: { pergunta: corpo.pergunta, historico: corpo.historico } });
    if (error || !data?.resposta) return "";
    if (idPendente) cli.from("jarvis_perguntas").update({ status: "pronta", resposta: data.resposta, respondido_em: new Date().toISOString() })
      .eq("id", idPendente).eq("status", "nova").then(() => {}, () => {});
    return data.resposta;
  } catch { return ""; }
}
// ---------------- sem conexão (09/12): nada se perde ----------------
// Sem internet (ou sem acesso à plataforma), a pergunta fica guardada NO APARELHO e tudo o que foi conversado é anotado.
// Quando a conexão volta: as perguntas vão para o Claude do Mac (resposta chega como aviso) — ou, com o Mac desligado,
// a reserva responde na hora e o Claude recebe o registro depois. O que foi conversado vira registro para o Claude.
const K_FILA_OFF = "jarvis_fila_offline", K_REG_OFF = "jarvis_registro_offline";
const lerLS = k => { try { return JSON.parse(localStorage.getItem(k) || "[]"); } catch { return []; } };
const gravarLS = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v.slice(-100))); } catch { /* */ } };
function guardarOffline(txt, extra = {}) {
  if (bolhaAtual) { bolhaAtual.offline = true; bolhaAtual.el.classList.add("pendente"); const tk = bolhaAtual.el.querySelector(".tk"); if (tk) tk.title = "guardada no iPhone: vai quando a internet voltar"; }
  const fila = lerLS(K_FILA_OFF);
  fila.push({ id: crypto.randomUUID(), em: new Date().toISOString(), pergunta: txt, historico: hist.slice(-6), conversa: conv.id, cerebro: !!extra.cerebro });
  gravarLS(K_FILA_OFF, fila);
  respostaDoCerebro = true;
  return umDe(["André, tô sem conexão agora, então guardei sua pergunta aqui no iPhone. Assim que a internet voltar eu mando pro Claude e te aviso com a resposta.",
    "Sem internet por aqui, parceiro. Anotei tudo e, quando a conexão voltar, eu resolvo e te aviso.",
    "A conexão caiu, André. Sua pergunta tá guardada comigo; volto com a resposta assim que der."]);
}
function anotarOffline(pergunta, resposta) {
  if (navigator.onLine && !db.emCopiaLocal()) return;
  const r = lerLS(K_REG_OFF); r.push({ em: new Date().toISOString(), pergunta: String(pergunta).slice(0, 500), resposta: String(resposta || "").slice(0, 900) }); gravarLS(K_REG_OFF, r);
}
let enviandoFila = false;
async function enviarFilaOffline() {
  if (enviandoFila || !navigator.onLine || db.getModo() !== "supabase") return;
  const fila = lerLS(K_FILA_OFF), reg = lerLS(K_REG_OFF);
  if (!fila.length && !reg.length) return;
  enviandoFila = true;
  try {
    const cli = await db.supabase();
    if (reg.length) { // o que conversamos sem conexão vira registro para o Claude (ele recebe junto com a próxima pergunta)
      const { data } = await cli.from("notas_internas").select("texto").eq("chave", "jarvis_respostas_google").maybeSingle();
      let l = []; try { l = JSON.parse(data?.texto || "[]"); } catch { /* */ }
      l.push(...reg.map(x => ({ ...x, via: "JARVIS sem conexão (respostas do próprio app)", registrada: false })));
      const { error } = await cli.from("notas_internas").upsert({ chave: "jarvis_respostas_google", texto: JSON.stringify(l.slice(-60)), atualizado_em: new Date().toISOString() }, { onConflict: "chave" });
      if (!error) gravarLS(K_REG_OFF, []);
    }
    ponteVistaEm = 0; const viva = await verPonte();
    for (const q of fila) {
      const hora = new Date(q.em).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
      const pergunta = `[OFFLINE ${hora}] ` + (q.cerebro ? "[CEREBRO] " : "") + q.pergunta;
      const { data: p, error } = await cli.from("jarvis_perguntas").insert({ aparelho: trava.aparelho(), pergunta, conversa: q.conversa, historico: q.historico, contexto: "", profundo: false, anexos: [] }).select("id").single();
      if (error) break; // ainda sem acesso à plataforma: tenta de novo depois
      gravarLS(K_FILA_OFF, lerLS(K_FILA_OFF).filter(x => x.id !== q.id));
      document.querySelectorAll("#conversa .msg.u.pendente").forEach(el => { if (el.textContent.includes(q.pergunta.slice(0, 40))) { el.classList.remove("pendente"); marcarMsg(el, "enviada"); } });
      if (!viva && !q.cerebro) { // Mac desligado: a reserva responde agora; o Claude recebe o registro depois
        const rs = await reserva({ pergunta: q.pergunta, historico: q.historico }, p.id);
        if (rs) {
          msg(`Resposta da pergunta que você fez sem conexão (${hora}): ${rs}`, "j");
          cli.from("jarvis_avisos").insert({ origem: "jarvis", titulo: "JARVIS · resposta da pergunta sem conexão", texto: (`Você perguntou (${hora}): ${q.pergunta.slice(0, 200)}\n\n${rs}`).slice(0, 1800), urgente: false }).then(() => {}, () => {});
        }
      } // Mac ligado: a ponte responde e manda como aviso no iPhone
    }
  } catch { /* segue na próxima tentativa */ } finally { enviandoFila = false; }
}
addEventListener("online", () => setTimeout(enviarFilaOffline, 2500));
document.addEventListener("visibilitychange", () => { if (!document.hidden) setTimeout(enviarFilaOffline, 3000); });
setInterval(enviarFilaOffline, 60000);
async function verificarCerebro() {
  if (db.getModo() !== "supabase") return;
  try {
    const cli = await db.supabase();
    const { data } = await cli.rpc("jarvis_cerebro_ativo"); chaveNuvem = data === true;
    ponteVistaEm = 0; await verPonte();

  } catch { /* sem rede: segue com o que tem */ }
}
/** Janela própria (campo escondido) para colar a chave; o valor vai direto ao banco e nunca aparece na tela nem no código. */
function pedirChave(op = {}) {
  return new Promise(res => {
    const el = document.createElement("div"); el.className = "cofre";
    el.innerHTML = `<form class="cofre-box"><div class="cofre-tit">${op.tit || "◈ Ativar o cérebro do JARVIS"}</div>
      <div class="cofre-sub">${op.sub || "Cole aqui a chave da API da Anthropic (começa com <b>sk-ant-</b>). Ela fica num cofre do servidor: nem o app nem o código conseguem lê-la de volta."}</div>
      <input type="password" autocomplete="off" spellcheck="false" placeholder="${op.ph || "sk-ant-…"}" required>
      ${op.regiao ? `<input class="regiao" type="text" autocomplete="off" spellcheck="false" value="${op.regiao}" title="Região do recurso na Azure" required>` : ""}
      <div class="cofre-acoes"><button type="button" class="trava-link">cancelar</button><button type="submit" class="trava-btn">Gravar no cofre</button></div></form>`;
    document.body.appendChild(el);
    const inp = el.querySelector("input"), fim = v => { el.remove(); res(v); };
    el.querySelector(".trava-link").onclick = () => fim(null);
    el.querySelector("form").onsubmit = e => { e.preventDefault(); const v = inp.value.trim(); inp.value = "";
      const rg = el.querySelector(".regiao"); fim(rg ? { chave: v, regiao: rg.value.trim().toLowerCase().replace(/\s+/g, "") } : v); };
    setTimeout(() => inp.focus(), 50);
  });
}
// ---- voz neural: chave da ElevenLabs no cofre + escolha entre 3 amostras de uma voz original no estilo do filme ----
function frasesFixas() {
  return [...ESPERAS, ...CHAMADOS, ...["Bom dia", "Boa tarde", "Boa noite"].flatMap(s => ESPERAS_SAUDACAO.map(e => `${s}, André. ${e}`))];
}
function escolherAmostra(amostras) {
  return new Promise(res => {
    const el = document.createElement("div"); el.className = "cofre";
    el.innerHTML = `<div class="cofre-box"><div class="cofre-tit">◈ Escolha a voz do JARVIS</div>
      <div class="cofre-sub">Toque para ouvir cada amostra e escolha a que mais combina. São todas vozes masculinas brasileiras; a escolhida vira a voz fixa do JARVIS.</div>
      <div class="amostras">${amostras.map((a, i) => `<div class="amostra"><button type="button" class="trava-link" data-ouvir="${i}">▶ ${esc(a.nome || "Ouvir " + (i + 1))}</button>
        <button type="button" class="trava-btn" data-usar="${i}">Usar esta</button></div>`).join("")}</div>
      <div class="cofre-acoes"><button type="button" class="trava-link" data-x="cancelar">cancelar</button><button type="button" class="trava-link" data-x="outras">ouvir de novo</button></div></div>`;
    document.body.appendChild(el);
    const fim = v => { voz.parar(); el.remove(); res(v); };
    el.querySelectorAll("[data-ouvir]").forEach(b => b.onclick = () => voz.tocarAmostra(amostras[+b.dataset.ouvir].audio));
    el.querySelectorAll("[data-usar]").forEach(b => b.onclick = () => fim(amostras[+b.dataset.usar].id));
    el.querySelector('[data-x="cancelar"]').onclick = () => fim(null);
    el.querySelector('[data-x="outras"]').onclick = () => fim("outras");
  });
}
// Voz do JARVIS pela Microsoft Azure (camada gratuita): chave + região no cofre; escolha entre as vozes masculinas brasileiras.
async function configurarVoz(trocar = false) {
  if (db.getModo() !== "supabase") return "André, a voz neural só funciona com o login real.";
  const st = await voz.verificar();
  if (st.azure && st.voz && !trocar) { voz.definir(true); voz.preparar(frasesFixas()); return `Voz ativa, André: ${st.azureVoz || "a de sempre"}. Para escolher outra, diga: trocar a voz.`; }
  if (!st.azure) {
    const r0 = await pedirChave({ tit: "◈ Ativar a voz do JARVIS (Microsoft Azure)", ph: "Chave 1 do recurso de Fala", regiao: "brazilsouth",
      sub: "Cole a <b>Chave 1</b> (KEY 1) do recurso de Fala da Azure. No segundo campo fica a <b>região</b> do recurso (deixe brazilsouth se criou no Sul do Brasil). Tudo vai para um cofre do servidor: nem o app nem o código conseguem ler de volta." });
    if (!r0 || !r0.chave) return "Ativação da voz cancelada, André.";
    const cli = await db.supabase();
    const { data, error } = await cli.rpc("jarvis_definir_chave_azure", { chave: r0.chave, regiao: r0.regiao || "brazilsouth" });
    if (error) return "André, não consegui gravar a chave (" + error.message + ").";
    if (data === "formato") return "André, essa chave não parece da Azure (são 32 ou mais letras e números, sem espaços). Nada foi gravado.";
    if (data === "regiao") return "André, a região ficou estranha. Use, por exemplo, brazilsouth. Nada foi gravado.";
  }
  for (;;) {
    $("subEstado").textContent = "gerando as amostras das vozes brasileiras…";
    const r = await voz.chamar({ acao: "amostras_azure" }); const d = await r.json().catch(() => ({}));
    $("subEstado").textContent = "";
    if (!r.ok || !d.amostras?.length) return "André, a Azure não gerou as amostras (" + (d.erro || r.status) + "). Confira se a chave e a região estão certas e diga: trocar a voz.";
    const id = await escolherAmostra(d.amostras);
    if (id === "outras") continue;
    if (!id) return "Escolha cancelada, André. Mantive a voz atual.";
    const r2 = await voz.chamar({ acao: "escolher_azure", id }); const d2 = await r2.json().catch(() => ({}));
    if (!r2.ok || !d2.ok) return "André, não consegui gravar a voz escolhida (" + (d2.erro || r2.status) + ").";
    voz.definir(true); voz.marcarVoz(id); voz.preparar(frasesFixas());
    return "Prontinho, André! Essa agora é a minha voz, todo santo dia. Gostou do novo eu?";
  }
}
// ---- EQUIPE DE AGENTES: conversa direta com um especialista ("fala com a Helena"), página agentes.html ----
let equipe = [], agenteAtivo = null;
const RE_ABRIR_EQUIPE = /^\s*(jarvis[\s,]*)?(abr[ae]|abrir|mostr[ae]|mostrar|ver|ir para|entr[ae] n[ao])\s+(a |o |os |as |minha |meu )?(equipe|agentes|organograma|time|times)\b/;
async function carregarEquipe() {
  if (db.getModo() !== "supabase") return;
  try { const cli = await db.supabase(); const { data } = await cli.from("agentes").select("id,nome,cargo").eq("ativo", true).order("ordem"); equipe = data || []; } catch { /* */ }
}
function definirAgente(a, trocarConversa = true) {
  agenteAtivo = a;
  const el = $("agenteChip");
  if (el) { el.hidden = !a; el.textContent = a ? `💬 ${a.nome} · ${a.cargo.split("·")[0].trim()}  ✕` : ""; }
  if (!trocarConversa) return;
  // muda de interlocutor: a conversa anterior vai para o app do Claude e começa outra (a tela continua)
  if (conv.noClaude) fimNoClaude(conv.id);
  conv = { ...novaConv(), msgs: conv.msgs }; perguntaDoCerebro = false;
}
function falarComAgente(t) {
  if (agenteAtivo && /^\s*(jarvis[\s,]*)?(volta|voltar|volte)\s+(pro|para o|ao)\s+jarvis|sair d[ao] (agente|conversa com)|encerra[r]? (a )?conversa com/.test(t)) {
    const n = agenteAtivo.nome; definirAgente(null); return `Voltei, André! O ${n} segue no time. O que manda?`;
  }
  const m = t.match(/(?:fala|falar|fale|conversa|conversar|converse|chama|chame|chamar|passa|passe|quero falar|me coloca|me coloque)\s+(?:com |pra |para |pro |o |a )*(?:o |a )?([a-z]+)/);
  if (!m || !equipe.length) return "";
  const a = equipe.find(x => sem(x.nome).replace(/[^a-z]/g, "").startsWith(m[1]) && m[1].length >= 3 && x.id !== "jarvis");
  if (!a) return "";
  definirAgente(a);
  const resto = t.slice(t.indexOf(m[1]) + m[1].length).replace(/^[\s,.:!?-]*(sobre|que|e)?\s*/, "");
  if (resto.split(/\s+/).length >= 3) return cerebro(resto);
  return `${a.nome} na linha, André! ${a.cargo}. Pode mandar a pergunta direto pra ele. Pra voltar, é só dizer "volta pro Jarvis".`;
}

// ---- propostas da equipe por voz: "quais propostas tem?", "aprova a proposta do Rui", "recusa a proposta 2" ----
const RE_DECIDIR = /\b(aprova|aprovar|aprove|aprovo|autoriza|autorizar|autorize|autorizo|recusa|recusar|recuse|recuso|nega|negar|negue|rejeita|rejeitar|rejeite)\b.{0,30}\bpropostas?\b/;
// "status do sistema" / "tá tudo funcionando?": autochecagem que a ponte do Mac grava a cada 30 min (jarvis_saude)
const RE_STATUS_SISTEMA = /\b(status|saude|checagem|diagnostico)\s+(do|da|de)?\s*(sistema|plataforma|jarvis|rotinas?)\b|\b(ta|esta)\s+tudo\s+(funcionando|rodando|ok)\b|\bas rotinas (rodaram|estao ok|funcionaram)\b/;
async function statusSistema() {
  try {
    const cli = await db.supabase();
    const [{ data: n }, { data: pt }] = await Promise.all([
      cli.from("notas_internas").select("texto, atualizado_em").eq("chave", "jarvis_saude").maybeSingle(),
      cli.from("jarvis_ponte").select("visto_em").eq("id", 1).maybeSingle()]);
    const viva = pt && Date.now() - new Date(pt.visto_em).getTime() < 75000;
    if (!n?.texto) return viva ? "Meu motor no Mac está ligado, André, mas a primeira checagem completa ainda não rodou. Daqui a pouco eu tenho o relatório." : "O Mac está dormindo agora, André, então não consigo checar as rotinas por dentro. Quando ele acordar eu confiro tudo.";
    const s = JSON.parse(n.texto), r = s.rotinas || [];
    const falhas = r.filter(x => /NÃO RODOU|não consegui/.test(x)), ok = r.filter(x => /: ok/.test(x)).length, prox = r.filter(x => /hoje às/.test(x)).length;
    const nome = x => x.split(":")[0].replace(/^(gobbo|jarvis)-/, "").replace(/-/g, " ");
    let t = (viva ? "Motor no Mac ligado e respondendo. " : "O Mac está dormindo agora; a última checagem foi às " + (s.em || "").split(" ")[1] + ". ")
      + `Rotinas de hoje: ${ok} já rodaram certinho` + (prox ? `, ${prox} ainda vão rodar` : "") + ". ";
    t += falhas.length ? `Atenção: ${falhas.map(nome).join(", ")} não deu sinal de que rodou. ` : "Nenhuma rotina falhou. ";
    t += s.erros_app_6h ? `O aplicativo registrou ${s.erros_app_6h} erro(s) nas últimas 6 horas; já estou de olho.` : "Zero erros no aplicativo nas últimas 6 horas. Tudo nos trinques, André.";
    return t;
  } catch { return "Não consegui ler a checagem agora, André. Tenta de novo em instantes."; }
}
const RE_LISTAR_PROPOSTAS = /\b(quais|lista|liste|mostra|mostre|le|leia)\s+(sao\s+)?(as\s+)?propostas?\b|\bpropostas?\s+(abertas?|pendentes?|da equipe|dos agentes|esperando|para aprovar|aguardando)/;
const ORDINAIS = { um: 1, uma: 1, primeira: 1, dois: 2, duas: 2, segunda: 2, tres: 3, terceira: 3, quatro: 4, quarta: 4, cinco: 5, quinta: 5 };
async function propostasAbertas() {
  const cli = await db.supabase();
  const { data } = await cli.from("agentes_propostas").select("id,agente_id,data,texto,motivo").eq("status", "aguardando").order("criado_em");
  return data || [];
}
const nomeAgente = id => (equipe.find(a => a.id === id) || {}).nome || id;
async function listarPropostas() {
  if (db.getModo() !== "supabase") return "André, as propostas da equipe só aparecem com o login real.";
  const ps = await propostasAbertas();
  if (!ps.length) return "Nenhuma proposta esperando você, André. A equipe tá tocando o resto sozinha.";
  return `Tem ${ps.length} proposta${ps.length > 1 ? "s" : ""} esperando seu OK, André. ` +
    ps.map((p, i) => `${i + 1}: ${nomeAgente(p.agente_id)} propõe ${p.texto.replace(/\.$/, "")}.`).join(" ") +
    ` Pra decidir, diga por exemplo: aprova a proposta ${ps.length > 1 ? "1" : "do " + nomeAgente(ps[0].agente_id)}.`;
}
async function decidirPorVoz(t) {
  if (db.getModo() !== "supabase") return "André, as propostas da equipe só funcionam com o login real.";
  const aprovar = /\b(aprov|autoriz)/.test(t);
  let ps = await propostasAbertas();
  if (!ps.length) return "Não tem nenhuma proposta esperando, André.";
  const todos = ps;
  const ag = equipe.find(a => a.id !== "jarvis" && new RegExp("\\b" + sem(a.nome).replace(/[^a-z]/g, "")).test(t));
  if (ag) ps = ps.filter(p => p.agente_id === ag.id);
  const mn = t.match(/proposta\s+(?:numero\s+|n\s+)?(\d+|um|uma|dois|duas|tres|primeira|segunda|terceira|quatro|quarta|cinco|quinta)\b/);
  const mo = t.match(/\b(primeira|segunda|terceira|quarta|quinta)\s+proposta/);
  const num = mn ? (parseInt(mn[1], 10) || ORDINAIS[mn[1]]) : mo ? ORDINAIS[mo[1]] : 0;
  let alvo = null;
  if (num) alvo = (ag ? ps : todos)[num - 1];
  else if (ps.length === 1) alvo = ps[0];
  if (!alvo) {
    if (!ps.length) return `O ${ag.nome} não tem proposta esperando, André.`;
    return "Tem mais de uma, André: " + ps.map((p, i) => `${i + 1}, ${nomeAgente(p.agente_id)}: ${p.texto.replace(/\.$/, "")}`).join("; ") +
      `. Diga qual, por exemplo: ${aprovar ? "aprova" : "recusa"} a proposta 1${ag ? " do " + ag.nome : ""}.`;
  }
  if (aprovar && !(await trava.confirmarPedido("aprovar a proposta de " + nomeAgente(alvo.agente_id)))) return "Aprovação cancelada: identidade não confirmada.";
  const cli = await db.supabase();
  let tarefa_id = null;
  if (aprovar) {
    const { data, error } = await cli.from("jarvis_tarefas").insert({ tipo: "tarefa", status: "nova", destino: "claude",
      texto: `Proposta aprovada pelo André (agente ${nomeAgente(alvo.agente_id)}, ${alvo.data}): ${alvo.texto}${alvo.motivo ? " — Motivo: " + alvo.motivo : ""}` }).select("id").single();
    if (error) return "André, não consegui criar a tarefa (" + error.message + ").";
    tarefa_id = data.id;
  }
  const { error } = await cli.from("agentes_propostas").update({ status: aprovar ? "aprovada" : "recusada", decidido_em: new Date().toISOString(), tarefa_id }).eq("id", alvo.id);
  if (error) return "André, não consegui gravar a decisão (" + error.message + ").";
  return aprovar ? `Aprovada, André! A proposta do ${nomeAgente(alvo.agente_id)} foi pra fila do Claude: ${alvo.texto}`
    : `Beleza, recusada. O ${nomeAgente(alvo.agente_id)} anota o seu critério e não volta com essa.`;
}

// ---- CÉREBRO (base de conhecimento) e reserva do Google ----
// "guarda isso no cérebro" (com texto ou anexos): o Claude lê, destila e guarda em notas ligadas (página cerebro.html).
const RE_CEREBRO = /((ensin|guard|grav|salv|coloc|adicion|bot|anot|registr|cadastr|aprend)\w*\b.{0,50}\b(no|ao|pro|pra o|para o|dentro do|nesse|neste) (meu )?cerebro|ensinar (algo|isso|uma coisa)? ?(novo )?ao cerebro|^\s*(jarvis[\s,]*)?cerebro[,:]? (aprend|guard|grav|anot))/;
const RE_ABRIR_CEREBRO = /^\s*(jarvis[\s,]*)?(abr[ae]|abrir|mostr[ae]|mostrar|ver|ir para|entr[ae] no)\s+(o |no |meu |o meu )?cerebro\s*[.!?]*$/;
// Reserva do Google: quando o limite do Claude acaba, a ponte responde pelo Gemini (camada gratuita). A chave vai para o cofre do servidor.
async function configurarGemini() {
  if (db.getModo() !== "supabase") return "André, a reserva do Google só funciona com o login real.";
  const chave = await pedirChave({ tit: "◈ Reserva do Google (Gemini)", ph: "AQ.… (cole a chave aqui)",
    sub: "Cole a chave da API do Gemini, criada em <b>aistudio.google.com</b> (botão <b>Copiar chave</b>; começa com <b>AQ.</b> ou <b>AIza</b>). Use o plano gratuito, sem cadastrar cartão. Ela fica num cofre do servidor: nem o app nem o código conseguem lê-la de volta." });
  if (!chave) return "Tudo bem, André. Deixei a reserva do Google como estava.";
  const cli = await db.supabase();
  const { data, error } = await cli.rpc("jarvis_definir_chave_gemini", { chave });
  if (error) return "André, não consegui gravar a chave (" + error.message + ").";
  if (data === "formato") return "André, essa chave não parece do Gemini. Ela começa com AQ. ou AIza e não tem espaços. Nada foi gravado.";
  return "Fechado, André! Chave do Google no cofre. Agora, se o Claude bater no limite, eu respondo pelo Google no mesmo estilo, e depois conto tudo pro Claude quando ele voltar.";
}
async function configurarChatGPT() {
  if (db.getModo() !== "supabase") return "André, a reserva do ChatGPT só funciona com o login real.";
  const chave = await pedirChave({ tit: "◈ Reserva do ChatGPT (OpenAI)", ph: "sk-… (cole a chave aqui)",
    sub: "Cole a chave da API da OpenAI, criada em <b>platform.openai.com</b> → API keys (começa com <b>sk-</b>). É a 3ª camada: só é usada se o Claude e o Google falharem. Ela fica num cofre do servidor: nem o app nem o código conseguem lê-la de volta." });
  if (!chave) return "Tudo bem, André. Deixei a reserva do ChatGPT como estava.";
  const cli = await db.supabase();
  const { data, error } = await cli.rpc("jarvis_definir_chave_openai", { chave });
  if (error) return "André, não consegui gravar a chave (" + error.message + ").";
  if (data === "formato") return "André, essa chave não parece da OpenAI. Ela começa com sk- e não tem espaços. Nada foi gravado.";
  return "Fechado, André! ChatGPT no cofre como terceira camada: Claude, depois Google, depois ChatGPT. Resposta garantida.";
}
async function configurarCerebro() {
  if (db.getModo() !== "supabase") return "André, a ativação do cérebro só funciona com o login real.";
  const chave = await pedirChave();
  if (!chave) return "Ativação cancelada, André.";
  const cli = await db.supabase();
  const { data, error } = await cli.rpc("jarvis_definir_chave_cerebro", { chave });
  if (error) return "André, não consegui gravar a chave (" + error.message + ").";
  if (data === "formato") return "André, essa chave não parece da Anthropic. Ela começa com sk-ant-. Nada foi gravado.";
  await verificarCerebro();
  const teste = await cerebro("Teste de ativação: responda em uma frase que o cérebro do JARVIS está ativo.");
  return "Chave gravada no cofre, André. " + teste;
}
let saudouAgora = false, ackFeito = false;
// Saudação uma vez só (pedido do André, 08/12): depois do primeiro "boa noite, André", as respostas o chamam só pelo nome.
// 09/12: a saudação vale para o período (manhã/tarde/noite) inteiro, não por conversa — conversa nova não cumprimenta de novo.
const chaveSaudou = () => hoje() + "|" + saudacao();
const jaSaudou = () => localStorage.getItem("jarvis_saudou") === chaveSaudou();
function marcarSaudou() { localStorage.setItem("jarvis_saudou", chaveSaudou()); }
const RE_SAUDA_INICIO = /^\s*(?:ol[aá][,!]?\s*)?(?:bom dia|boa tarde|boa noite)\b/i;
const NOMES_PROPRIOS = /^(Americana|Gobbo|Palmeiras|Gabriela|Lu[ií]sa|Henrico|Lev[ií]ssima|Campinas|S[aã]o|Santa|Nova|Sumar[eé]|JARVIS|Jarvis|Kátia|Katia|Felipe|Nicolas)\b/;
function semSaudacao(r) {
  const m = r.match(/^\s*(?:ol[aá][,!]?\s*)?(?:bom dia|boa tarde|boa noite)(?:\s+de novo)?\s*[,!.]*\s*(andr[ée])?\s*[,!.]*\s*/i);
  if (!m) return r;
  let resto = r.slice(m[0].length);
  if (!resto) return r;
  if (!NOMES_PROPRIOS.test(resto) && /^[A-ZÁÉÍÓÚÂÊÔÃÕÇ]([a-záéíóúâêôãõç]|\s)/.test(resto)) resto = resto[0].toLowerCase() + resto.slice(1);
  return "André, " + resto;
}
// Frases de espera no tom de parceiro: curtas e naturais (variam para não repetir)
const ESPERAS = ["Deixa comigo, André.", "Já tô vendo isso pra você, André.", "Bora lá, André. Puxando os dados.",
  "Um segundinho, André, já te falo.", "Opa, deixa eu checar aqui, André.", "Certo, André. Consultando agora."];
const ESPERAS_SAUDACAO = ["Deixa comigo.", "Já tô vendo isso pra você.", "Bora lá, puxando os dados.", "Um segundinho, já te falo."];
function avisoImediato() {
  const inicio = saudouAgora || conv.msgs.filter(m => m.quem === "u").length <= 1; // 1ª fala da conversa: cumprimenta
  const t = inicio && !jaSaudou() ? `${saudacao()}, André. ${umDe(ESPERAS_SAUDACAO)}` : umDe(ESPERAS);
  if (inicio) marcarSaudou(); // já cumprimentou nesta conversa: daqui pra frente, só "André"
  saudouAgora = false; ackFeito = true;
  $("subEstado").textContent = "consultando o Claude…"; legenda(t); // aparece escrito na hora, mesmo sem som
  if (porVoz || vozLigada) falarAck(t);
}
// Bom dia completo = 1ª conversa do dia (pedido do André, 07/12/2026).
// • Rotina das 5h já rodou e ele só deu bom dia: sai na hora, com a música.
// • Ainda não rodou (ex.: acordou às 4h pra viajar): o Claude do Mac pesquisa AGORA tudo o que a rotina faria.
// • Bom dia + pedido ("bom dia, Jarvis, tô indo pra Curitiba, me passa as informações"): bom dia completo e, em seguida,
//   a resposta completa do pedido, pesquisando o que for preciso.
async function bomDiaCompleto(resto = "") {
  resto = (resto || "").trim();
  const b = await briefingDoDia();
  const viva = db.getModo() === "supabase" && await verPonte();
  if (!viva) { const base = await bomDiaParceiro(); return resto ? base + "\n\n" + await cerebro(resto) : base; }
  if (b && !resto) return bomDiaParceiro();
  const base = b ? await bomDiaParceiro() : "";
  trilhaNaFala = false; trilha.parar(.4); // a música volta junto com a resposta
  const t = b ? `${saudacao()}, André! Bom dia completo saindo, e já vejo o que você pediu. Um minutinho.`
    : `${saudacao()}, André! Madrugou, hein? Já tô puxando as notícias fresquinhas e tudo do seu dia. Me dá um minutinho.`;
  ackFeito = true; $("subEstado").textContent = "preparando o bom dia…"; legenda(t); if (porVoz || vozLigada) falarAck(t);
  const dados = b ? "BRIEFING DE HOJE (preparado na rotina das 5h):\n" + base
    : "A rotina das 5h AINDA NÃO RODOU hoje: pesquise AGORA na internet e monte o bom dia completo no mesmo formato dela: abertura leve e espirituosa; " +
      "o tempo de hoje (use o clima do painel; se ele for viajar, também o do destino); EXATAMENTE 3 notícias das últimas 24 horas, cada uma conferida em duas fontes " +
      "e citando a fonte (1: região de Americana e RMC ou transporte rodoviário de cargas, logística, diesel, rodovias paulistas, ANTT; 2: a principal do Brasil ou da economia; " +
      "3: uma leve), com a cotação do dólar antes da última; a agenda e os e-mails importantes que estiverem no painel; e no FIM o Palmeiras (próximo jogo com " +
      "adversário, competição, dia, horário e onde passa, mais a notícia mais relevante do clube), em tom de torcedor.";
  const pedido = (resto ? `O André deu bom dia e pediu: "${resto}". ` : "O André deu bom dia. ") +
    "É a PRIMEIRA conversa do dia: entregue o bom dia completo como parceiro, animado, natural e bem-humorado" +
    (resto ? " e, em seguida, responda de forma COMPLETA o que ele pediu, entendendo tudo o que ele vai precisar e pesquisando o que for preciso " +
      "(ex.: numa viagem: tempo no destino, trânsito e condições das estradas, rota e tempo de viagem, pedágios, alertas e dicas úteis)" : "") +
    ". Sem markdown. Nada de dados da Gobbo, a menos que ele peça.\n\n" + dados;
  const r = await perguntarPonte(pedido, { historico: hist.slice(-10), contexto: contextoGestao(), profundo: !!resto }).catch(() => null);
  trilhaBomDia();
  if (r) { conv.noClaude = true; return r; }
  return base || bomDiaParceiro();
}
// Briefing pedido no meio do dia ("estou mostrando pros amigos, me passa o briefing do bom dia"): com o Claude do Mac
// ligado, ele entrega o MESMO conteúdo da rotina das 5h, mas conversando, reagindo ao pedido e com humor.
// Pedido curto ("briefing do dia") ou Mac fora do ar: sai na hora, no formato do bom dia.
async function briefingConversado(txt) {
  const base = await bomDiaParceiro();
  if (sem(txt).split(/\s+/).length < 7 || db.getModo() !== "supabase" || !(await verPonte())) return base;
  trilhaNaFala = false; trilha.parar(.4); // a música volta junto com a resposta
  avisoImediato();
  const pedido = `${txt}\n\nBRIEFING DE HOJE (preparado na rotina das 5h; é exatamente o que você me trouxe no bom dia de hoje). ` +
    "Entregue esse conteúdo de forma natural, interativa, dinâmica e bem-humorada, como parceiro, reagindo ao que o André disse " +
    "(se ele estiver te mostrando para alguém, cumprimente os convidados e apresente-se rapidinho antes). Use SÓ os dados abaixo, sem inventar " +
    "e sem acrescentar dados da Gobbo; pode reorganizar as frases e fazer uma tirada ligada às notícias. Feche com a parte do Palmeiras, se houver. " +
    "Seja enxuto para soar como conversa: no máximo uns 1.200 caracteres, no jeito próximo e divertido de sempre (escolha o que mais importa; o resto ele pede se quiser). Sem markdown.\n\n" + base;
  const r = await perguntarPonte(pedido, { historico: hist.slice(-10), contexto: "", profundo: false }).catch(() => null);
  trilhaBomDia();
  if (r) { conv.noClaude = true; respostaDoCerebro = true; return r; }
  return base;
}
const APRESENTA = "Prazer, pessoal! Eu sou o JARVIS, o assistente pessoal do André. O nome vem do assistente do Tony Stark no Homem de Ferro, " +
  "e a ideia é a mesma: eu sou o faz-tudo dele. Organizo o dia, trago o bom dia com o tempo, as notícias e o dólar, cuido da agenda e dos e-mails, " +
  "acompanho a empresa e pesquiso o que ele precisar. Armadura e voo ainda estão no próximo orçamento, mas o resto é comigo!";
async function apresentacao(txt) {
  if (db.getModo() === "supabase" && await verPonte()) return cerebro(txt);
  return APRESENTA;
}
async function cerebro(txt, extra = {}) {
  avisoImediato(); // responde na hora ("Boa tarde, André. Já vou verificar…") enquanto consulta o Claude do Mac
  if (db.getModo() === "demo") return "André, na demonstração eu não consulto o cérebro. Com o login real eu pesquiso e respondo qualquer pedido.";
  if (!navigator.onLine) return guardarOffline(txt, extra); // sem internet: guarda no aparelho e manda quando voltar
  try {
    const cli = await db.supabase();
    const corpo = { anexos: extra.anexos || [], pergunta: (tomFala ? "[TOM:" + tomFala.slice(0, 180) + "] " : "") + (sextou() ? "[SEXTOU] " : "") + (agenteAtivo ? `[AGENTE:${agenteAtivo.id}] ` : "") + (extra.cerebro ? "[CEREBRO] " : "") + txt, historico: hist.slice(-10), contexto: contextoGestao(),
      profundo: /(pense bem|analise a fundo|analise com calma|aprofund|detalhad|em profundidade|com calma|estrategi)/.test(sem(txt)),
      agora: new Date().toLocaleString("pt-BR", { dateStyle: "full", timeStyle: "short" }) };
    // 1º: Claude do Mac (assinatura). Mac dormindo: a pergunta fica guardada com ele e a resposta chega como aviso
    // no iPhone assim que ele acordar (na tomada ele não dorme). 2º: cérebro da nuvem, só se um dia houver chave.
    const DORMINDO = "André, o Mac tá dormindo agora, poupando bateria. Já anotei seu pedido e te respondo por notificação assim que ele acordar. Se for urgente, posso mandar agora pro Claude do iPhone.";
    const viva = await verPonte();
    if (viva) {
      let r = await perguntarPonte(txt, corpo);
      if (r && /hit your .{0,20}limit|usage limit|session id .{0,60}(already )?in use|rate limit|overloaded|ainda estou executando|^error[: ]/i.test(r)) { // erro técnico: nunca mostrar ao André
        registrarSituacao("erro_tecnico_da_ponte", { trecho: r.slice(0, 160) }); db.registrarErro("ponte-erro", r.slice(0, 300), VER_J);
        const rs = await reserva(corpo); if (rs) return rs;
        r = null; ultimoErroPonte = "ocupado";
      }
      if (r && /\[\[ENCERRAR\]\]/.test(r)) { // o Claude entendeu pelo tom que ele estava encerrando: fecha e o estudo da noite aprende a frase
        r = r.replace(/\s*\[\[ENCERRAR\]\]\s*/g, " ").trim(); encerrarDepois = true; aguardandoMais = false;
        ultimoEncerramento = { fala: txt.slice(0, 200), em: Date.now() }; registrarSituacao("encerramento_pelo_tom", { fala: txt.slice(0, 200) });
      }
      if (r) { conv.noClaude = true; respostaDoCerebro = true; perguntaDoCerebro = /\?\s*$/.test(r); db.recarregar?.().catch(() => {}); return r; }
      if (ultimoErroPonte === "dormindo" && !chaveNuvem) {
        const rs = await reserva(corpo, ultimaPerguntaId); if (rs) return "O Mac tá cochilando, então fui pela reserva. " + rs;
        linkClaude = txt; return DORMINDO;
      }
      if (!chaveNuvem) { const rs = await reserva(corpo); if (rs) return rs; }
      if (!chaveNuvem) return "André, detectei uma falha ao consultar o Claude do Mac" + (ultimoErroPonte ? " (" + ultimoErroPonte + ")" : "") + ". Recomendo tentar novamente em instantes.";
    } else if (!chaveNuvem) {
      const { data: pend, error } = await cli.from("jarvis_perguntas").insert({ aparelho: trava.aparelho(), pergunta: corpo.pergunta || txt, conversa: conv.id, anexos: corpo.anexos || [],
        historico: corpo.historico, contexto: corpo.contexto, profundo: corpo.profundo }).select("id").single();
      if (error) throw error;
      const rs = await reserva(corpo, pend?.id); if (rs) return "O Mac tá cochilando, então fui pela reserva. " + rs;
      linkClaude = txt; return DORMINDO;
    }
    const { data, error } = await cli.functions.invoke("jarvis-cerebro", { body: corpo });
    if (error) throw error;
    if (data?.semChave) {
      await novaTarefa("tarefa", txt);
      return "André, o Claude do Mac está fora do ar agora (Mac desligado ou sem internet), então anotei o pedido na fila de tarefas para ele responder assim que voltar.";
    }
    if (data?.erro) throw new Error(data.erro);
    if (data?.tarefas?.length) db.recarregar?.().catch(() => {});
    const dom = data.checagem?.dominios?.length ? data.checagem.dominios : (data.fontes || []).map(f => { try { return new URL(f.url).hostname.replace(/^www\./, ""); } catch { return ""; } }).filter(Boolean);
    return data.resposta + (dom.length ? "\n\nFontes: " + [...new Set(dom)].slice(0, 4).join(" · ") : "");
  } catch (e) {
    if (!navigator.onLine || /fetch|network|load failed|conex/i.test(String(e?.message || e))) return guardarOffline(txt, extra); // a rede caiu no meio
    const rs = await reserva({ pergunta: (sextou() ? "[SEXTOU] " : "") + (extra.cerebro ? "[CEREBRO] " : "") + txt, historico: hist.slice(-10), anexos: extra.anexos || [] });
    if (rs) return rs;
    return "André, não consegui estabelecer conexão com o Claude agora (" + (e.message || e) + "). Recomendo tentar novamente em instantes.";
  }
}

// encerrar a conversa (09/12): a frase inteira é de despedida/fechamento, com "obrigado", "Jarvis", "certo" em volta
const _CORTES = "(?:" + ["muito obrigad[oa]", "obrigad[oa]", "obrigadao", "brigad[oa]", "(?:muito )?(?:otima|boa|excelente|perfeita|show de) resposta", "excelente", "maravilha", "(?:muito |bem )?bom", "(?:muito |bem )?boa", "sensacional", "incrivel", "show demais", "adorei", "curti", "fiquei (?:muito )?(?:feliz|satisfeito)", "(?:gostei|adorei|amei|curti)(?: muito| demais| bastante)?(?: (?:dessa|desta|disso|da|dessa sua|da sua|desse|deste)(?: sua)?(?: resposta| forma| jeito| explicacao| conversa)?)?", "agradec[a-z]*", "grat[oa]", "valeu", "vlw", "jarvis", "jarbas", "jarviz", "nao", "nada", "muito", "certo",
  "ok", "okay", "beleza", "blz", "perfeito", "otimo", "show", "top", "massa", "joia", "legal", "demais", "entendi", "entendido", "anotado", "combinado", "fechado", "fechou",
  "tudo (?:certo|bem|otimo|joia|beleza|tranquilo)", "ta (?:bom|otimo|certo|perfeito|joia|beleza)", "ta", "tranquilo", "show de bola", "ajudou(?: muito| demais)?", "me ajudou(?: muito| demais)?",
  "foi (?:otimo|top|muito bom|perfeito|show)", "meu (?:amigo|parceiro|querido)", "amigo", "parceiro", "cara", "entao", "e isso(?: ai)?", "era (?:so )?isso", "so isso",
  "por (?:hoje|agora|enquanto)", "ate (?:mais|logo|amanha|depois|a proxima)", "tchau", "abraco", "boa (?:noite|tarde)", "bom dia", "bom descanso", "sim", "e", "ja", "pode", "mesmo", "viu", "hein", "ai"]
  .join("|") + "|[\\s,.!])*";
// só agradecimento ou "tá ótimo" depois de uma resposta também é despedida ("não, muito obrigado, Jarvis", "valeu, ajudou demais")
// pedido explícito de encerrar no meio de outras palavras ("muito obrigado, ótima resposta, vamos encerrar a conversa, boa noite")
const RE_FECHA_EXPLICITO = /^(?!.*\b(e depois|e me|e manda|antes de|mas antes)\b)(?=(?:\S+\s+){0,30}\S*$).*\b(?:(?:vamos|pode|podemos|bora|ja pode|quero|vou)\s+)?(?:encerr|finaliz|fech|termin)[a-z]*\s+(?:a |nossa |essa |esta |o )?(?:conversa|papo)\b/;
const RE_SO_AGRADECER = new RegExp("^\\s*" + _CORTES + "$");
// Frases que o JARVIS aprendeu (09/12): o estudo da noite lê como o André encerra (e quando ele NÃO estava encerrando)
// e grava em notas_internas "jarvis_frases_aprendidas" { encerrar: [...], continuar: [...] }. Conversa a conversa, ele acerta mais.
const limpaFrase = t => sem(t).replace(/[^\p{L}\p{N} ]/gu, " ").replace(/\s+/g, " ").trim();
function fraseAprendida(tipo, t) {
  let l = []; try { l = JSON.parse(D().notas_internas?.find(x => x.chave === "jarvis_frases_aprendidas")?.texto || "{}")[tipo] || []; } catch { /* */ }
  const c = limpaFrase(t); if (!c || c.split(" ").length > 25) return false;
  return l.some(f => { f = limpaFrase(f); return f && (c === f || (f.split(" ").length >= 2 && c.endsWith(f))); });
}
let ultimoEncerramento = null; // se ele voltar logo depois, era engano: vira lição
const ehAgradecimento = t => /(obrigad|brigad|valeu|vlw|agradec|grat[oa]|ajudou|era (so )?isso|so isso|mais nada|nada mais)/.test(t) && t.split(/\s+/).length <= 20 && RE_SO_AGRADECER.test(t);
const RE_ENCERRAR = new RegExp("^\\s*" + _CORTES + "(?:pode |podemos |vamos |ja pode )?(?:" +
  "(?:fech|encerr|finaliz|termin)[a-z]*(?: (?:a|nossa|essa|esta|o|por|de)?\\s?(?:conversa|papo|caixa|aqui|ai|tudo|janela|por aqui|por hoje))?" +
  "|nova conversa|(?:e |era )?so isso|por (?:hoje|agora|enquanto) (?:e so|chega|ta bom)|fim de (?:papo|conversa)|tchau|ate (?:mais|logo|amanha)|nao,? obrigad[oa]" +
  "|(?:nao )?precis[oa] (?:de )?mais nada|mais nada|nada mais|(?:pode )?(?:ir )?descansar|pode desligar|desliga(?:r)?(?: ai)?|(?:pode )?(?:deixar|parar) por aqui" +
  ")" + _CORTES + "$");
const RE_REPETIR = /^\s*(jarvis[\s,]*)?((pode |por favor )?(repit|repet)[a-z]*( (de novo|novamente|a resposta|o que (voce )?(disse|falou)|em audio|por favor|pra mim))*|(responda|fala|fale|diga|me responde)( isso)? (de novo|novamente)( em audio)?|o telefone tocou[a-z ,]{0,40}|nao ouvi[a-z ,]{0,30}|(fala|fale|diz|diga) de novo)[\s.!?]*$/;
const RE_ELOGIO = /(muito bom(?! dia)|\b(otima|excelente|perfeita|boa) resposta|show de bola|top demais|\bgostei\b|de parabens|\bparabens\b|mandou (muito )?bem|caminho certo|ficou (otimo|perfeito|show|excelente)|resposta (perfeita|excelente|otima))/;

// ---------------- aprendizado contínuo (09/12): cada situação da conversa vira matéria de estudo ----------------
// O app anota o que aconteceu (interrupções, correções, elogios, repetições, fala cortada…) em notas_internas
// "jarvis_situacoes" (só sócios). Toda noite a rotina "JARVIS – Aprendizado" estuda o dia, grava lições em
// "jarvis_licoes" (a ponte manda ao Claude em toda conversa) e põe na fila o que precisar de ajuste no app.
const CHAVE_SIT = "jarvis_situacoes";
let filaSit = Promise.resolve();
function registrarSituacao(tipo, detalhe = {}) {
  if (db.getModo() !== "supabase") return;
  filaSit = filaSit.then(async () => {
    const nota = D().notas_internas?.find(x => x.chave === CHAVE_SIT);
    let lista = []; try { lista = JSON.parse(nota?.texto || "[]"); } catch { /* */ }
    lista.push({ em: new Date().toISOString(), tipo, aparelho: trava.aparelho(), versao: VER_J, ...detalhe });
    await db.salvarMuitos("notas_internas", [{ chave: CHAVE_SIT, texto: JSON.stringify(lista.slice(-200)), atualizado_em: new Date().toISOString() }], "chave");
  }).catch(() => {});
}

function oQueAprendi() {
  const ler = k => { try { return JSON.parse(D().notas_internas?.find(x => x.chave === k)?.texto || "null"); } catch { return null; } };
  const ult = ler("jarvis_aprendizado_ultimo"), lic = ler("jarvis_licoes") || [];
  const partes = [];
  if (ult?.destaque) partes.push(`No último estudo${ult.em ? " (" + C.dataBR(String(ult.em).slice(0, 10)) + ")" : ""}: ${ult.destaque}`);
  if (lic.length) partes.push(`Hoje eu sigo ${lic.length} lição(ões) tiradas das nossas conversas. As mais recentes:\n` + lic.slice(-4).map(x => "• " + x.texto).join("\n"));
  return partes.length ? "André, " + partes.join("\n\n") : "André, ainda tô juntando as situações das nossas conversas. Toda noite eu estudo o dia e transformo em lições.";
}
// ---------------- painel gerado na hora (09/12): "Jarvis, monta um painel de …" ----------------
// O Claude devolve os números em linhas CARD; o app desenha os cartões na conversa e fala só o comentário.
const RE_PAINEL = /\b(mont|cri|ger|faz|fac|mostr|abr)[a-z]*\b[a-z ]{0,20}\b(painel|dashboard|quadro de numeros|quadro resumo)\b/;
let painelPendente = null;
async function pedirPainel(txt) {
  const r = await cerebro(txt + "\n\n[PAINEL] Monte um painel para o André com 3 a 8 indicadores. Para CADA indicador escreva uma linha exatamente assim: " +
    "CARD | título curto | valor (número com unidade, R$ ou %) | detalhe curto (comparação, tendência ou alerta) | nível (ok, atencao ou critico). " +
    "Use só dados reais do painel da gestão ou de fontes conferidas; nada inventado. Depois das linhas CARD, escreva de 1 a 3 frases faladas, no seu jeito, comentando o que mais importa.");
  const cards = [], resto = [];
  String(r || "").split("\n").forEach(l => { const m = l.match(/^\s*[-•*]?\s*CARD\s*\|(.+)$/i);
    if (m) { const [titulo, valor, detalhe, nivel] = m[1].split("|").map(x => x.trim()); if (titulo && valor) cards.push({ titulo, valor, detalhe: detalhe || "", nivel: sem(nivel || "ok") }); }
    else resto.push(l); });
  if (!cards.length) return r;
  painelPendente = { titulo: txt.replace(/^\s*jarvis[\s,]*/i, "").slice(0, 80), cards: cards.slice(0, 8) };
  return resto.join("\n").trim() || "Painel na tela, André.";
}
function desenharPainel(p) {
  const el = document.createElement("div"); el.className = "painel-gerado";
  el.innerHTML = `<small>${esc(p.titulo)}</small><div class="pg-grade">` + p.cards.map(c =>
    `<div class="pg-card ${/crit/.test(c.nivel) ? "critico" : /aten/.test(c.nivel) ? "atencao" : "ok"}"><span>${esc(c.titulo)}</span><b>${esc(c.valor)}</b><em>${esc(c.detalhe)}</em></div>`).join("") + "</div>";
  $("conversa").appendChild(el); $("conversa").scrollTop = $("conversa").scrollHeight;
}

// ---------------- modo reunião (09/12): o JARVIS escuta calado, como uma terceira pessoa na sala ----------------
// "Jarvis, modo reunião" → transcreve tudo o que é dito, sem responder. "Jarvis, encerra a reunião" → resumo com decisões,
// tarefas (quem faz o quê) e pendências. A ata fica guardada em notas_internas (jarvis_reunioes, só sócios).
const RE_REUNIAO = /(modo reuniao|(grava|grave|anota|anote|acompanha|acompanhe|escuta|escute|registra|registre)[a-z ]{0,12}(a |essa |esta |nossa )?reuniao|comec[a-z]* (a |uma )?reuniao)/;
const RE_FIM_REUNIAO = /(encerr|termin|finaliz|fim d|acab)[a-z ]{0,12}reuniao|resum[a-z]* (da |a )?reuniao|sair do modo reuniao/;
let reuniao = null; // { inicio, falas: [], rec }
function iniciarReuniao() {
  if (!Rec) return "Esse navegador não deixa eu ouvir continuamente, André. No Mac, pelo Chrome, o modo reunião funciona.";
  if (reuniao) return "Já tô na reunião, André, anotando tudo. Quando acabar, é só dizer: Jarvis, encerra a reunião.";
  pausarSentinela();
  reuniao = { inicio: new Date(), falas: [], rec: null };
  setTimeout(() => { if (reuniao && !reuniao.rec && !window.speechSynthesis?.speaking) ouvirReuniao(); }, 12000); // sem voz: começa sozinho
  return "Modo reunião ligado, André. Vou ficar quietinho, só anotando. Quando terminar, diga: Jarvis, encerra a reunião.";
}
function ouvirReuniao() {
  if (!reuniao || reuniao.rec) return;
  const r = reuniao.rec = new Rec(); r.lang = "pt-BR"; r.continuous = true; r.interimResults = false;
  r.onresult = e => {
    for (let i = e.resultIndex; i < e.results.length; i++) if (e.results[i].isFinal) {
      const f = e.results[i][0].transcript.trim(); if (!f) continue;
      if (RE_FIM_REUNIAO.test(sem(f))) { enviar("encerra a reunião"); return; }
      reuniao.falas.push({ h: new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }), f });
      $("subEstado").textContent = `reunião · ${reuniao.falas.length} trecho(s) anotado(s)`; legenda("📝 " + f);
    }
  };
  r.onend = () => { if (reuniao) { reuniao.rec = null; setTimeout(ouvirReuniao, 300); } }; // o navegador corta de tempos em tempos
  r.onerror = e => { if (e.error === "not-allowed" && reuniao) { reuniao = null; responder("Preciso do microfone liberado para o modo reunião, André."); } };
  try { r.start(); estado("ouvindo"); } catch { reuniao.rec = null; }
}
async function encerrarReuniao() {
  const rn = reuniao; reuniao = null;
  if (rn?.rec) { try { rn.rec.abort(); } catch { /* */ } }
  legenda(""); retomarSentinela();
  if (!rn || !rn.falas.length) return "Encerrei, André, mas não peguei nenhuma fala nessa reunião.";
  const min = Math.max(1, Math.round((Date.now() - rn.inicio) / 60000));
  const transcricao = rn.falas.map(x => `[${x.h}] ${x.f}`).join("\n").slice(-12000);
  const r = await cerebro(`[REUNIÃO] O André gravou uma reunião de ${min} minuto(s). Transcrição automática (pode ter erros de reconhecimento):\n${transcricao}\n\n` +
    "Faça a ata no seu jeito, curta e falada: do que se tratou, as decisões, as tarefas (quem faz o quê e até quando, se foi dito) e o que ficou pendente. " +
    "Termine perguntando se ele quer que você coloque as tarefas na fila.");
  try {
    const nota = D().notas_internas?.find(x => x.chave === "jarvis_reunioes");
    const lista = (() => { try { return JSON.parse(nota?.texto || "[]"); } catch { return []; } })();
    lista.push({ em: rn.inicio.toISOString(), minutos: min, transcricao, ata: String(r || "").slice(0, 4000) });
    await db.salvarMuitos("notas_internas", [{ chave: "jarvis_reunioes", texto: JSON.stringify(lista.slice(-20)), atualizado_em: new Date().toISOString() }], "chave");
  } catch { /* a ata ainda aparece na conversa */ }
  return r;
}

// ---------------- fila de tarefas: o JARVIS anota, o Claude executa (rotina agendada) ----------------
const pendentesFila = () => (D().jarvis_tarefas || []).filter(x => x.status === "nova" || x.status === "em_andamento");
async function novaTarefa(tipo, texto) {
  texto = texto.trim();
  if (texto.length < 4) return "Qual é a tarefa? Diga, por exemplo: “Jarvis, tarefa: conferir os abastecimentos da semana”.";
  await db.salvar("jarvis_tarefas", { tipo, texto, status: "nova", destino: "claude" });
  return `${tipo === "melhoria" ? "Melhoria" : "Tarefa"} anotada e enviada ao Claude: “${texto}”. Acompanhe na fila de tarefas.`;
}
function desenharFila() {
  const l = [...(D().jarvis_tarefas || [])].sort((a, b) => (b.criado_em || "").localeCompare(a.criado_em || ""));
  const nomes = { nova: "aguardando", em_andamento: "em andamento", feita: "feita", recusada: "não feita" };
  $("filaCont").textContent = pendentesFila().length ? `(${pendentesFila().length})` : "";
  $("fila").innerHTML = l.length ? l.slice(0, 6).map(t => `<li class="${t.status}" title="${esc(t.resposta || "")}">${esc(t.texto)}<small>${t.tipo} · ${nomes[t.status] || t.status}${t.resposta ? " · " + esc(t.resposta.slice(0, 80)) : ""}</small></li>`).join("")
    : `<li class="r">Diga “Jarvis, tarefa: …” ou “Jarvis, melhoria: …”.</li>`;
}

// Entende várias perguntas na mesma frase ("faturamento e bônus") e responde cada uma.
function fachada(t) {
  // modo coação: parece normal, mas não mostra dado real e não executa nada
  if (/^\s*(jarvis[\s,!.]*)?(bom dia|boa tarde|boa noite|ola|oi)\b/.test(t)) return `${saudacao()}, André. ${AJUDA}`;
  if (/^\s*(jarvis)[\s!.?,]*$/.test(t)) return `Pois não, André. ${AJUDA}`;
  if (/(ligar|liga|desligar|desliga|tarefa|melhoria|envi|mand|pag|transf|lanc|apag|exclu)/.test(t)) return "Anotado, André. Vou providenciar.";
  if (/(clima|tempo|previsao|chover)/.test(t)) return falaClima(clima);
  return "André, não há movimentação registrada no painel no momento.";
}
const CASA_APAR = [[/(tv|televisao|televisor)/, "TV"], [/(ar condicionado|ar-condicionado|\bar\b)/, "Ar"], [/(luzes|luz|iluminacao)/, "Luz"],
  [/(som|caixa de som|musica)/, "Som"], [/(cortina|persiana)/, "Cortina"], [/(portao)/, "Portão"], [/(ventilador)/, "Ventilador"], [/(cafeteira)/, "Cafeteira"]];
const CASA_ACAO = [[/^(liga|ligar|acende|acender|abre|abrir)/, a => /abr/.test(a) ? "Abrir" : "Ligar"], [/^(desliga|desligar|apaga|apagar|fecha|fechar)/, a => /fech/.test(a) ? "Fechar" : "Desligar"],
  [/^(aumenta|aumentar|sobe|subir)/, () => "Aumentar"], [/^(abaixa|abaixar|diminui|diminuir|baixa|baixar)/, () => "Abaixar"]];
function casa(t) {
  const m = t.replace(/^\s*jarvis[\s,]*/, "").match(/^(\w+)\s+(?:(?:a|o|as|os)\s+)?(.+)$/);
  if (!m) return null;
  const ac = CASA_ACAO.find(([re]) => re.test(m[1])); const ap = CASA_APAR.find(([re]) => re.test(m[2]));
  if (!ac || !ap) return null;
  const loc = (m[2].match(/\b(escritorio|casa|sala|quarto|cozinha)\b/) || [])[1];
  const nome = `${ac[1](m[1])} ${ap[1]}${loc ? " " + ({ escritorio: "Escritório", casa: "Casa", sala: "Sala", quarto: "Quarto", cozinha: "Cozinha" })[loc] : ""}`;
  if (db.getModo() === "demo") return `Na demonstração eu não aciono aparelhos, André. No real eu rodaria o atalho “${nome}”.`;
  setTimeout(() => { location.href = `shortcuts://run-shortcut?name=${encodeURIComponent(nome)}`; }, 900);
  return `Executando “${nome}”, André.`;
}

// ---------------- lembretes e compromissos por voz (11/12): "me lembra às 15h de ligar pro posto" ----------------
// Fica em jarvis_lembretes; o banco confere a cada minuto e manda a notificação no iPhone na hora (mesmo com o app fechado).
// Compromisso ("marca reunião quinta às 10h"): avisa 30 min antes e na hora, e a rotina das 8h15 coloca no Outlook.
const RE_LEMBRETE = /\b(me )?(lembra|lembre|lembrar|lembrete|avisa|avise|me avisa)\b/;
const RE_COMPROMISSO = /\b(marca|marque|marcar|agenda|agende|agendar|anota|anote|coloca|coloque)\b.{0,30}\b(reuniao|compromisso|consulta|visita|encontro|horario|almoco|jantar|call|ligacao)\b|\b(na|pra|para a) (minha )?agenda\b/;
const NUM_FALA = { um: 1, uma: 1, dois: 2, duas: 2, tres: 3, quatro: 4, cinco: 5, seis: 6, sete: 7, oito: 8, nove: 9, dez: 10, onze: 11, doze: 12, quinze: 15, vinte: 20, trinta: 30, quarenta: 40, meia: 30 };
function quandoDaFala(t) {
  const agora = new Date(); let d = new Date(agora), achouDia = false, achouHora = false, tirar = [];
  const n = s => /^\d+$/.test(s) ? +s : NUM_FALA[s];
  let m = t.match(/daqui (?:a |uns |umas )?(\d+|um|uma|dois|duas|tres|cinco|dez|quinze|vinte|trinta|quarenta|meia) ?(minutos?|min|horas?|h)\b( e meia)?/);
  if (m) { const v = n(m[1]) || 0, h = /^h/.test(m[2]) || m[1] === "meia"; d = new Date(agora.getTime() + (m[1] === "meia" ? 30 : v * (h ? 60 : 1)) * 60000 + (m[3] ? 30 * 60000 : 0)); tirar.push(m[0]); return { d, tirar }; }
  if ((m = t.match(/\bdepois de amanha\b/))) { d.setDate(d.getDate() + 2); achouDia = true; tirar.push(m[0]); }
  else if ((m = t.match(/\bamanha\b/))) { d.setDate(d.getDate() + 1); achouDia = true; tirar.push(m[0]); }
  else if ((m = t.match(/\bhoje\b/))) { achouDia = true; tirar.push(m[0]); }
  else if ((m = t.match(/\b(?:na |no |nesta |neste |essa |esse |proxima |proximo )?(domingo|segunda|terca|quarta|quinta|sexta|sabado)(?:-feira| feira)?\b/))) {
    const alvo = DIAS_SEM.indexOf(m[1]); let dif = (alvo - agora.getDay() + 7) % 7; if (dif === 0) dif = 7; d.setDate(d.getDate() + dif); achouDia = true; tirar.push(m[0]); }
  else if ((m = t.match(/\bdia (\d{1,2})(?:\/(\d{1,2}))?\b/))) { d.setDate(+m[1]); if (m[2]) d.setMonth(+m[2] - 1); if (d < agora && !m[2]) d.setMonth(d.getMonth() + 1); achouDia = true; tirar.push(m[0]); }
  if ((m = [...t.matchAll(/\b(?:as |a |por volta das |umas )?(\d{1,2}|uma|duas|tres|quatro|cinco|seis|sete|oito|nove|dez|onze|doze)(?: ?(?:h|horas?)| ?: ?(\d{2})| e (\d{1,2}|meia|quinze|trinta))?(?: ?(?:h|horas?))?(?: (?:e |)(\d{2}))?(?: (da manha|da tarde|da noite|de manha|de tarde|de noite))?\b/g)].find(x => /\b(as|a)\b/.test(x[0]) || /h|hora|:|manha|tarde|noite/.test(x[0])))) {
    let h = n(m[1]), mi = m[2] ? +m[2] : m[3] ? (m[3] === "meia" ? 30 : n(m[3]) || 0) : m[4] ? +m[4] : 0;
    if (/tarde|noite/.test(m[5] || "") && h < 12) h += 12;
    if (h != null && h <= 23 && mi <= 59) { d.setHours(h, mi, 0, 0); achouHora = true; tirar.push(m[0]); }
  } else if ((m = t.match(/\bmeio[ -]dia( e meia)?\b/))) { d.setHours(12, m[1] ? 30 : 0, 0, 0); achouHora = true; tirar.push(m[0]); }
  if (!achouHora) return achouDia ? { d: null, faltaHora: true, tirar } : null;
  if (!achouDia && d <= agora) { if (d.getHours() < 12 && agora.getHours() >= 12 && d.getHours() + 12 > agora.getHours()) d.setHours(d.getHours() + 12); else d.setDate(d.getDate() + 1); } // "às 3" depois do meio-dia = 15h
  return { d, tirar };
}
const dataFalada = d => {
  const hoje0 = new Date(); hoje0.setHours(0, 0, 0, 0); const dif = Math.round((new Date(d).setHours(0, 0, 0, 0) - hoje0) / 86400000);
  const dia = dif === 0 ? "hoje" : dif === 1 ? "amanhã" : dif < 7 ? (["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"][d.getDay()]) : d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
  return `${dia} às ${d.getHours()}h${d.getMinutes() ? String(d.getMinutes()).padStart(2, "0") : ""}`;
};
async function pedidoLembrete(txt, t) {
  if (db.getModo() !== "supabase") return "No modo demonstração eu não guardo lembretes, André.";
  const comp = RE_COMPROMISSO.test(t) && !/\b(me )?(lembra|lembre)\b/.test(t.slice(0, 12));
  const q = quandoDaFala(t);
  if (!q) return null; // sem hora nem dia: não é um lembrete com hora, segue o fluxo normal
  if (q.faltaHora) { perguntaDoCerebro = true; return `Que horas, André? Me fala de novo com o horário, tipo "${comp ? "marca reunião amanhã às 10h" : "me lembra amanhã às 9h de…"}".`; }
  let o = txt; // o assunto: tira o comando e a hora da frase original
  for (const p of [/^\s*(?:ei |ok )?jarvis[\s,!.]*/i, /\b(?:por favor|pfv)\b/i, /\b(?:me )?(?:lembra|lembre|lembrar|avisa|avise)(?:-me| me)?\b/i, /\b(?:marca|marque|marcar|agenda|agende|agendar|anota|anote|coloca|coloque)\b/i, /\b(?:na|pra|para a) (?:minha )?agenda\b/i])
    o = o.replace(p, " ");
  const semAc = s => s.normalize("NFD").replace(/[̀-ͯ]/g, "");
  for (const tr of q.tirar) { const i = semAc(o).toLowerCase().indexOf(tr); if (i >= 0) o = o.slice(0, i) + " " + o.slice(i + tr.length); }
  o = o.replace(/^\s*(?:de|que|pra|para|do|da|a|o|um|uma)\s+/i, "").replace(/\s+(?:de|que|pra|para)\s*$/i, "").replace(/\s{2,}/g, " ").replace(/^[\s,.:;-]+|[\s,.:;-]+$/g, "").trim();
  if (!o) o = comp ? "compromisso" : "o que você pediu";
  o = o[0].toUpperCase() + o.slice(1);
  if (q.d - Date.now() < 30000) return "Esse horário já passou, André. Me fala de novo com o horário certo?";
  const cli = await db.supabase(), ap = trava.aparelho();
  const linhas = [{ quando: q.d.toISOString(), texto: comp ? `Agora: ${o} (${dataFalada(q.d)})` : o, tipo: comp ? "compromisso" : "lembrete", aparelho: ap }];
  if (comp && q.d - Date.now() > 40 * 60000) linhas.push({ quando: new Date(q.d - 30 * 60000).toISOString(), texto: `Daqui a 30 min: ${o}`, tipo: "compromisso", aparelho: ap });
  const { error } = await cli.from("jarvis_lembretes").insert(linhas);
  if (error) return "Não consegui guardar agora (" + error.message + "). Tenta de novo, André?";
  respostaDoCerebro = true; perguntaDoCerebro = false;
  return comp ? `Marcado, André: ${o}, ${dataFalada(q.d)}. Te aviso 30 minutos antes e na hora, e coloco no seu Outlook na próxima rotina.`
    : `Combinado, André: ${dataFalada(q.d)} eu te lembro de ${o[0].toLowerCase() + o.slice(1)}.`;
}
async function meusLembretes(cancelar) {
  if (db.getModo() !== "supabase") return "No modo demonstração não há lembretes.";
  const cli = await db.supabase();
  const { data } = await cli.from("jarvis_lembretes").select("id, quando, texto, tipo").is("enviado_em", null).eq("cancelado", false).order("quando").limit(10);
  const l = (data || []).filter(x => !/^Daqui a 30 min/.test(x.texto));
  if (cancelar) {
    if (!data?.length) return "Não tem nenhum lembrete pendente, André.";
    const ult = [...data].sort((a, b) => b.quando.localeCompare(a.quando))[0];
    const base = ult.texto.replace(/^(Agora|Daqui a 30 min): /, "").replace(/ \(.*\)$/, "");
    const ids = data.filter(x => x.texto.includes(base)).map(x => x.id);
    await cli.from("jarvis_lembretes").update({ cancelado: true }).in("id", ids);
    return `Cancelado, André: ${base}.`;
  }
  if (!l.length) return "Nenhum lembrete marcado, André. É só falar, tipo: me lembra às 15h de ligar pro posto.";
  return "Seus lembretes, André: " + l.map(x => `${dataFalada(new Date(x.quando))}, ${x.texto.replace(/^Agora: /, "").replace(/ \(.*\)$/, "")}`).join("; ") + ".";
}

let pularLembrete = false;
function interpretarSemLembrete(txt) { pularLembrete = true; try { return interpretar(txt); } finally { pularLembrete = false; } }
function interpretar(txt) {
  const t = sem(txt), ag = id => agentes().find(a => a.id === id).fala, ym = mesRef();
  if (seg.emCoacao()) return fachada(t);
  if (/(sem|desliga[r]?|desativa[r]?|tira[r]?|chega de).{0,12}sextou/.test(t)) { localStorage.setItem("jarvis_sextou", "off-" + hoje()); trilha.parar(); return "Beleza, André. Modo sextou desligado por hoje, voltei pro normal."; }
  if (/\bsextou\b|modo sextou|funcao sextou|clima de sexta/.test(t)) {
    localStorage.setItem("jarvis_sextou", hoje());
    const resto = txt.replace(/^.*?\b(sextou|modo sextou|fun[cç][aã]o sextou|clima de sexta)\b[\s,!.]*/i, "").trim();
    if (resto.split(/\s+/).length >= 3) return cerebro(resto); // "sextou, Jarvis! me fala do jogo de domingo"
    return umDe(FRASES_SEXTOU);
  }
  if (RE_REPETIR.test(t) || (t.split(/\s+/).length <= 10 && /\b(repit|repet)[a-z]*\b/.test(t) && !/(pesquis|relatorio|lancament|analis|calcul|tarefa)/.test(t))) { // "repita", "responda de novo em áudio", "o telefone tocou": a mesma resposta, sem nova consulta
    const ult = [...hist].reverse().find(h => h.role === "assistant");
    if (ult) { registrarSituacao("pediu_repetir", { fala: txt.slice(0, 160) }); porVoz = true; perguntaDoCerebro = false; aguardandoMais = false; return String(ult.content); }
  }
  if (ultimoEncerramento && Date.now() - ultimoEncerramento.em < 45000) { // fechou e ele voltou em seguida: talvez não estivesse encerrando
    registrarSituacao("reabriu_apos_encerrar", { fala_de_encerramento: ultimoEncerramento.fala, nova_fala: txt.slice(0, 200) });
  }
  ultimoEncerramento = null;
  if ((RE_ENCERRAR.test(t) || RE_FECHA_EXPLICITO.test(t) || (hist.length && (ehAgradecimento(t) || fraseAprendida("encerrar", txt)))) && !fraseAprendida("continuar", txt) && !(reuniao && RE_FIM_REUNIAO.test(t))) { // "feche por aqui, obrigado", "encerre nossa conversa"
    encerrarDepois = true; perguntaDoCerebro = false; aguardandoMais = false;
    ultimoEncerramento = { fala: txt.slice(0, 200), em: Date.now() };
    const curtiu = hist.length && (RE_ELOGIO.test(t) || RE_ESTILO.test(t)); // "muito bom, obrigado, gostei dessa": guarda a resposta como referência ANTES de fechar
    if (curtiu) { guardarEstilo("elogio: " + txt).catch(() => {}); registrarSituacao("elogio", { fala: txt.slice(0, 300), resposta_elogiada: String(hist[hist.length - 1]?.content || "").slice(0, 400) }); }
    const fim = /nova conversa/.test(t) ? "Feito, André. Conversa fechada; quando quiser, começamos outra." : umDe(Date.now() - interrompidoEm < 20000 ? FALANDO_SOZINHO : DESPEDIDAS);
    return curtiu ? umDe(["Que bom que curtiu, André! Já guardei essa no meu caderno. ", "Anotado que você gostou, parceiro, vou seguir nessa linha. ", "Valeu, André! Essa vai pro caderno de estilo. "]) + fim : fim;
  }
  if (RE_ELOGIO.test(t) && !RE_ESTILO.test(t) && hist.length) { // elogio: registra a resposta como referência e segue a conversa normal
    guardarEstilo("elogio: " + txt).catch(() => {});
    registrarSituacao("elogio", { fala: txt.slice(0, 300), resposta_elogiada: String(hist[hist.length - 1]?.content || "").slice(0, 400) });
  }
  { const ant = hist.filter(h => h.role === "user").slice(-3).map(h => sem(String(h.content))); const ws = palavras(txt);
    const rep = ws.length >= 2 && ant.find(a => ws.filter(w => a.includes(w)).length / ws.length >= 0.7);
    if (rep) registrarSituacao("pedido_repetido", { fala: txt.slice(0, 300), anterior: rep.slice(0, 300), resposta_anterior: String(hist[hist.length - 1]?.content || "").slice(0, 400) }); }
  if (RE_CORRECAO.test(t)) { registrarSituacao("correcao", { fala: txt.slice(0, 400), resposta_corrigida: String(hist[hist.length - 1]?.content || "").slice(0, 400) }); }
  if (RE_CORRECAO.test(t)) { perguntaDoCerebro = false; return guardarCorrecao(txt); } // "gostaria que você tivesse respondido assim…"
  if (RE_ESTILO.test(t)) { perguntaDoCerebro = false; return guardarEstilo(txt); } // "gostei dessa, guarda o estilo"
  { const sp = spotify.comando(t); if (sp) { perguntaDoCerebro = false; spotifyFundoAte = 0; return sp; } } // ele assumiu o controle da música // "toca …", "pausa", "próxima", "volume 40", "conectar Spotify"
  if (/(apag|desativ|exclu|remov|esquec)[a-z]* (o )?(reconhecimento d[ae] |cadastro d[ae] )?(minha |a )?voz/.test(t)) { perguntaDoCerebro = false;
    return trava.confirmarForcado("apagar o cadastro da sua voz").then(ok => { if (!ok) return "Sem o " + trava.nomeBio() + " eu não apago, André."; vozid.apagar(); registrarAcesso("voz_apagada", "").catch(() => {}); return "Feito, André. Apaguei sua impressão de voz deste aparelho. Quando quiser, é só dizer: cadastrar minha voz."; }); }
  if (/\bvoz\b/.test(t) && /(cadastr|grav|registr|trein|ensin|aprend|reconhec)/.test(t) && t.split(/\s+/).length <= 14
      && !/(sua voz|voz do jarvis|voz neural|trocar|mudar|escolh|reconhece (a )?minha|conhece (a )?minha|sabe (a )?minha)/.test(t)) { perguntaDoCerebro = false; return cadastroVoz(); } // "cadastrar a minha voz", "grava minha voz", "quero cadastrar minha voz agora"
  // resumo da semana (11/12): a rotina de sábado 10h30 grava em notas_internas "jarvis_semana"
  if (/(o que|que) (voce|vc) fez (por mim|pra mim|para mim)?.{0,12}(essa|esta|nessa|nesta|na) semana|resumo da (minha )?semana|minha semana com voce|como foi (a|minha|nossa) semana/.test(t)) {
    let w = null; try { w = JSON.parse(D().notas_internas?.find(x => x.chave === "jarvis_semana")?.texto || "null"); } catch { /* */ }
    if (w?.fala) { respostaDoCerebro = true; return w.fala; }
    return "André, o resumo da semana sai todo sábado às 10h30. Assim que ficar pronto eu te aviso por notificação.";
  }
  // lembretes e compromissos com hora (11/12)
  if (/\b(meus|quais|ver|lista[a-z]*) (os )?(lembretes|compromissos marcados)\b/.test(t)) return meusLembretes(false);
  if (/\b(cancela|cancelar|apaga|desmarca|desmarcar|tira)\b.{0,20}\b(lembrete|compromisso|reuniao|aviso)\b/.test(t)) return meusLembretes(true);
  if (!pularLembrete && (RE_LEMBRETE.test(t) || RE_COMPROMISSO.test(t)) && !/\?\s*$/.test(txt) && !/^(?:jarvis[\s,]*)?(?:qual|quais|como|o que|tem |quando|quantas?|quanto|voce sabe)\b/.test(t) && !/\b(voce lembra|se lembra|lembra (de )?(quando|o que|como|qual|quanto))\b/.test(t)) {
    const p = pedidoLembrete(txt, t); return p.then(r => r ?? interpretarSemLembrete(txt));
  }
  if (/(voce )?(reconhece|conhece|sabe) (a )?minha voz/.test(t)) { perguntaDoCerebro = false; const p = vozid.perfil();
    return p ? `Reconheço sim, André! Cadastrada em ${C.dataBR(String(p.em).slice(0, 10))}, e a cada conversa eu reconheço melhor. Se outra pessoa falar comigo, eu pergunto quem é e te aviso.` : "Ainda não, André. Diga: Jarvis, cadastrar minha voz. Leva um minutinho."; }
  if (RE_ABRIR_EQUIPE.test(t)) { setTimeout(() => location.href = "agentes.html", 1200); return "Abrindo a equipe, André: organograma, reunião do dia e o que precisa do seu OK."; }
  if (RE_DECIDIR.test(t)) return decidirPorVoz(t);
  if (RE_LISTAR_PROPOSTAS.test(t)) return listarPropostas();
  if (RE_STATUS_SISTEMA.test(t)) return statusSistema();
  if (/o que (voce )?(aprendeu|tem aprendido|evoluiu) (hoje|ontem|essa semana|esta semana|ultimamente|com (a gente|as conversas|as situacoes))|suas licoes|o que voce estudou/.test(t)) return oQueAprendi();
  if (reuniao && RE_FIM_REUNIAO.test(t)) return encerrarReuniao();
  if (RE_REUNIAO.test(t)) return iniciarReuniao();
  if (RE_PAINEL.test(t)) return pedirPainel(txt);
  { const ag = falarComAgente(t); if (ag) return ag; }
  if (RE_ABRIR_CEREBRO.test(t)) { setTimeout(() => location.href = "cerebro.html", 1200); return "Abrindo o Cérebro, André. Cada ponto é um conhecimento que você me ensinou."; }
  if (RE_CEREBRO.test(t)) { perguntaDoCerebro = false; return cerebro(txt, { cerebro: true }); } // "guarda isso no cérebro"
  if (/(ativar|configurar|cadastrar|colar|gravar|trocar|ligar).{0,25}(chatgpt|chat gpt|openai|open ai)|chave do (chatgpt|chat gpt|openai)|reserva do (chatgpt|chat gpt)/.test(t)) return configurarChatGPT();
  if (/(ativar|configurar|cadastrar|colar|gravar|trocar|ligar).{0,25}(google|gemini)|chave do (google|gemini)|reserva do google/.test(t)) return configurarGemini();
  if (/(historico|conversas anteriores|ultimas conversas)/.test(t) && /convers/.test(t)) return historicoConversas(false);
  if (/(abrir|mostrar|ver|ler) (a )?ultima conversa/.test(t)) return historicoConversas(true);
  const esperava = aguardandoMais; aguardandoMais = false;
  if (perguntaDoCerebro) {
    perguntaDoCerebro = false;
    if (!/^\s*(jarvis[\s,]*)?(nova conversa|encerrar( a)? conversa|pode encerrar|ate logo|ate mais|tchau)\b/.test(t)) return cerebro(txt);
  }
  if (esperava) { // resposta à pergunta "precisa de mais alguma coisa?"
    if (/^\s*(jarvis[\s,]*)?(nao|nada|negativo|so isso|era so isso|e so|por (enquanto|hoje|agora) e so|pode encerrar|encerra[r]?( a conversa)?|pode fechar|fechou|esta (otimo|bom|certo|perfeito)|tudo certo|perfeito|obrigad[oa]|valeu|muito obrigad[oa])([\s,.!]+(nao|obrigad[oa]|muito|jarvis|por (enquanto|hoje|agora)|e so|so isso|era so isso|valeu|pode encerrar|encerra[r]?|tudo certo|perfeito))*[\s.!]*$/.test(t)) {
      encerrarDepois = true; return umDe(Date.now() - interrompidoEm < 20000 ? FALANDO_SOZINHO : DESPEDIDAS);
    }
    if (/^\s*(jarvis[\s,]*)?(sim|tenho|preciso|quero|claro|tem sim|mais uma coisa|uma coisa|na verdade sim)[\s.!,]*$/.test(t)) return "Manda, André. O que mais?";
    const m = txt.match(/^\s*(?:sim|tenho|preciso(?: sim)?|quero|claro|na verdade)[,.!\s]+(.{4,})$/i);
    if (m) return interpretar(m[1]);
  }
  if (/^\s*(jarvis[\s,]*)?(nova conversa|encerrar( a)? conversa|pode encerrar|(e )?so isso|nao,? obrigad[oa]|por enquanto e so|ate logo|ate mais|tchau|boa noite,? jarvis,? ate amanha)\b/.test(t)) {
    encerrarDepois = true;
    return /nova conversa/.test(t) ? "Feito, André. A conversa anterior ficou salva no Claude e começamos uma nova. O que manda?"
      : umDe(Date.now() - interrompidoEm < 20000 ? FALANDO_SOZINHO : DESPEDIDAS);
  }
  if (/(configurar|cadastrar|trocar|mudar).*(codigo|senha) de (alerta|coacao|emergencia|seguranca)/.test(t)) return seg.configurarCodigos();
  if (/(contato|contatos) de (emergencia|seguranca|confianca)/.test(t) && !/(quais|quem sao|liste|listar)/.test(t)) return seg.adicionarContato();
  if (/(status|estado|como esta) (da|de) seguranca|minha seguranca/.test(t)) return seg.estadoSeguranca();
  if (/^\s*(jarvis[\s,]*)?(sim[, ]*)?(esta )?(tudo (bem|certo|otimo|tranquilo|em ordem)|estou bem)/.test(t)) return `Que bom, André. ${AJUDA}`;
  const cs = casa(t); if (cs) return cs;
  if (/(abrir|abre) .*(app|sistema|gestao)/.test(t)) { setTimeout(() => location.href = "index.html", 1200); return "Abrindo o Gobbo Gestão."; }
  const ap = txt.match(/^\s*(?:jarvis[\s,]*)?(?:aprenda|aprende|memorize|guarde|anote|lembre-se|lembre|grave)\s+(?:que\s+|isso:?\s*)?(.*)$/i);
  if (ap) return aprender(ap[1]);
  const es = txt.match(/^\s*(?:jarvis[\s,]*)?(?:esqueca|esqueça|apague da memoria|apague da memória)\s+(?:que\s+)?(.*)$/i);
  if (es) return esquecer(es[1]);
  if (/(o que (voce )?(aprendeu|sabe|lembra)|sua memoria|memoria)/.test(t)) {
    const m = memoria();
    return m.length ? `Aprendi ${m.length} coisa(s) com você:\n` + m.slice(-8).map(x => "• " + x.texto).join("\n") : "Ainda não aprendi nada. Diga “Jarvis, aprenda que …” para me ensinar.";
  }
  const tf = txt.match(/^\s*(?:jarvis[\s,]*)?(nova tarefa|tarefa|crie uma tarefa|criar tarefa|melhoria|sugest[aã]o de melhoria|pe[cç]a (?:ao|pro|para o) claude|pede (?:ao|pro|para o) claude)[\s:,-]+(.+)$/i);
  if (tf) return novaTarefa(/melhoria/i.test(tf[1]) ? "melhoria" : "tarefa", tf[2]);
  if (/(tentativa|intrus|acesso indevido|quem tentou)/.test(t)) return tentativasAcesso();
  if (/(ativar|configurar|ligar|trocar|atualizar).{0,12}(cerebro|chave da anthropic|chave do claude)/.test(t)) return configurarCerebro();
  if (RE_LIGAR_SAUDE.test(t)) return ligarSaude();
  if (RE_CORPO.test(t)) return falaCorpo(true);
  if (/(sem|tirar|tira|desligar|desativar).{0,10}(musica|trilha)/.test(t)) { trilha.definir(false); return "Beleza, André. Bom dia sem música a partir de agora."; }
  if (/(com|colocar|coloca|ligar|ativar|volta[r]?).{0,10}(musica|trilha)/.test(t)) { trilha.definir(true); return "Fechado, André. A trilha volta no próximo bom dia."; }
  if (/(desativar|desligar).{0,15}voz (neural|nova)|voz (padrao|do (aparelho|iphone|celular))/.test(t)) return "A minha voz é a que definimos, André, é a identidade do JARVIS. Se ela um dia falhar, eu respondo por escrito em vez de falar com outra voz.";
  if (/(ativar|configurar|ligar|trocar|mudar|escolher|criar|nova).{0,15}\bvoz\b/.test(t) && !/(desativar|desligar)/.test(t)) return configurarVoz(/(trocar|mudar|escolher|criar|nova)/.test(t));
  // antes de agenda/e-mails/notícias: o pedido de briefing pode citar essas palavras
  if (/(briefing|resumo da manha|resumo do dia|resumo de hoje|panorama do dia|como (?:esta|ta) (?:o )?(?:meu )?dia|primeira interacao|(apresent|mostr)[a-z]*[a-z ,]{0,40}bom dia|bom dia completo|rotina do bom dia|rotina das? 5|\\bbife\\b|(passa|passe|repete|repita|traz|traga|fala|fale|manda|mande|mandar|envia|envie|mostra|mostre|me da|me de|le|leia)[a-z ]{0,25} bom dia( de hoje| que voce|$|[ ,.!?]))/.test(t)) return briefingConversado(txt); // tempo, notícias, dólar, agenda, e-mails e lembretes; sem a gestão
  if (/(se apresent|apresente-se|apresenta pra|apresenta para|quem e voce|o que voce e\b|o que voce faz)/.test(t)) return apresentacao(txt);
  const cumprimento = txt.match(/^\s*(?:jarvis[\s,!.]*)?(?:bom dia|boa tarde|boa noite|ol[aá]|oi)\b[\s,!.]*(?:jarvis\b[\s,!.]*)?(.*)$/i);
  if (cumprimento && localStorage.getItem("jarvis_saudacao_dia") !== hoje()) {
    const resto = cumprimento[1].trim();
    return (async () => {
      if (await primeiraDoDia()) return bomDiaCompleto(resto.split(/\s+/).length >= 3 ? resto : "");
      if (resto.split(/\s+/).length >= 3) { saudouAgora = true; return interpretar(resto); }
      return saudar();
    })();
  }
  // O CÉREBRO é o Claude completo (pedido do André em 07/12/2026): com o Mac no ar, QUALQUER pergunta vai para ele,
  // de qualquer assunto, inclusive sobre a empresa (ele recebe o painel junto). Ficam aqui só os comandos do próprio
  // JARVIS e os cumprimentos curtos (o 1º do dia dispara o bom dia). Sem o Mac, valem as respostas locais abaixo.
  const curto = t.split(/\s+/).filter(Boolean).length <= 6;
  const COMANDO_LOCAL = /(minhas tarefas|fila de tarefas|tarefas pendentes|meus avisos|notificac|meta de faturamento|checkup|check-up|historico de conversa|ultima conversa|modo sentinela|contato de emergencia|codigo de)/;
  const SAUDACAO_CURTA = /^\s*(ei |e ai |hey )?(jarvis[\s,!.]*)?(bom dia|boa tarde|boa noite|ola|oi|e ai|obrigad[oa]|valeu|jarvis|jarviz|jervis)\b/;
  if (cerebroAtivo && !COMANDO_LOCAL.test(t) && !(curto && SAUDACAO_CURTA.test(t))) return cerebro(txt);
  if (/(minhas tarefas|fila de tarefas|\bfila\b|tarefas pendentes)/.test(t)) {
    const p = pendentesFila();
    return p.length ? `${p.length} tarefa(s) na fila do Claude:\n` + p.map(x => "• " + x.texto).join("\n") : "A fila está vazia. Tudo que você pediu já foi tratado.";
  }
  const mt = txt.match(/meta de faturamento\s*(?:e|é|de|para|=)?\s*(.+)$/i);
  if (mt) return definirMeta(mt[1]);
  if (/(ativar|ligar|liberar|habilitar).*(notificac|avisos?)/.test(t)) return avisos.ativar();
  if (/\b(meus avisos|avisos|notificacoes|novidades|tem algo para mim|alguma novidade)\b/.test(t)) return avisos.lerAvisos();
  if (/\b(e-?mails?|caixa de entrada|correio)\b/.test(t)) return falaEmails();
  if (/(calendario|agenda|vencimentos|compromissos)/.test(t)) {
    const h = hoje(), prox = eventos().filter(e => e.data >= h && e.data <= C.addDias(h, 7) && !e.feito).sort((a, b) => a.data.localeCompare(b.data));
    return prox.length ? `Próximos 7 dias:\n` + prox.slice(0, 8).map(e => `• ${C.dataBR(e.data)}: ${e.texto}${e.valor ? " – " + C.brl(e.valor) : ""}`).join("\n") : "Nada vencendo nos próximos 7 dias.";
  }
  if (/(objetivo|metas?\b)/.test(t)) {
    const r = C.resumoMes(D(), mesRef()), mf = metaFaturamento(), sd = saude();
    return `Objetivos de ${nomeMes(mesRef())}: faturamento ${mf.valor ? Math.round(r.fat / mf.valor * 100) + "% da meta (" + C.brl(mf.valor) + ")" : "sem meta"}; conferência ${Math.round(sd.conferencia * 100)}%; contas em dia ${Math.round(sd.contasEmDia * 100)}%; Levíssima recebida ${Math.round(sd.levissima * 100)}%.`;
  }
  const sd = txt.match(/^\s*(?:jarvis[\s,!.]*)?(?:bom dia|boa tarde|boa noite|ol[aá]|oi)\b[\s,!.]*(?:jarvis\b[\s,!.]*)?(.*)$/i);
  if (sd && sd[1].trim().split(/\s+/).length >= 3) { // "boa tarde, Jarvis, me passe a cotação do dólar": cumprimenta já e responde
    saudouAgora = true; return interpretar(sd[1].trim());
  }
  if (/^\s*(jarvis[\s,!.]*)?(bom dia|boa tarde|boa noite|ola|oi)\b/.test(t)) return saudar();
  if (/^\s*(ei |e ai |hey )?(jarvis|jarviz|jervis)[\s!.?,]*$/.test(t)) return chamado();
  { const pd = pedidoPrevisaoDia(t) || (Date.now() - ultimaPrevisaoEm < 180000 && t.split(/\s+/).length <= 7 && !/(agenda|compromisso|reuni|frete|conta|pagar|lancament|jogo|palmeiras|dolar|noticia|email|tarefa|viagem|estrada)/.test(t) ? pedidoPrevisaoDia(t + " previsao") : null); // "e amanhã?" logo depois de falar do tempo
    if (pd) { ultimaPrevisaoEm = Date.now(); return previsaoDosDias(pd).catch(() => cerebro(txt)); } } // "amanhã vai chover?", "dia 11", "sábado": previsão de verdade (08/12)
  if (/^\s*(jarvis[\s,]*)?(pesquis|procur|busque|busca na|consulte na|me diga|me fale|explique|quem |o que e |qual e o preco|quanto esta|cotacao)/.test(t)) return cerebro(txt);
  if (/(clima|tempo hoje|previsao|vai chover|temperatura)/.test(t)) return (ultimaPrevisaoEm = Date.now(), carregarClima(true)).then(falaClima).catch(() => falaClima(clima));
  if (/(noticia|manchete)/.test(t)) return (noticias ? Promise.resolve(noticias) : carregarNoticias()).then(n => {
    const it = n.flatMap(x => x.itens.slice(0, 2).map(i => i.titulo)); return it.length ? "Manchetes de hoje:\n" + it.slice(0, 8).map(x => "• " + x).join("\n") : "Não consegui buscar as notícias agora."; });
  if (/(checkup|check-up|varredura|diagnostico|verifica tudo|verificar tudo)/.test(t)) return checkup();
  const temas = [
    [/(alerta|aviso|problema)/, () => { const al = C.alertas(D()); return al.length ? `${al.length} alerta(s). ` + al.slice(0, 5).map(a => a.texto).join(". ") + "." : "Nenhum alerta no momento."; }],
    [/(frete|fatura|faturou|faturamos|margem|lucro|receita|resultado do mes)/, () => { const r = C.resumoMes(D(), ym);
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
  if (/(obrigad|valeu)/.test(t)) return umDe(["Às ordens, André.", "Sempre um prazer, André.", "Disponha, André."]);  // o fecho pergunta se precisa de mais alguma coisa
  return cerebro(txt);
}

// ---------------- voz ----------------
function estado(e) {
  estadoAtual = e;
  const vis = e === "pronto" && !vozLigada ? "mudo" : e; // silenciado = vermelho
  planeta.setEstado(vis);
  document.documentElement.style.setProperty("--cor-estado", COR_ESTADO[vis] || COR_ESTADO.pronto);
  $("bMic").classList.toggle("on", e === "ouvindo");
  const nome = { ouvindo: "ouvindo", falando: "respondendo", pensando: "processando", mudo: "silenciado", pronto: sentinela ? "sentinela" : "pronto" }[vis] || vis;
  $("estado").textContent = nome; $("pillEstado").textContent = "● " + nome;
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
// Voz MASCULINA (pedido do André: como o J.A.R.V.I.S. do filme). Ordem de preferência entre as vozes
// masculinas em português que o iPhone/Mac trazem; a Luciana (feminina) só se não houver nenhuma masculina.
const VOZES_MASC = ["felipe", "daniel", "reed", "eddy", "rocko", "grandpa", "antonio", "fabio", "ricardo"];
let vozMasc = false, vozListada = false;
function escolherVoz() {
  const vs = speechSynthesis.getVoices().filter(v => v.lang && v.lang.toLowerCase().startsWith("pt"));
  if (!vs.length) return;
  const br = vs.filter(v => /br/i.test(v.lang)), base = br.length ? br : vs;
  const nome = v => v.name.toLowerCase();
  let achou = null;
  for (const m of VOZES_MASC) { achou = base.find(v => nome(v).includes(m) && /premium|aprimorad|enhanced/i.test(v.name)) || base.find(v => nome(v).includes(m)); if (achou) break; }
  vozMasc = !!achou;
  vozPt = achou || null; // nunca voz feminina: sem voz masculina no aparelho, o JARVIS só escreve
  const hojeVL = new Date().toISOString().slice(0, 10);
  if (!vozListada && localStorage.getItem("jarvis_voz_lista") !== hojeVL) { vozListada = true; localStorage.setItem("jarvis_voz_lista", hojeVL); // diagnóstico 1x por dia: vozes do aparelho
    const txt = `escolhida: ${vozPt?.name || "-"} | pt: ${vs.map(v => v.name + " (" + v.lang + ")").join(", ")}`;
    setTimeout(() => { try { db.registrarErro("voz-lista", txt, VER_J); } catch { /* */ } }, 3000); }
}
// tom um pouco mais grave e ritmo calmo, no estilo do mordomo digital do filme
const tomVoz = () => (vozMasc ? 0.92 : 0.8), ritmoVoz = r => (vozMasc ? r - 0.03 : r - 0.05);
if ("speechSynthesis" in window) { escolherVoz(); speechSynthesis.onvoiceschanged = escolherVoz; }
// Fala frase a frase (como os JARVIS que respondem rápido): a 1ª frase já sai enquanto o resto entra na fila,
// a legenda mostra o que está sendo dito e o André pode interromper (Esc, tocar no planeta ou falar de novo).
let falaId = 0, ackAtivo = false;
function legenda(t) { const el = $("legenda"); if (el) { el.textContent = t || ""; el.classList.toggle("on", !!t); } }
const limparParaFala = t => semMd(t).replace(/\n\nFontes:[\s\S]*$/, "").replace(/[•🎙🔔]/g, "").replace(/R\$\s?/g, "").replace(/\s\|\s/g, ". ");
function frases(t) {
  const ps = limparParaFala(t).split(/(?<=[.!?;])\s+|\n+/).map(x => x.trim()).filter(x => x.length > 1);
  const out = []; for (const f of ps) { if (out.length && out[out.length - 1].length < 30) out[out.length - 1] += (/[.!?;:,]$/.test(out[out.length - 1]) ? " " : ". ") + f; else out.push(f); }
  return out.length ? out : [limparParaFala(t)];
}
let trilhaNaFala = false;
function aoTerminarFala() {
  legenda(""); estado("pronto");
  if (trilhaNaFala) { trilhaNaFala = false; trilha.parar(); }
  if (ytFundo) { ytFundo = false; yt.parar(); } // terminou o bom dia: a música sai em fade
  if (Date.now() < spotifyFundoAte) spotify.comando("continua")?.catch(() => {}); // se a fala pausou o Spotify, ele volta
  if (reuniao && !reuniao.rec) { setTimeout(ouvirReuniao, 400); return; } // modo reunião: começa a anotar quando ele termina de falar
  if (escutarDepois && Rec && !document.hidden && !document.getElementById("cadastroVoz") && document.documentElement.classList.contains("conversando")) { escutarDepois = false; setTimeout(() => { if (!ouvindo && escutaAuto) ouvir({ auto: true }); }, 350); } else { escutarDepois = false; escutaAuto = false; retomarSentinela(); }
}
// iPhone: o Safari só deixa o site falar depois de uma fala iniciada por um toque do André. No 1º toque (ou no botão do
// microfone) fazemos uma fala muda para liberar a voz; e a sessão de áudio vai para "reprodução" na hora de falar
// (senão, logo depois do microfone, a voz sai baixa no fone de ouvido ou nem sai).
let vozLiberada = false;
function liberarVoz() {
  if (vozLiberada || ouvindo || !("speechSynthesis" in window) || speechSynthesis.speaking) return;
  try {
    const u = new SpeechSynthesisUtterance("."); u.volume = 0; u.lang = "pt-BR";
    u.onstart = u.onend = () => { vozLiberada = true; };
    speechSynthesis.resume(); speechSynthesis.speak(u);
  } catch { /* */ }
}
const VER_J = "j99";
// ---------------- modo SEXTOU: toda sexta (ou quando o André pede) as respostas vêm animadas e com a trilha ----------------
const sextou = () => { const v = localStorage.getItem("jarvis_sextou"); if (v === "off-" + hoje()) return false; return new Date().getDay() === 5 || v === hoje(); };
const FRASES_SEXTOU = ["SEXTOU, André! Final de semana batendo na porta e eu aqui no clima. Manda o que precisa que hoje é dia de resolver rapidinho e curtir!",
  "Sextou, parceiro! Semana vencida, missão cumprida. Bora fechar com chave de ouro: o que manda?",
  "É sexta, André! O fim de semana já tá no aquecimento. Pode mandar que eu respondo no ritmo de sextou!"];
// Com o AC/DC tocando no Spotify, a fala do JARVIS só abaixa a música ("transient"), em vez de pará-la.
let spotifyFundoAte = 0;
function sessaoAudio(tipo) { if (tipo === "playback" && Date.now() < spotifyFundoAte) tipo = "transient"; try { if (navigator.audioSession) navigator.audioSession.type = tipo; } catch { /* */ } }
// Bom dia (pedido do André, 08/12): "Back in Black", do AC/DC, no Spotify, como no filme: a música entra primeiro e a voz
// do JARVIS vem por cima (a música só abaixa). Nenhum Spotify aberto: no iPhone abre o app já tocando e o JARVIS fala quando
// o André volta; no Mac, sem Spotify, fica a trilha de rock gerada no aparelho. "sem música" desliga tudo.
let falaPresa = null, prenderFala = false, esperarVolta = false, soltaTimer = null;
function soltarFala(atraso = 0) {
  clearTimeout(soltaTimer); prenderFala = false; esperarVolta = false;
  const t = falaPresa; falaPresa = null;
  if (t) setTimeout(() => falar(t), atraso);
}
// Bom dia e briefing: SÓ o Back in Black no Spotify (pedido do André, 08/12: nada de outra música). Se o Spotify não
// der, o JARVIS fala sem música, nunca com a trilha gerada no aparelho.
function semMusica(atraso) { spotifyFundoAte = 0; soltarFala(atraso); }
// 08/12 (pedido do André: automático, sem abrir app): 1º o player oficial do YouTube escondido no próprio JARVIS
// (instantâneo); se o aparelho não deixar, o Spotify, se já estiver aberto em algum aparelho; senão, fala sem música.
let ytFundo = false;
function trilhaBomDia() {
  if (!trilha.ligada()) return; // "sem música"
  if (Date.now() < spotifyFundoAte || yt.tocando()) return; // já está tocando
  prenderFala = true;
  let feito = false;
  const soltar = ms => { if (feito) return; feito = true; clearTimeout(soltaTimer); soltarFala(ms); };
  soltaTimer = setTimeout(() => soltar(0), 5000); // nunca deixa o André esperando
  sessaoAudio("playback");
  yt.tocar(45).then(ok => {
    if (ok) { ytFundo = true; soltar(2600); return; } // o riff entra e a voz vem por cima
    return spotify.tocarAbertura({ abrirApp: false }).then(res => {
      if (res === "tocando") { spotifyFundoAte = Date.now() + 5 * 60000; soltar(2200); } else soltar(0);
    });
  }).catch(() => soltar(0));
}
let perguntaInterrompida = "";
document.addEventListener("visibilitychange", () => {
  if (document.hidden && ouvindo && rec) { // telefone tocou no meio da pergunta: guarda o que ouviu e NÃO envia pela metade
    perguntaInterrompida = juntarFala(recTxt, recInter);
    recParado = true; recEnviado = true; try { rec.abort(); } catch { /* */ } ouvindo = false; desligarMedidor(); vozid.pararCaptura(true); $("bMic").classList.remove("segurando");
    $("conversa").querySelector(".msg.ao-vivo")?.remove(); estado("pronto");
    registrarSituacao("interrompido_ouvindo", { ouvido: perguntaInterrompida.slice(0, 300) });
    return;
  }
  if (!document.hidden && perguntaInterrompida) {
    const p = perguntaInterrompida; perguntaInterrompida = "";
    $("texto").value = p;
    responder(`Você foi interrompido no meio da pergunta, André. Eu tinha ouvido: "${p}". Se estava completa, é só tocar em enviar; se não, toca no microfone que eu continuo de onde parou.`);
    return;
  }
  if (!document.hidden && esperarVolta) { sessaoAudio("playback"); soltarFala(900); return; }
  // saiu no meio da fala (ligação, outro app): para agora e repete a resposta inteira quando ele voltar (09/12)
  if (document.hidden && !prenderFala && (voz.falando() || ("speechSynthesis" in window && speechSynthesis.speaking)) && ultimaFala) {
    const t = ultimaFala; falaId++; voz.parar(); if ("speechSynthesis" in window) speechSynthesis.cancel();
    falaPresa = t; esperarVolta = true; estado("pronto");
  }
});
/** 🔊 em cada resposta: o André toca e o JARVIS fala aquela resposta (mesmo com o som desligado). */
function ouvirResposta(texto) {
  calar(); const v = vozLigada; vozLigada = true; liberarVoz?.();
  const ok = falar(texto); vozLigada = v; if (!ok) legenda("Não consegui falar agora, André.");
}
// Voz: a 1ª frase sai sozinha (começa a falar rápido); o resto vai em blocos de até ~260 caracteres. Menos pedidos ao
// servidor = sem fila no limite da Azure (20 por minuto na camada gratuita) e fala mais contínua, sem pausas entre frases.
function blocosVoz(fs) {
  if (fs.length <= 2) return fs;
  const out = [fs[0]]; let atual = "";
  for (const f of fs.slice(1)) { if (atual && (atual + " " + f).length > 260) { out.push(atual); atual = f; } else atual = atual ? atual + " " + f : f; }
  if (atual) out.push(atual);
  return out;
}
// Voz neural (ElevenLabs) quando ativa; se falhar, termina a fala na voz do aparelho.
let ultimaFala = "";
function falar(texto) {
  if (!vozLigada) return false;
  if (document.hidden) { registrarSituacao("resposta_segurada", { tamanho: texto.length }); falaPresa = texto; esperarVolta = true; legenda(frases(texto)[0] || ""); estado("pronto"); return true; } // telefone tocou / saiu do app: fala quando voltar
  ultimaFala = texto;
  if (prenderFala) { falaPresa = texto; legenda(frases(texto)[0] || ""); return true; } // a música do bom dia entra primeiro
  if (!voz.ligada()) return falarAparelho(texto);
  const id = ++falaId, partes = blocosVoz(frases(texto));
  pausarSentinela(); sessaoAudio("playback"); estado("falando");
  if (ytFundo) yt.volume(16); // a música abaixa para a voz (onde o aparelho deixa)
  if (!ackAtivo && "speechSynthesis" in window) speechSynthesis.cancel();
  const pulso = setInterval(() => { if (voz.falando()) planeta.pulso(.45 + Math.random() * .4); }, 170);
  voz.falar(partes, { esperar: ackAtivo,
    aoComecar: p => { marcarFala("resp"); if (id === falaId) { estado("falando"); legenda(p); } },
    aoTerminar: () => { clearInterval(pulso); ackAtivo = false; if (id === falaId) aoTerminarFala(); },
    aoFalhar: (resto, e) => { clearInterval(pulso); ackAtivo = false; db.registrarErro("voz-neural", String(e?.message || e), VER_J);
      if (id === falaId) { legenda(resto.join(" ")); setTimeout(() => { if (id === falaId) aoTerminarFala(); }, 2500); } } }); // identidade: não troca de voz
  return true;
}
// Tempo real que o André sente (09/12): do fim da fala dele até a 1ª palavra do JARVIS (o "um instante" e a resposta).
// Fica em notas_internas "jarvis_latencias" (últimas 300); o estudo da noite olha a média e o pior caso (P95).
function marcarFala(tipo) {
  if (!medida) return;
  const ms = Date.now() - medida.fim;
  if (tipo === "ack") { if (medida.ack == null) medida.ack = ms; return; }
  const m = medida; medida = null;
  if (db.getModo() !== "supabase" || ms > 600000) return;
  filaSit = filaSit.then(async () => {
    const nota = D().notas_internas?.find(x => x.chave === "jarvis_latencias");
    let l = []; try { l = JSON.parse(nota?.texto || "[]"); } catch { /* */ }
    l.push({ em: new Date().toISOString().slice(0, 16), ack: m.ack ?? null, resp: ms, fim: m.por, tom: m.tom || undefined, pal: m.palavras, ap: trava.aparelho(), v: VER_J });
    await db.salvarMuitos("notas_internas", [{ chave: "jarvis_latencias", texto: JSON.stringify(l.slice(-300)), atualizado_em: new Date().toISOString() }], "chave");
  }).catch(() => {});
}
function falarAparelho(texto) {
  if (!vozLigada || !("speechSynthesis" in window) || !vozPt) return false; // sem a voz definida: só texto
  const cancelou = !ackAtivo && (speechSynthesis.speaking || speechSynthesis.pending);
  if (!ackAtivo) speechSynthesis.cancel(); // um "um instante" em andamento termina antes da resposta
  const id = ++falaId, partes = frases(texto);
  pausarSentinela(); sessaoAudio("playback");
  estado("falando"); // o globo já muda de cor ao começar a responder
  let comecou = false;
  setTimeout(() => { // fala não saiu: não fica travado e registra para diagnóstico
    if (id === falaId && !comecou && !speechSynthesis.speaking) {
      aoTerminarFala();
      db.registrarErro("voz", `fala não saiu (vozes ${speechSynthesis.getVoices().length}, voz ${vozPt?.name || "-"}, liberada ${vozLiberada}, audioSession ${navigator.audioSession ? navigator.audioSession.type : "não"})`, VER_J);
    }
  }, 6000);
  try { speechSynthesis.resume(); } catch { /* */ }
  // no iPhone, falar logo depois de cancelar perde a fala: espera um instante
  setTimeout(() => partes.forEach((p, i) => {
    const u = new SpeechSynthesisUtterance(p);
    u.lang = "pt-BR"; if (vozPt) u.voice = vozPt; u.rate = ritmoVoz(1.05); u.pitch = tomVoz();
    u.onstart = () => { comecou = true; marcarFala("resp"); if (id === falaId) { estado("falando"); legenda(p); planeta.pulso(.8); } };
    u.onboundary = () => planeta.pulso(.6); // cada palavra dá um pulso no planeta
    u.onerror = () => { if (id === falaId) aoTerminarFala(); };
    if (i === partes.length - 1) u.onend = () => { if (id === falaId) aoTerminarFala(); };
    speechSynthesis.speak(u);
  }), cancelou && ehIOS ? 150 : 0);
  return true;
}
/** Resposta curta imediata enquanto o pedido demora (o JARVIS não fica mudo). */
function falarAck(t) {
  if (!vozLigada) return;
  if (voz.ligada()) {
    ackAtivo = true; pausarSentinela(); sessaoAudio("playback");
    voz.falar([t], { rapido: true, aoComecar: () => marcarFala("ack"), aoTerminar: () => { ackAtivo = false; }, aoFalhar: () => { ackAtivo = false; } });
    return;
  }
  falarAckAparelho(t);
}
function falarAckAparelho(t) {
  if (!vozLigada || !("speechSynthesis" in window) || !vozPt) return;
  const u = new SpeechSynthesisUtterance(t); u.lang = "pt-BR"; if (vozPt) u.voice = vozPt; u.rate = ritmoVoz(1.08); u.pitch = tomVoz();
  ackAtivo = true; u.onstart = () => marcarFala("ack"); u.onend = u.onerror = () => { ackAtivo = false; };
  pausarSentinela(); sessaoAudio("playback"); speechSynthesis.cancel(); setTimeout(() => speechSynthesis.speak(u), ehIOS ? 120 : 0);
}
/** Interrompe o JARVIS no meio da fala. */
function calar() {
  if (ytFundo) { ytFundo = false; yt.parar(); }
  const neural = voz.falando(), aparelho = "speechSynthesis" in window && (speechSynthesis.speaking || speechSynthesis.pending);
  if (!neural && !aparelho) return false;
  if (!ackAtivo && ultimaFala) registrarSituacao("cortou_a_fala", { tamanho: ultimaFala.length, inicio: ultimaFala.slice(0, 160) }); // longa demais? fora de hora?
  falaId++; ackAtivo = false; prenderFala = false; falaPresa = null; esperarVolta = false; clearTimeout(soltaTimer); interrompidoEm = Date.now(); voz.parar(); trilhaNaFala = false; trilha.parar(.6); if ("speechSynthesis" in window) speechSynthesis.cancel(); escutarDepois = false; legenda(""); estado("pronto"); retomarSentinela();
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

// Microfone como no WhatsApp: tocar e soltar → ouve e para sozinho quando você termina de falar (ou toque de novo);
// segurar → ouve enquanto estiver segurando e, ao soltar, envia na hora.
// NUNCA cortar o André: a fala só é dada por encerrada depois de um silêncio de verdade.
// - 4,2 s sem nenhuma palavra nova depois de ele falar algo; se a frase termina "pendurada" ("e", "de", "que", "para",
//   "tipo", "então"…), ele ainda está pensando: espera 7 s.
// - Soltar o microfone depois de segurar NÃO corta: ele segue ouvindo e só envia quando o André parar de falar.
// - Depois de responder, NÃO reabre o microfone sozinho: só ouve quando o André toca (pedido de 08/12).
// - Antes de ele começar a falar, espera até 12 s.
// - O iPhone desliga o reconhecimento sozinho nas pausas: religamos (por até 3 minutos de fala) juntando o texto.
let recTxt = "", recInter = "", recSegurando = false, recSilencio = null, recEnviado = false;
let recBase = "", recParado = false, recReinicios = 0, recInicio = 0, recUltimaFala = 0;
let escutaAuto = false, ultimaEnviada = { t: "", em: 0 }; // microfone reaberto sozinho depois da resposta: se ele não falar em 8 s, fecha quieto
// Ouvir mais esperto (09/12, palestras de voz da AI Engineer): o fim da fala é decidido pelo SENTIDO, não só pelo silêncio.
// Pergunta que o aparelho já fechou com "?" e não ficou pendurada vai em 2,3 s; frase fechada com ponto, 3,2 s;
// o resto continua com a calma de 4,2 s, e frase pendurada ("e também…") espera 7 s.
const PAUSA_PERGUNTA = 2300, PAUSA_FRASE = 3200;
let recFimPor = "", medida = null, falaPrep = null, tomFala = "", visitante = null;
// Só a voz do André (09/12): cada trecho que o reconhecimento fecha é conferido com a impressão de voz dele.
// Conversa paralela, TV ou outra pessoa no meio da frase: o trecho é tirado da pergunta.
let trechosVoz = [], teveAndre = false, ultimaVozAndre = 0; // qual regra encerrou a fala; tempo real do fim da fala até a 1ª palavra do JARVIS
const PAUSA_FIM = 4200, PAUSA_PENSANDO = 7000, ESPERA_INICIO = 12000, ESPERA_AUTO = 8000, FALA_MAX = 180000; // calma (08/12): pausa de respiração não é fim
const FIM_PENDURADO = /\b(e|de|da|do|das|dos|que|para|pra|pro|com|em|no|na|nos|nas|o|a|os|as|um|uma|mas|ou|se|porque|quando|como|onde|qual|quais|tipo|entao|ai|tambem|sobre|ate|sem|por|pelo|pela|meu|minha|seu|sua|isso|esse|essa|eh|hum|ah|e ai)\s*$/;
function armarSilencio() {
  clearTimeout(recSilencio);
  if (recSegurando) return;
  const tudo = juntarFala(recTxt, recInter);
  const n = tudo ? tudo.split(/\s+/).length : 0, pend = tudo && FIM_PENDURADO.test(sem(tudo).replace(/[?!.,]+$/, ""));
  let tipo = !tudo ? "sem_fala" : pend ? "pendurado" : (/\?\s*$/.test(tudo) && n >= 3) ? "pergunta" : (/[.!]\s*$/.test(tudo) && n >= 4) ? "frase" : "pausa";
  if (tipo === "pausa" && n >= 3) { const f = vozid.finalAoVivo(); if (f === "descendo") tipo = "pausa_desce"; else if (f === "subindo") tipo = "pausa_sobe"; } // a entonação decide: voz caindo = concluiu; subindo = perguntou
  const espera = { sem_fala: escutaAuto ? ESPERA_AUTO : ESPERA_INICIO, pendurado: PAUSA_PENSANDO, pergunta: PAUSA_PERGUNTA, frase: PAUSA_FRASE, pausa: PAUSA_FIM, pausa_desce: PAUSA_FRASE, pausa_sobe: PAUSA_PERGUNTA }[tipo];
  recSilencio = setTimeout(() => { recFimPor = tipo; pararOuvir(); }, espera);
}
function pararOuvir() {
  recParado = true;
  clearTimeout(recSilencio);
  if (!rec || !ouvindo) return;
  try { rec.stop(); } catch { /* */ }
  setTimeout(() => { if (ouvindo && !recEnviado) fimOuvir(); }, 2500); // espera o resultado final do aparelho; se ele não avisar, envia assim mesmo
}
const RE_FRAGMENTO = /^\s*(e|ok|okay|top|ta|tah|hum|hmm|ah|eh|e ai|entao|tipo|assim|me|me passe|me passa|me fala|me fale|me diz|me diga|me mostra|me mostre|quero|qual|o|a|os|as|de|do|da|que|pra|para)[\s.!?,]*$/;
function fimOuvir() {
  ouvindo = false; clearTimeout(recSilencio); desligarMedidor(); $("bMic").classList.remove("segurando");
  const tudo = juntarFala(recTxt, recInter);
  const grav = vozid.pararCaptura(ehIOS); falaPrep = null; // no iPhone o microfone fecha logo (não atrapalha a voz do JARVIS)
  if (grav && tudo && !recEnviado) falaPrep = vozid.prepararFala(grav, tudo.split(/\s+/).length).then(p => {
    if (p.mudo) { vozid.marcarCaptura("falhou"); registrarSituacao("captura_de_voz_muda", { aparelho: trava.aparelho() }); } // o aparelho não deixa captar junto com o reconhecimento
    else vozid.marcarCaptura("ok");
    return p;
  }).catch(() => null);
  const auto = escutaAuto; escutaAuto = false;
  if (tudo && !recEnviado && ultimaEnviada.t && Date.now() - ultimaEnviada.em < (auto ? 120000 : 20000)) { // o iPhone devolveu a pergunta anterior
    const a = palavras(ultimaEnviada.t), b = palavras(tudo), comum = b.filter(w => a.includes(w)).length;
    if (b.length >= 3 && comum / b.length >= 0.75) { recEnviado = true; $("conversa").querySelector(".msg.ao-vivo")?.remove(); estado("pronto"); retomarSentinela(); return; }
  }
  if (auto && tudo && !recEnviado && RE_FRAGMENTO.test(sem(tudo))) { recEnviado = true; $("conversa").querySelector(".msg.ao-vivo")?.remove(); estado("pronto"); retomarSentinela(); return; } // barulho na escuta automática: ignora quieto
  if (tudo && !recEnviado && RE_FRAGMENTO.test(sem(tudo))) { // "ok", "e", "top", "me passe": pedaço solto, não vira pergunta
    recEnviado = true; registrarSituacao("fragmento_nao_enviado", { ouvido: tudo.slice(0, 60) });
    $("conversa").querySelector(".msg.ao-vivo")?.remove(); $("texto").value = /^(me |)(passe|passa|fala|fale|diz|diga|mostra|mostre)/.test(sem(tudo)) ? tudo + " " : "";
    legenda("Peguei só “" + tudo + "”. Toque no microfone e complete, André."); setTimeout(() => legenda(""), 6000);
    estado("pronto"); retomarSentinela(); return;
  }
  if (tudo && !recEnviado && trechosVoz.length) { recEnviado = true; filtrarOutrasVozes(tudo); return; }
  if (tudo && !recEnviado) { recEnviado = true; medida = { fim: recUltimaFala || Date.now(), por: recFimPor || "toque", palavras: tudo.split(/\s+/).length }; recFimPor = ""; enviar(tudo, { voz: true }); }
  else if (estadoAtual === "ouvindo") { $("conversa").querySelector(".msg.ao-vivo")?.remove(); estado("pronto"); retomarSentinela(); }
}
/** Tira da pergunta os trechos ditos por outra voz (com o André falando também). Só outra voz: segue o fluxo do intruso. */
async function filtrarOutrasVozes(tudo) {
  const trs = trechosVoz; trechosVoz = [];
  await comPrazo(Promise.all(trs.map(t => t.p)), 1500);
  const outros = trs.filter(t => t.quem === "outro" && t.txt), andre = trs.some(t => t.quem === "andre");
  let txt = tudo;
  if (andre && outros.length) {
    for (const t of outros) { const re = new RegExp(t.txt.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+"), "i"); txt = txt.replace(re, " "); }
    txt = txt.replace(/\s+/g, " ").trim();
    registrarSituacao("outra_voz_ignorada", { trechos: outros.length, ficou: txt.slice(0, 200), notas: outros.map(t => t.score) });
  }
  if (!txt) { $("conversa").querySelector(".msg.ao-vivo")?.remove(); estado("pronto"); retomarSentinela(); return; }
  medida = { fim: recUltimaFala || Date.now(), por: recFimPor || "toque", palavras: txt.split(/\s+/).length }; recFimPor = "";
  enviar(txt, { voz: true, andreOuvido: andre });
}
function ouvir(op = {}) {
  if (!Rec) return responder("Este navegador não tem reconhecimento de voz. Use o Safari ou o Chrome, ou digite a pergunta.");
  if (ouvindo) { pararOuvir(); return; }
  liberarVoz(); // o toque no microfone libera a voz no iPhone
  avisarEmUso(); // os outros aparelhos abertos param de ouvir
  calar();
  pausarSentinela(); sessaoAudio("play-and-record");
  if (!op.auto) escutaAuto = false;
  recTxt = ""; recInter = ""; recEnviado = false; recSegurando = !!op.segurar; recFimPor = ""; recUltimaFala = 0;
  trechosVoz = []; teveAndre = false; ultimaVozAndre = 0;
  recBase = (op.inicio || "").trim(); recTxt = recBase; recParado = false; recReinicios = 0; recInicio = Date.now();
  if (recBase) $("texto").value = recBase;
  iniciarRec();
  if (vozid.capturaPermitida()) vozid.iniciarCaptura().catch(() => {}); // voz e entonação (09/12): capta junto, só enquanto escuta
}
// Um "ouvido" só para a sessão inteira (08/12): criar um reconhecimento novo a cada toque (e a cada pausa da fala) fazia
// o iPhone pedir a permissão do microfone de novo. Reaproveitando o mesmo, ele pede no máximo uma vez por abertura do app.
let recUnico = null;
// O iPhone, ao religar o mesmo reconhecimento, às vezes devolve de novo o que já tinha ouvido ("já me passa… já me passa…").
// Junta sem repetir: sobreposição entre o fim do que já tinha e o começo do novo, e frase inteira dobrada vira uma só.
function juntarFala(base, novo) {
  base = (base || "").trim(); novo = (novo || "").trim();
  if (!base) return semDobra(novo); if (!novo) return semDobra(base);
  const b = sem(base), n = sem(novo);
  if (n.startsWith(b)) return semDobra(novo);
  if (b.endsWith(n) || b.includes(n)) return semDobra(base);
  const pb = base.split(/\s+/), pn = novo.split(/\s+/);
  for (let k = Math.min(pb.length, pn.length); k >= 2; k--) // maior sobreposição de palavras
    if (sem(pb.slice(-k).join(" ")) === sem(pn.slice(0, k).join(" "))) return semDobra(pb.concat(pn.slice(k)).join(" "));
  return semDobra(base + " " + novo);
}
const chaveFala = ws => sem(ws.join(" ")).replace(/[^\p{L}\p{N} ]/gu, "").replace(/\s+/g, " ").trim();
function semDobra(t) {
  const p = t.trim().split(/\s+/);
  for (let n = Math.floor(p.length / 2); n >= 3; n--) // trecho de 3+ palavras repetido em seguida
    for (let i = 0; i + 2 * n <= p.length; i++)
      if (chaveFala(p.slice(i, i + n)) === chaveFala(p.slice(i + n, i + 2 * n))) return semDobra(p.slice(0, i + n).concat(p.slice(i + 2 * n)).join(" "));
  return t;
}
function conferirTrecho(r0, i, r) {
  if (!vozid.cadastrada() || !vozid.capturando()) return;
  const mapa = r0.__trechos ||= new Map(); let tr = mapa.get(i);
  if (!tr) { tr = { t0: performance.now() }; mapa.set(i, tr); }
  if (!r.isFinal || tr.txt != null) return;
  tr.txt = String(r[0].transcript || "").trim(); tr.t1 = performance.now();
  if (tr.txt.split(/\s+/).length < 2) return;
  const g = vozid.trecho(tr.t0 - 1500, tr.t1);
  tr.p = vozid.quemFalou(g).then(v => {
    tr.quem = v.quem; tr.score = v.score;
    if (v.quem === "andre") { teveAndre = true; ultimaVozAndre = performance.now(); }
    else if (v.quem === "outro" && teveAndre && ouvindo && performance.now() - ultimaVozAndre > 2500) { recFimPor = "outra_voz"; pararOuvir(); } // ele já falou e agora só tem outra voz: encerra a escuta
    return v;
  }).catch(() => null);
  trechosVoz.push(tr);
}
function iniciarRec() {
  rec = recUnico = recUnico || new Rec(); rec.__trechos = new Map(); rec.lang = "pt-BR"; rec.interimResults = true; rec.continuous = true; rec.maxAlternatives = 1;
  rec.onstart = () => { if (!ouvindo) { ouvindo = true; estado("ouvindo"); ligarMedidor(); } armarSilencio(); };
  rec.onresult = e => {
    let fin = "", inter = "";
    for (let i = 0; i < e.results.length; i++) { const r = e.results[i]; if (r.isFinal) fin += r[0].transcript + " "; else inter += r[0].transcript + " "; conferirTrecho(rec, i, r); }
    recTxt = juntarFala(recBase, fin); recInter = inter.trim();
    if (recInter && sem(recTxt).endsWith(sem(recInter))) recInter = "";
    const tudo = juntarFala(recTxt, recInter);
    $("texto").value = tudo; if (tudo) falaAoVivo(tudo);
    recUltimaFala = Date.now(); planeta.pulso(.3); armarSilencio();
  };
  rec.onerror = e => { if (e.error === "audio-capture" && vozid.capturaPermitida()) { vozid.marcarCaptura("falhou"); vozid.fecharCaptura(); registrarSituacao("captura_de_voz_conflito", { aparelho: trava.aparelho() }); return; } // o reconhecimento brigou com a captação: desliga a captação neste aparelho e religa a escuta
    if (e.error === "not-allowed") { recParado = true; if (escutaAuto) { escutaAuto = false; estado("pronto"); retomarSentinela(); return; } responder("Preciso de permissão do microfone para ouvir você."); } }; // escuta automática bloqueada: fica quieto
  rec.onend = () => {
    // o aparelho encerrou sozinho, mas o André ainda não terminou (a pausa de fim não passou): continua ouvindo
    if (!recParado && ouvindo && !recEnviado && Date.now() - recInicio < FALA_MAX && recReinicios < 120) {
      recReinicios++; recBase = juntarFala(recTxt, recInter); recTxt = recBase; recInter = "";
      try { iniciarRec(); return; } catch { /* não deu para religar: envia o que tem */ }
    }
    fimOuvir();
  };
  try { rec.start(); } catch {
    // ainda estava encerrando a escuta anterior: termina ela e começa de novo num instante (sem novo pedido de permissão)
    try { rec.abort(); } catch { /* */ }
    setTimeout(() => { try { rec.start(); } catch { if (!recBase) fimOuvir(); else if (!recEnviado) fimOuvir(); } }, 250);
  }
}

// ---------------- modo sentinela: fica ouvindo e responde quando ouve "Jarvis" ----------------
// ---------------- aparelhos independentes (Mac × iPhone) ----------------
// Quando o André usa o JARVIS num aparelho, os outros que estiverem abertos ficam quietos por 2 minutos:
// não ouvem (microfone e sentinela parados) e não leem avisos em voz alta. Cada aparelho usa o próprio microfone.
const ID_APARELHO = localStorage.getItem("jarvis_id_aparelho") || (() => { const id = (crypto.randomUUID?.() || String(Math.random()).slice(2)); localStorage.setItem("jarvis_id_aparelho", id); return id; })();
let canalAparelhos = null, outroEmUsoAte = 0, ultimoAvisoUso = 0;
const outroEmUso = () => Date.now() < outroEmUsoAte;
async function ligarCanalAparelhos() {
  if (db.getModo() !== "supabase" || canalAparelhos) return;
  const cli = await db.supabase();
  canalAparelhos = cli.channel("jarvis-aparelhos", { config: { broadcast: { self: false } } })
    .on("broadcast", { event: "em-uso" }, ({ payload }) => {
      if (!payload || payload.id === ID_APARELHO) return;
      outroEmUsoAte = Date.now() + 120000;
      pausarSentinela();
      if (ouvindo && rec) { recParado = true; recEnviado = true; try { rec.abort(); } catch { /* */ } ouvindo = false; desligarMedidor(); vozid.pararCaptura(true); $("conversa").querySelector(".msg.ao-vivo")?.remove(); estado("pronto"); }
    }).subscribe();
}
function avisarEmUso() {
  outroEmUsoAte = 0; // quem está sendo usado agora é este aparelho
  if (!canalAparelhos || Date.now() - ultimoAvisoUso < 5000) return;
  ultimoAvisoUso = Date.now();
  try { canalAparelhos.send({ type: "broadcast", event: "em-uso", payload: { id: ID_APARELHO, aparelho: trava.aparelho() } }); } catch { /* */ }
}

let sentinela = false, recSent = null, sentPausada = false;
function iniciarSentinela() {
  if (!sentinela || sentPausada || recSent || !Rec) return;
  if (outroEmUso()) { setTimeout(iniciarSentinela, outroEmUsoAte - Date.now() + 500); return; } // o André está usando outro aparelho
  recSent = new Rec(); recSent.lang = "pt-BR"; recSent.continuous = true; recSent.interimResults = false;
  recSent.onresult = e => {
    const frase = e.results[e.results.length - 1][0].transcript;
    const m = sem(frase).match(/(?:jarvis|jarviz|jervis|djarvis)[\s,.!?]*(.*)$/);
    if (!m) return;
    planeta.pulso(1);
    // não envia o pedaço que o aparelho fechou numa pausa: continua ouvindo até o André terminar de verdade
    pausarSentinela();
    setTimeout(() => { if (!ouvindo) ouvir({ inicio: m[1].trim().length > 2 ? m[1] : "" }); }, 150);
  };
  recSent.onend = () => { recSent = null; if (sentinela && !sentPausada) setTimeout(iniciarSentinela, 400); };
  recSent.onerror = e => { if (e.error === "not-allowed") { alternarSentinela(false); responder("Preciso de permissão do microfone para o modo sentinela."); } };
  try { recSent.start(); } catch { recSent = null; }
}
function pausarSentinela() { sentPausada = true; if (recSent) { try { recSent.abort(); } catch { /* */ } recSent = null; } }
function retomarSentinela() { if (reuniao) return; sentPausada = false; if (sentinela) setTimeout(iniciarSentinela, 500); }
function alternarSentinela(liga) {
  sentinela = liga;
  $("bSent").classList.toggle("off", !liga);
  if (liga) { sentPausada = false; iniciarSentinela(); responder("Modo sentinela ativado. Diga “Jarvis” e a sua pergunta."); }
  else { pausarSentinela(); estado("pronto"); }
}

let escutarDepois = false, conversaNova = false, ackEspecial = "";
const ACKS = ["Deixa comigo, André.", "Um segundinho, André.", "Já vejo isso, André.", "Certo, André."];
// ---------------- anexos: foto, vídeo, PDF e arquivos vão para o Claude analisar (como no app do Claude) ----------------
let anexosSel = [];
function mostrarAnexos() {
  const el = $("anexosSel"); el.hidden = !anexosSel.length;
  el.innerHTML = anexosSel.map((f, i) => `<span class="ax"><span>${f.type.startsWith("image/") ? "🖼" : f.type.startsWith("video/") ? "🎬" : f.type === "application/pdf" ? "📄" : "📎"} ${esc(f.name)}</span><button type="button" data-i="${i}" title="Tirar">✕</button></span>`).join("");
  el.querySelectorAll("button").forEach(b => b.onclick = () => { anexosSel.splice(+b.dataset.i, 1); mostrarAnexos(); });
}
async function subirAnexos(lista) {
  const cli = await db.supabase(), out = [];
  for (const f of lista) {
    const nome = f.name.normalize("NFD").replace(/[^\w.\-]+/g, "_").slice(-80);
    const caminho = `${conv.id}/${Date.now()}-${nome}`;
    const { error } = await cli.storage.from("jarvis-anexos").upload(caminho, f, { contentType: f.type || "application/octet-stream", upsert: false });
    if (error) throw new Error("não consegui enviar " + f.name + ": " + error.message);
    out.push({ caminho, nome: f.name, tipo: f.type || "", tamanho: f.size });
  }
  return out;
}
// TOM DE CONVERSA EM TUDO (pedido do André, 08/12): quando a resposta foi montada pelo próprio app (avisos, agenda, tarefas,
// propostas, status…), o cérebro a reescreve no jeito JARVIS — parceiro, natural, com humor leve — usando SÓ aqueles dados.
// Comandos rápidos (música, abrir telas) e tudo de segurança ficam de fora. Se o Mac não responder em 25 s, vale a resposta pronta.
let respostaDoCerebro = false;
const NAO_CONVERSAR = /(repit|repet|telefone tocou|nao ouvi|reuniao|painel|dashboard|seguranca|codigo|senha|coacao|emergencia|intrus|tentativa|acesso indevido|contato de|biometria)/;
async function emTomDeConversa(txt, r) {
  if (respostaDoCerebro || typeof r !== "string" || db.getModo() !== "supabase") return r;
  if (r.length < 90 && !/[•\n]/.test(r)) return r; // resposta curta de comando: já é rápida e direta
  if (NAO_CONVERSAR.test(sem(txt)) || NAO_CONVERSAR.test(sem(r))) return r;
  if (!(await verPonte())) return r;
  const pedido = `${txt}\n\nRESPOSTA PRONTA DO JARVIS (dados já conferidos pelo app): ${r}\n\n` +
    "Responda ao André com ESSES dados, no seu jeito de sempre: tom de conversa, parceiro, natural, com uma tirada leve se couber. " +
    "Use só o que está acima (não invente nem traga outros assuntos), fale corrido como numa conversa (sem lista com marcadores), próximo, caloroso e engraçado, cuidando dele (1 a 4 frases). Sem markdown.";
  const r2 = await Promise.race([
    perguntarPonte(pedido, { historico: hist.slice(-6), contexto: "", profundo: false }).catch(() => null),
    new Promise(ok => setTimeout(() => ok(null), 12000)),
  ]);
  return r2 || r;
}
// ---------------- reconhecimento de voz (09/12): intruso, cadastro e registro ----------------
const comPrazo = (p, ms) => Promise.race([p, new Promise(r => setTimeout(() => r(null), ms))]).catch(() => null);
const RE_PEDIDO_SENSIVEL = /\b(aprov|autoriz|execut|pode fazer|pode seguir|manda ver|pag[aeo]|lanc|apag|exclu|remov|envi|transfer|libera|desbloque|senha|codigo)|^(sim|ok|pode|manda|faz)\b/;
function anotarVoz(v, txt) {
  if (db.getModo() !== "supabase" || !v || v.quem === "sem_cadastro") return;
  filaSit = filaSit.then(async () => {
    const nota = D().notas_internas?.find(x => x.chave === "jarvis_voz_scores");
    let l = []; try { l = JSON.parse(nota?.texto || "[]"); } catch { /* */ }
    l.push({ em: new Date().toISOString().slice(0, 16), s: v.score ?? null, q: v.quem, m: v.motivo || undefined, pal: txt.split(/\s+/).length, ap: trava.aparelho() });
    await db.salvarMuitos("notas_internas", [{ chave: "jarvis_voz_scores", texto: JSON.stringify(l.slice(-300)), atualizado_em: new Date().toISOString() }], "chave");
  }).catch(() => {});
}
async function avisarAndre(texto) {
  if (db.getModo() !== "supabase") return;
  try { const cli = await db.supabase(); await cli.from("jarvis_avisos").insert({ origem: "jarvis", titulo: "JARVIS · voz não reconhecida", texto: texto.slice(0, 1800), urgente: true }); } catch { /* */ }
}
function desafiarVoz(txt, v) {
  const hora = new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  visitante = { em: Date.now(), primeira: txt, score: v?.score };
  encerrarDepois = false; perguntaDoCerebro = false; aguardandoMais = false;
  registrarAcesso("voz_desconhecida", `semelhança ${v?.score} · disse: ${txt}`).catch(() => {});
  avisarAndre(`Às ${hora}, uma voz que não é a sua falou com o JARVIS (${trava.aparelho()}): "${txt.slice(0, 200)}". Eu perguntei quem é e não mostrei nada.`);
  escutarDepois = porVoz && !!Rec; if (escutarDepois) escutaAuto = true;
  responder("Não reconheci sua voz. Com quem eu falo, e por que está usando a plataforma do André?", txt);
}
async function tratarVisitante(txt) {
  avisarAndre(`A pessoa respondeu ao JARVIS: "${txt.slice(0, 300)}"`);
  registrarAcesso("voz_desconhecida_resposta", txt).catch(() => {});
  responder("Obrigado. Vou avisar o André. Pra continuar, preciso que ele confirme pelo " + trava.nomeBio() + ".", txt);
  await new Promise(r => setTimeout(r, 2500));
  if (await trava.confirmarForcado("liberar o JARVIS (voz não reconhecida)")) {
    registrarAcesso("voz_liberada_biometria", "biometria do André confirmada").catch(() => {});
    registrarSituacao("andre_voz_nao_reconhecida", { score: visitante?.score, fala: String(visitante?.primeira || "").slice(0, 200) });
    visitante = null;
    responder("Confirmado, André! Eu não tinha reconhecido sua voz agora há pouco (barulho, rouquidão ou outro microfone). Pode repetir o pedido que eu sigo.");
  } else if (!trava.emIntruso()) responder("Sem a confirmação do André eu não sigo. Ele já foi avisado.");
}
async function cadastroVoz() {
  if (!(await trava.confirmarForcado("cadastrar a sua voz"))) return "Sem o " + trava.nomeBio() + " eu não cadastro voz nenhuma, André.";
  setTimeout(abrirCadastroVoz, 400);
  respostaDoCerebro = true; // frase fixa do app (09/12): não passa pelo Claude, sai na hora e não muda a cada tentativa
  return vozid.cadastrada() ? "Abrindo o cadastro de novo, André: toque em gravar e leia cada frase." : "Abrindo o cadastro, André: toque em gravar e leia cada frase no seu jeito normal.";
}
function abrirCadastroVoz() {
  vozid.preparar().catch(() => {});
  const el = document.createElement("div");
  el.id = "cadastroVoz";
  el.style.cssText = "position:fixed;inset:0;z-index:9999;background:rgba(2,10,22,.96);color:#d8f3ff;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:18px;padding:28px;text-align:center;font:16px system-ui";
  el.innerHTML = `<small style="letter-spacing:.2em;opacity:.7">CADASTRO DA SUA VOZ · ${VER_J}</small><div id="cvPasso" style="opacity:.75"></div>
    <div id="cvFrase" style="font-size:1.35em;line-height:1.4;max-width:560px"></div>
    <div style="width:240px;height:8px;border-radius:4px;background:#0d2a40;overflow:hidden"><div id="cvNivel" style="height:100%;width:0;background:#4fd1ff;transition:width .08s"></div></div>
    <button id="cvGravar" type="button" style="font-size:1.1em;padding:14px 26px;border-radius:30px;border:1px solid #4fd1ff;background:#06324d;color:#fff">🎙 Gravar</button>
    <button id="cvCancelar" type="button" style="background:none;border:none;color:#8fb3c7;text-decoration:underline">cancelar</button>`;
  document.body.appendChild(el);
  const gravs = []; let i = 0, mic = null, acCad = null;
  const q = id => el.querySelector("#" + id);
  const soltarMic = () => { try { mic?.getTracks().forEach(t => t.stop()); acCad?.close(); } catch { /* */ } mic = null; acCad = null; };
  const liberarEscuta = () => { // o microfone tem que estar livre: para a escuta contínua e a captação
    escutaAuto = false; escutarDepois = false; pausarSentinela();
    if (ouvindo && rec) { recParado = true; recEnviado = true; try { rec.abort(); } catch { /* */ } ouvindo = false; desligarMedidor(); $("conversa").querySelector(".msg.ao-vivo")?.remove(); estado("pronto"); }
    vozid.fecharCaptura();
  };
  liberarEscuta();
  const mostrar = () => { q("cvPasso").textContent = `Frase ${i + 1} de ${vozid.FRASES_CADASTRO.length}`; q("cvFrase").textContent = "“" + vozid.FRASES_CADASTRO[i] + "”"; q("cvGravar").textContent = "🎙 Gravar frase " + (i + 1); q("cvGravar").disabled = false; };
  q("cvCancelar").onclick = () => { soltarMic(); el.remove(); retomarSentinela(); };
  q("cvGravar").onclick = async () => {
    calar(); liberarEscuta(); sessaoAudio("play-and-record"); q("cvGravar").disabled = true; q("cvGravar").textContent = "Ouvindo… leia a frase (pode falar com calma)";
    try {
      if (!acCad) acCad = new (window.AudioContext || window.webkitAudioContext)(); // criado no toque (o iPhone exige)
      if (acCad.state === "suspended") acCad.resume().catch(() => {});
      if (!mic) { if (ouvindo || voz.falando()) await new Promise(r => setTimeout(r, 500)); mic = await vozid.abrirMicrofone(); }
      gravs.push(await vozid.gravarFrase(5500, n => { q("cvNivel").style.width = Math.round(n * 100) + "%"; }, mic, acCad));
    } catch (e) {
      const nome = e?.name || "erro"; db.registrarErro("voz-cadastro", `${nome}: ${e?.message || e}`, VER_J); soltarMic();
      q("cvFrase").textContent = nome === "NotAllowedError" ? "O iPhone não deixou usar o microfone. Em Ajustes › Safari › Microfone (ou no aA da barra), permita para o JARVIS e toque em gravar de novo."
        : `O microfone estava ocupado (${nome}). Toque em gravar de novo.`;
      q("cvGravar").disabled = false; q("cvGravar").textContent = "🎙 Gravar frase " + (i + 1); return;
    }
    q("cvNivel").style.width = "0";
    if (++i < vozid.FRASES_CADASTRO.length) return mostrar();
    soltarMic(); q("cvPasso").textContent = ""; q("cvFrase").textContent = "Criando a sua impressão de voz…"; q("cvGravar").style.display = "none";
    let r; try { r = await vozid.cadastrar(gravs); } catch (e) { r = { ok: false, motivo: String(e.message || e) }; db.registrarErro("voz-cadastro", "processar: " + r.motivo, VER_J); }
    if (r.ok) {
      registrarAcesso("voz_cadastrada", "semelhança entre as frases: " + r.intra.join(", ")).catch(() => {});
      q("cvFrase").textContent = "Pronto! Agora eu reconheço a sua voz.";
      setTimeout(() => { el.remove(); retomarSentinela(); const ok = "Pronto, André! Sua voz tá cadastrada. A cada conversa eu reconheço melhor, e se outra pessoa falar comigo, eu pergunto quem é e te aviso.";
        hist.push({ role: "user", content: "(o André concluiu agora o cadastro da voz no app — as 6 frases foram gravadas com sucesso)" }, { role: "assistant", content: ok }); responder(ok); }, 1800);
    } else {
      q("cvFrase").textContent = "Não deu certo: " + r.motivo + ". Vamos de novo, num lugar mais silencioso?";
      gravs.length = 0; i = 0; q("cvGravar").style.display = ""; setTimeout(mostrar, 2600);
    }
  };
  mostrar();
}

let ultimoEnvio = { k: "", em: 0 };
async function enviar(txt, op = {}) {
  txt = (txt || "").trim();
  if (anexosSel.length && db.getModo() === "supabase") return enviarComAnexos(txt, op);
  if (!txt) return;
  { const k = sem(txt).replace(/[^a-z0-9 ]/g, "").trim(); // a mesma frase chegou duas vezes em 1 s (09/12): manda só uma
    if (k && k === ultimoEnvio.k && Date.now() - ultimoEnvio.em < 20000) return; ultimoEnvio = { k, em: Date.now() }; }
  porVoz = !!op.voz; calar(); // nova pergunta interrompe a fala anterior
  if (porVoz) ultimaEnviada = { t: txt, em: Date.now() };
  if (porVoz) txt = semDobra(txt); // iPhone às vezes manda a frase dobrada
  avisarEmUso();
  if (temPergunta() && Date.now() - conv.ultima > CONVERSA_PARADA_MS) encerrarConversa(); // passou o tempo: começa uma conversa nova
  $("texto").value = "";
  if (trava.emIntruso()) return;
  // 1º: código de coação / liberação / emergência (funciona mesmo sem biometria; a resposta não denuncia nada)
  const sg = await seg.verificarFala(txt);
  if (sg.tratado) { responder(sg.resposta, txt); return; }
  // 2º: Face ID/Touch ID — dentro de uma conversa em andamento não pede de novo; parado 3 min, confere
  conversaNova = !trava.verificadoAgora();
  if (!(await trava.confirmarPedido(txt))) { if (!trava.emIntruso()) msg("Pedido cancelado: identidade não confirmada.", "j"); return; }
  // 3º: voz (09/12) — é o André falando? E com que tom? (a voz nunca sai do aparelho)
  const prepP = porVoz ? falaPrep : null; falaPrep = null; tomFala = "";
  let verifP = null;
  if (prepP) {
    const prep = await comPrazo(prepP, 700);
    if (prep?.tom) { tomFala = prep.tom; if (medida) medida.tom = prep.tom; }
    if (!seg.emCoacao() && vozid.cadastrada()) verifP = prepP.then(p => p && vozid.verificar(p)).then(v => { if (v) anotarVoz(v, txt); return v; }).catch(() => null);
  }
  if (op.andreOuvido && verifP) verifP = verifP.then(v => v && v.quem === "outro" ? { ...v, quem: "incerto", motivo: "voz do André ouvida nos trechos" } : v);
  if (visitante && Date.now() - visitante.em > 10 * 60000) visitante = null;
  if (visitante && !seg.emCoacao()) { // alguém que não é o André está falando: só segue com a biometria dele
    const v = verifP ? await comPrazo(verifP, 3500) : null;
    if (v?.quem === "andre") { visitante = null; registrarAcesso("voz_reconhecida_de_novo", "o André voltou a falar").catch(() => {}); }
    else return tratarVisitante(txt);
  } else if (verifP && RE_PEDIDO_SENSIVEL.test(sem(txt))) { // aprovar, pagar, executar…: confere a voz ANTES
    const v = await comPrazo(verifP, 3000);
    if (v?.quem === "outro") return desafiarVoz(txt, v);
  }
  perguntasHoje++;
  mostrarPergunta(txt);
  estado("pensando");
  ackEspecial = ""; ackFeito = false; saudouAgora = false;
  const ack = setTimeout(() => { if (ackFeito) return; $("subEstado").textContent = ackEspecial ? "preparando o briefing…" : "verificando…"; if (porVoz || vozLigada) falarAck(ackEspecial || ACKS[perguntasHoje % ACKS.length]); }, 1000);
  const ack2 = setTimeout(() => { $("subEstado").textContent = "pesquisando e conferindo as fontes…"; if ((porVoz || vozLigada) && !ackEspecial) falarAck(umDe(["Tô cruzando as fontes aqui, André, só mais um pouquinho.", "Conferindo em mais de uma fonte pra não te passar nada errado.", "Validando as informações, já já te falo."])); }, 9000);
  const ack3 = setTimeout(() => { $("subEstado").textContent = "quase lá…"; if (porVoz || vozLigada) falarAck(umDe(["Tô quase terminando, André.", "Finalizando aqui, só um instante.", "Já tô montando a resposta, André."])); }, 24000);
  respostaDoCerebro = false;
  Promise.resolve().then(() => interpretar(txt)).then(r => emTomDeConversa(txt, r))
    .then(async r => {
      if (verifP && !visitante) { const v = await comPrazo(verifP, 2500); if (v?.quem === "outro") { clearTimeout(ack); clearTimeout(ack2); clearTimeout(ack3); calar(); return desafiarVoz(txt, v); } } // voz desconhecida: a resposta não aparece
      clearTimeout(ack); clearTimeout(ack2); clearTimeout(ack3);
      if (saudouAgora && r && !jaSaudou() && !/^(bom dia|boa tarde|boa noite)/i.test(r)) r = `${saudacao()}, André. ` + r; // cumprimentou junto com um pedido rápido
      if (r && typeof r === "string") { if (jaSaudou()) r = semSaudacao(r); else if (RE_SAUDA_INICIO.test(r)) marcarSaudou(); } // saudação só uma vez por conversa (08/12)
      saudouAgora = false; r = fecho(r); anotarOffline(txt, r); hist.push({ role: "user", content: txt }, { role: "assistant", content: r }); hist.splice(0, Math.max(0, hist.length - 12));
      escutarDepois = porVoz && !encerrarDepois && !!Rec; if (escutarDepois) escutaAuto = true; responder(r, txt); subEstado(); }) // conversa contínua (08/12): respondeu por voz, o microfone reabre sozinho e espera ele continuar
    .catch(e => { clearTimeout(ack); clearTimeout(ack2); clearTimeout(ack3); responder("Não consegui gravar agora (" + e.message + "). Tente de novo.", txt); });
}

async function enviarComAnexos(txt, op = {}) {
  const lista = anexosSel; anexosSel = []; mostrarAnexos();
  const pedido = txt || (lista.length > 1 ? "Analise esses arquivos pra mim." : "Analise esse arquivo pra mim.");
  porVoz = !!op.voz; calar(); avisarEmUso(); $("texto").value = "";
  if (trava.emIntruso()) return;
  if (!(await trava.confirmarPedido(pedido))) { msg("Pedido cancelado: identidade não confirmada.", "j"); return; }
  const rotulo = pedido + "\n📎 " + lista.map(f => f.name).join(", ");
  estado("pensando"); $("subEstado").textContent = "enviando " + (lista.length > 1 ? lista.length + " arquivos" : "o arquivo") + "…";
  try {
    const anexos = await subirAnexos(lista);
    $("subEstado").textContent = "o Claude está analisando…";
    let r = await cerebro(pedido, { anexos, cerebro: RE_CEREBRO.test(sem(pedido)) });
    r = fecho(r); hist.push({ role: "user", content: rotulo }, { role: "assistant", content: r }); hist.splice(0, Math.max(0, hist.length - 12));
    responder(r, rotulo); subEstado();
  } catch (e) { responder("André, " + (e.message || e) + ". Tenta de novo?", rotulo); }
}

// ---------------- início ----------------
function relogio() {
  const d = new Date();
  $("hora").textContent = d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  $("data").textContent = d.toLocaleDateString("pt-BR", { weekday: "long", day: "2-digit", month: "long" });
}
function conexao(txt, cls) { const el = $("conexao"); el.textContent = txt; el.className = "pill " + (cls || ""); }
async function registrarAcesso(evento, detalhe) {
  if (db.getModo() !== "supabase") return;
  const cli = await db.supabase();
  await cli.from("jarvis_acessos").insert({ evento, aparelho: trava.aparelho(), detalhe: String(detalhe || "").slice(0, 300) });
}
const opcoesTrava = usuario => ({ usuario, sair: db.sair, registrar: registrarAcesso,
  aoTravar: () => { if ("speechSynthesis" in window) speechSynthesis.cancel(); pausarSentinela(); },
  aoDestravar: () => retomarSentinela(),
  aoIntruso: () => { if ("speechSynthesis" in window) speechSynthesis.cancel(); if (rec) try { rec.abort(); } catch { /* */ }
    pausarSentinela(); escutarDepois = false; $("conversa").innerHTML = ""; $("briefing").hidden = true; estado("mudo"); },
  aoSairIntruso: () => { estado("pronto"); retomarSentinela(); responder("Bem-vindo de volta, André. A tentativa de acesso ficou registrada."); },
});
async function tentativasAcesso() {
  if (db.getModo() !== "supabase") return "Na demonstração não há registro de acessos.";
  const cli = await db.supabase();
  const { data, error } = await cli.from("jarvis_acessos").select("em,evento,aparelho,detalhe").neq("evento", "liberado").order("em", { ascending: false }).limit(5);
  if (error) throw new Error(error.message);
  if (!data.length) return "Nenhuma tentativa de acesso indevido registrada, André.";
  return `Últimas tentativas registradas:\n` + data.map(x => `• ${new Date(x.em).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })} · ${x.aparelho} · ${x.detalhe || x.evento}`).join("\n");
}
function telaAviso(html) { document.body.innerHTML = `<div class="aviso-tela">${html}</div>`; }

async function iniciar() {
  relogio(); setInterval(relogio, 15000);
  $("bVoz").classList.toggle("off", !vozLigada); $("bVoz").textContent = vozLigada ? "🔊" : "🔇";
  $("bNovaConv").onclick = () => novaConversaTopo();
  // caixa de conversa (09/12): ✕ fecha, e tocar fora dela também fecha (ela só aparece quando o André chama)
  $("bFecharConv").onclick = e => { e.stopPropagation(); calar(); encerrarConversa(false); };
  document.addEventListener("pointerdown", e => {
    if (!document.documentElement.classList.contains("conversando")) return;
    if (estadoAtual === "ouvindo" || estadoAtual === "pensando" || reuniao) return; // ouvindo ou pensando: não fecha no meio
    if (e.target.closest(".conversa-card, .dock, #form, #bNovaConv, #planeta, .cerebro-dica, dialog, .modal, .painel-gerado, #anexosSel")) return;
    calar(); encerrarConversa(false);
  });
  $("bVoz").onclick = () => { vozLigada = !vozLigada; localStorage.setItem("jarvis_voz", vozLigada ? "1" : "0");
    $("bVoz").classList.toggle("off", !vozLigada); $("bVoz").textContent = vozLigada ? "🔊" : "🔇";
    if (!vozLigada) calar(); estado(estadoAtual); };
  let micT0 = 0, micNovo = false;
  const mic = $("bMic");
  mic.addEventListener("pointerdown", e => {
    e.preventDefault(); micT0 = Date.now();
    if (ouvindo) { micNovo = false; return; }
    micNovo = true; mic.classList.add("segurando"); ouvir({ segurar: true });
  });
  const soltarMic = e => {
    if (!micT0) return; e.preventDefault();
    const segurou = Date.now() - micT0 > 450; micT0 = 0; mic.classList.remove("segurando");
    if (!micNovo) return pararOuvir();          // tocou de novo enquanto ouvia: para e envia
    if (segurou) { recSegurando = false; return armarSilencio(); } // segurou e soltou: não corta; envia quando ele parar de falar
    recSegurando = false; armarSilencio();      // toque rápido: segue ouvindo e para quando você terminar
  };
  ["pointerup", "pointercancel"].forEach(ev => mic.addEventListener(ev, soltarMic));
  mic.addEventListener("contextmenu", e => e.preventDefault());
  ["touchend", "click", "keydown"].forEach(ev => document.addEventListener(ev, liberarVoz, { passive: true }));
  ["touchend", "click", "keydown"].forEach(ev => document.addEventListener(ev, voz.desbloquear, { passive: true }));
  ["touchend", "click", "keydown"].forEach(ev => document.addEventListener(ev, trilha.desbloquear, { passive: true }));
  $("planeta").onclick = e => {
    const r = $("planeta").getBoundingClientRect();
    const id = planeta.agenteEm(e.clientX - r.left, e.clientY - r.top);
    if (planeta.arrastou()) return; // estava girando o cérebro
    if (id && id.startsWith("no:")) {
      const n = id.slice(3);
      if (e.pointerType === "touch" && planeta.selecionado() !== n) return planeta.selecionar(n); // iPhone: 1º toque mostra, 2º executa
      planeta.selecionar(null);
      return acoesNo[n] ? acoesNo[n]() : null;
    }
    if (planeta.getModo() === "cerebro" && planeta.selecionado()) return planeta.selecionar(null); // toque fora fecha o cartão
    if (id && e.pointerType === "touch" && planeta.selecionado() !== id) return planeta.selecionar(id); // iPhone: 1º toque amplia e mostra o nome, 2º abre
    if (id) planeta.selecionar(null);
    else if (planeta.selecionado()) return planeta.selecionar(null); // toque fora desmarca
    if (id && id.startsWith("cmd:")) return enviar(id.slice(4));
    const a = id && agentes().find(x => x.id === id);
    if (a) { if (trava.emIntruso()) return; if (seg.emCoacao()) return responder(fachada("status")); trava.confirmarPedido("status de " + a.nome).then(ok => ok && responder(a.fala, `Status: ${a.nome}`)); }
    else ouvir();
  };
  $("bSent").onclick = () => alternarSentinela(!sentinela);
  $("bFechar").onclick = e => { e.stopPropagation(); $("briefing").hidden = true; };
  $("briefing").onclick = e => e.stopPropagation();
  $("busca").onclick = () => $("texto").focus();
  document.querySelectorAll(".abas button").forEach(b => b.onclick = () => abrirAba(b.dataset.aba));
  const marcarModo = () => { const m = planeta.getModo(); document.querySelectorAll(".modo-vis button").forEach(b => b.classList.toggle("on", b.dataset.m === m));
    document.querySelector(".planeta-box").classList.toggle("disco-on", m === "disco"); };
  document.querySelectorAll(".modo-vis button").forEach(b => b.onclick = e => { e.stopPropagation(); planeta.setModo(b.dataset.m); marcarModo(); });
  marcarModo();
  $("wClima").onclick = () => carregarClima(true).then(c => { if (!c) responder(falaClima(null)); }).catch(() => {});
  document.addEventListener("keydown", e => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); $("texto").focus(); } });
  // Mac: segurar a barra de espaço = falar (solta e ele responde); Esc = interromper a fala
  const digitando = el => el && (/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || el.isContentEditable);
  let espaco = false;
  document.addEventListener("keydown", e => {
    if (e.key === "Escape" && calar()) { e.preventDefault(); return; }
    if (e.code !== "Space" || e.repeat || digitando(document.activeElement) || trava.emIntruso()) return;
    e.preventDefault(); espaco = true; calar(); if (!ouvindo) ouvir({ segurar: true });
  });
  document.addEventListener("keyup", e => { if (e.code === "Space" && espaco) { espaco = false; if (ouvindo && rec) setTimeout(pararOuvir, 250); } });
  $("legenda")?.addEventListener("click", () => calar());
  if (!Rec) $("bSent").style.display = "none";
  $("form").onsubmit = e => { e.preventDefault(); enviar($("texto").value); };
  $("bAnexo").onclick = () => $("arquivos").click();
  $("arquivos").onchange = e => { const fs = [...e.target.files].filter(f => f.size <= 200 * 1024 * 1024); if (fs.length < e.target.files.length) responder("André, arquivo acima de 200 MB eu não consigo receber; mandei só os outros.");
    anexosSel.push(...fs); e.target.value = ""; mostrarAnexos(); $("texto").focus(); };
  $("atalhos").innerHTML = [...(vozid.cadastrada() ? [] : ["Cadastrar minha voz"]), "Nova conversa", "Meus avisos", "Bom dia", "Checkup", "Calendário", "Objetivos", "Notícias", "Caixa do mês", "Fretes do mês", "Levíssima", "Bônus"]
    .map(a => `<button type="button">${a}</button>`).join("");
  $("atalhos").querySelectorAll("button").forEach(b => b.onclick = () => enviar(b.textContent));

  let demo = false;
  try { demo = new URLSearchParams(location.search).has("demo") || localStorage.getItem("gobbo_modo") === "demo"; } catch { /* */ }
  try {
    if (demo) { if (new URLSearchParams(location.search).has("trava")) { await trava.exigir(opcoesTrava("demo")); trava.vigiar(opcoesTrava("demo")); } else trava.dispensar();
      await db.iniciarDemo(); conexao("demonstração", "aviso"); }
    else {
      if (!(await db.bancoPronto())) {
        if (db.abrirCopia()) conexao("sem rede · última cópia", "aviso");
        else return telaAviso("Sem conexão com o servidor. <a href=''>Tentar de novo</a>");
      } else {
        const s = await db.sessaoAtual();
        if (!s) { location.replace("index.html?jarvis"); return; }
        const p = await db.meuPerfil();
        if (p?.papel !== "socio") return telaAviso("Acesso restrito aos sócios.");
        // Face ID / Touch ID antes de abrir qualquer dado
        await trava.exigir(opcoesTrava(p?.nome));
        trava.vigiar(opcoesTrava(p?.nome));
        await db.iniciarSupabase(); conexao("online · tempo real", "ok");
      }
    }
  } catch (e) {
    if (db.abrirCopia()) conexao("servidor falhou · última cópia", "aviso");
    else return telaAviso("Não consegui carregar os dados (" + esc(e.message) + "). <a href=''>Tentar de novo</a>");
  }
  spotify.iniciar({ db, pedir: pedirChave });
  setTimeout(() => yt.preparar().catch(() => {}), 1500);
  if (vozid.cadastrada()) setTimeout(() => vozid.preparar().catch(() => {}), 4000); // modelo de voz pronto antes da 1ª fala
  if (db.getModo() === "demo") window.__testeVoz = (grav, txt) => { falaPrep = vozid.prepararFala(grav, txt.split(/\s+/).length); return enviar(txt, { voz: true }); }; // só na demonstração: simula uma fala gravada // player oficial do YouTube pronto para o bom dia
  ["touchend", "click"].forEach(ev => document.addEventListener(ev, yt.destravar, { passive: true })); // 1º toque libera o som no iPhone
  spotify.tratarRetorno().then(r => { if (r) setTimeout(() => responder(r), 900); }).catch(() => {});
  seg.iniciar({ db, D, aparelho: trava.aparelho,
    aoCoacao: () => { document.documentElement.classList.add("coacao"); $("briefing").hidden = true; },
    aoLiberar: () => { document.documentElement.classList.remove("coacao"); desenhar(); },
    aoEmergencia: () => { if ("speechSynthesis" in window) speechSynthesis.cancel(); } });
  if (seg.emCoacao()) document.documentElement.classList.add("coacao");
  $("hud").classList.remove("carregando");
  desenhar();
  db.aoMudar(() => desenhar());
  // a caixa de conversa abre limpa (o resumo fica no cartão de briefing); só uma linha de sistema, que some na 1ª fala
  { const el = document.createElement("div"); el.className = "msg sis"; el.textContent = "Sistemas online. Diga “Jarvis” ou toque no microfone."; $("conversa").appendChild(el); }
  briefing();
  carregarClima(false).catch(() => {});
  voz.verificar().then(() => voz.preparar(frasesFixas())).catch(() => {});
  carregarEquipe().then(() => {
    atualizarCerebro();
    const q = new URLSearchParams(location.search).get("agente");
    const a = q && equipe.find(x => x.id === q);
    if (a) { definirAgente(a); msg(`Conversa direta com ${a.nome}, ${a.cargo}. Pode perguntar, André. Pra voltar, diga "volta pro Jarvis".`, "j"); }
  });
  $("agenteChip")?.addEventListener("click", () => { if (agenteAtivo) { const n = agenteAtivo.nome; definirAgente(null); msg(`Voltei, André! O ${n} segue no time.`, "j"); } });
  verificarCerebro(); setInterval(() => { ponteVistaEm = 0; verPonte(); }, 60000);
  setTimeout(enviarFilaOffline, 5000); // abriu o app: manda o que ficou guardado sem conexão
  carregarNoticias();
  // aviso que chega enquanto o André fala (ou o JARVIS pensa/fala) espera a vez: nunca atravessa a fala dele
  const responderQuandoLivre = (t, p, n = 0) => (ouvindo || (n < 80 && ["ouvindo", "pensando", "falando"].includes(estadoAtual)))
    ? setTimeout(() => responderQuandoLivre(t, p, n + 1), 1500) : responder(t, p);
  if (!seg.emCoacao()) avisos.iniciar({ db, responder: responderQuandoLivre, mostrar: t => { legenda(t); setTimeout(() => legenda(""), 7000); }, aparelho: trava.aparelho, outroEmUso }).catch(() => {});
  ligarCanalAparelhos().catch(() => {});
  navigator.serviceWorker?.addEventListener("message", ev => { if (ev.data?.tipo === "avisos") enviar("meus avisos"); });
  if (new URLSearchParams(location.search).has("avisos")) { history.replaceState(null, "", location.pathname); setTimeout(() => enviar("meus avisos"), 1200); }
  const q = new URLSearchParams(location.search).get("q");
  if (q) { history.replaceState(null, "", location.pathname + location.search.replace(/([?&])q=[^&]*&?/, "$1").replace(/[?&]$/, "")); enviar(q, { voz: true }); }
}
iniciar();
if ("serviceWorker" in navigator && location.protocol === "https:") navigator.serviceWorker.register("sw.js").catch(() => {});

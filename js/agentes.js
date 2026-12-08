// JARVIS · Equipe de agentes: organograma (holding → empresas → especialistas), reunião diária, conversa entre os
// agentes e propostas que só viram tarefa com o OK do André. Dados em public.agentes* (só sócios).
// A rotina "jarvis-agentes-dia" (Claude do Mac, 5h45) faz os relatórios e a reunião; aqui o André acompanha e decide.
import * as db from "./db.js";

const $ = id => document.getElementById(id);
const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const GRUPOS = [
  { nome: "Holding · Gobbo Investimentos", empresas: ["holding"] },
  { nome: "Gobbo Logística e Serviços", empresas: ["logistica"] },
  { nome: "SkyFit · Campo Limpo e Francisco Morato", empresas: ["sky_cl", "sky_morato"] },
  { nome: "Família e pessoal", empresas: ["familia"] },
  { nome: "Marketing do grupo · SkyFit e Logística", empresas: ["marketing"] },
];
const fData = d => d ? new Date(d + (d.length === 10 ? "T12:00:00" : "")).toLocaleDateString("pt-BR", { weekday: "short", day: "2-digit", month: "2-digit" }) : "";
let cli, agentes = [], porId = {}, relatorios = [], mensagens = [], demo = location.hash === "#demo";

function avatar(a, cls = "av") { return `<span class="${cls}" style="background:${esc(a.cor)};color:${esc(a.cor)}"><b style="color:#03060c">${esc(a.nome[0])}</b></span>`; }
const nome = id => porId[id]?.nome || id;

function cartao(a, lider) {
  const rel = relatorios.find(r => r.agente_id === a.id);
  const nAl = rel ? (rel.alertas || []).length : 0;
  const chefe = a.chefe ? ` · reporta a ${esc(nome(a.chefe))}` : "";
  const st = rel ? `relatório de ${fData(rel.data)}${nAl ? ` · <span class="al">${nAl} alerta${nAl > 1 ? "s" : ""}</span>` : ""}` : "aguardando a 1ª rotina";
  return `<button class="ag${lider ? " lider" : ""}${a.ativo ? "" : " pausado"}" data-id="${esc(a.id)}" type="button">${avatar(a)}
    <span><div class="nm">${esc(a.nome)}</div><div class="cg">${esc(a.cargo)}${chefe}</div><div class="st">${a.ativo ? st : "pausado"}</div></span></button>`;
}

function desenharOrg() {
  const lider = agentes.find(a => a.id === "jarvis");
  let h = lider ? `<div class="chefe">${cartao(lider, true)}</div>` : "";
  for (const g of GRUPOS) {
    const ls = agentes.filter(a => a.id !== "jarvis" && g.empresas.includes(a.empresa_id));
    if (ls.length) h += `<div class="grupo"><div class="gt">${esc(g.nome)}</div><div class="cards">${ls.map(a => cartao(a)).join("")}</div></div>`;
  }
  $("org").innerHTML = h;
  $("org").onclick = e => { const b = e.target.closest(".ag"); if (b) abrir(b.dataset.id); };
}

function desenharMensagens(alvo, lista) {
  $(alvo).innerHTML = lista.length ? lista.map(m => `<li><span class="de">${esc(nome(m.de))} → ${esc(nome(m.para))}</span> <span class="fraco">${fData(m.data)}</span><br>${esc(m.texto)}</li>`).join("")
    : `<li class="vazio">Ainda sem conversa entre os agentes. A primeira reunião acontece na rotina das 5h45.</li>`;
}

async function decidir(id, aprovar) {
  const p = propostas.find(x => x.id === id); if (!p) return;
  if (demo) { p.status = aprovar ? "aprovada" : "recusada"; desenharPropostas(); return; }
  let tarefa_id = null;
  if (aprovar) {
    const { data, error } = await cli.from("jarvis_tarefas").insert({ tipo: "tarefa", status: "nova", destino: "claude",
      texto: `Proposta aprovada pelo André (agente ${nome(p.agente_id)}, ${fData(p.data)}): ${p.texto}${p.motivo ? " — Motivo: " + p.motivo : ""}` }).select("id").single();
    if (error) { alert("Não consegui criar a tarefa: " + error.message); return; }
    tarefa_id = data.id;
  }
  const { error } = await cli.from("agentes_propostas").update({ status: aprovar ? "aprovada" : "recusada", decidido_em: new Date().toISOString(), tarefa_id }).eq("id", id);
  if (error) { alert("Não consegui gravar a decisão: " + error.message); return; }
  p.status = aprovar ? "aprovada" : "recusada"; desenharPropostas();
}
let propostas = [];
function desenharPropostas() {
  const abertas = propostas.filter(p => p.status === "aguardando");
  $("nProp").textContent = abertas.length ? `${abertas.length} aberta${abertas.length > 1 ? "s" : ""}` : "";
  $("propostas").innerHTML = abertas.length ? abertas.map(p => `<li><div class="quem">${esc(nome(p.agente_id))} · ${fData(p.data)}</div>
      <div class="txt">${esc(p.texto)}</div>${p.motivo ? `<div class="mot">${esc(p.motivo)}</div>` : ""}
      <div class="bts"><button class="btn ok" data-ok="${p.id}" type="button">✓ Aprovar</button><button class="btn nao" data-nao="${p.id}" type="button">✕ Recusar</button></div></li>`).join("")
    : `<li class="vazio">Nada esperando por você. Quando a equipe precisar do seu OK (pagar, contratar, mudar algo), aparece aqui — aprovado, vira tarefa na fila do Claude.</li>`;
}
$("propostas").addEventListener("click", e => {
  const ok = e.target.closest("[data-ok]"), nao = e.target.closest("[data-nao]");
  if (ok) decidir(ok.dataset.ok, true); else if (nao) decidir(nao.dataset.nao, false);
});

async function abrir(id) {
  const a = porId[id]; if (!a) return;
  $("painel").hidden = false;
  $("pTopo").innerHTML = `<div class="p-cab">${avatar(a)}<div><h2>${esc(a.nome)}</h2><div class="fraco">${esc(a.cargo)}</div></div></div>`;
  $("pConversar").href = "jarvis.html?agente=" + encodeURIComponent(a.id);
  $("pAtivo").textContent = a.ativo ? "⏸ Pausar" : "▶ Ativar";
  $("pAtivo").onclick = async () => {
    if (!demo) { const { error } = await cli.from("agentes").update({ ativo: !a.ativo, atualizado_em: new Date().toISOString() }).eq("id", a.id); if (error) return alert(error.message); }
    a.ativo = !a.ativo; desenharOrg(); abrir(a.id);
  };
  $("pMissao").textContent = a.missao; $("pBase").textContent = a.embasamento || "—"; $("pRotina").textContent = a.rotina;
  let rels = relatorios.filter(r => r.agente_id === id);
  if (!demo) { const { data } = await cli.from("agentes_relatorios").select("data,resumo,destaques,alertas").eq("agente_id", id).order("criado_em", { ascending: false }).limit(5); rels = data || []; }
  $("pRelatorios").innerHTML = rels.length ? rels.map(r => `<li><b>${fData(r.data)}</b> ${esc(r.resumo)}
      ${(r.destaques || []).length ? `<br><span class="fraco">• ${(r.destaques || []).map(esc).join("<br>• ")}</span>` : ""}
      ${(r.alertas || []).length ? `<br><span style="color:var(--atencao)">⚠ ${(r.alertas || []).map(esc).join("<br>⚠ ")}</span>` : ""}</li>`).join("")
    : `<li class="vazio">Ainda sem relatório.</li>`;
  desenharMensagens("pMensagens", mensagens.filter(m => m.de === id || m.para === id));
}
$("fechar").onclick = () => { $("painel").hidden = true; };
addEventListener("keydown", e => { if (e.key === "Escape") $("painel").hidden = true; });

function desenharReuniao(r) {
  $("reuniaoData").textContent = r ? fData(r.data) : "";
  $("ata").textContent = r?.ata || "A primeira reunião da equipe acontece na rotina diária das 5h45: cada agente analisa a sua área, eles conversam entre si, cruzam as informações e montam os times para as metas.";
  $("metas").innerHTML = (r?.metas || []).map(m => `<li><b>${esc(m.meta)}</b><br>${esc(m.andamento)} <span class="fraco">· ${esc(m.responsavel)}</span></li>`).join("") || `<li class="vazio">Ensine as metas ao Cérebro (“guarda no cérebro: a meta de dezembro é…”).</li>`;
  $("times").innerHTML = (r?.times || []).map(t => `<li><b>${esc(t.objetivo)}</b><br><span class="fraco">${(t.agentes || []).map(nome).map(esc).join(" + ")}</span><br>→ ${esc(t.proximo_passo)}</li>`).join("") || `<li class="vazio">—</li>`;
}

async function carregar() {
  if (demo) { // só para conferir o visual (dados fictícios)
    agentes = [["jarvis", "J.A.R.V.I.S.", "Chefe de gabinete", "holding", null, "#8ff6ff"], ["otavio", "Otávio", "CFO do grupo", "holding", "jarvis", "#2ee6a6"],
      ["helena", "Helena", "Diretora jurídica", "holding", "jarvis", "#b48cff"], ["augusto", "Augusto", "Contador-chefe", "holding", "otavio", "#ffc24b"],
      ["rui", "Rui", "Operações e frota", "logistica", "jarvis", "#00e5ff"], ["leo", "Léo", "Gestor das academias", "sky_cl", "otavio", "#ff5468"]]
      .map(([id, n, c, e, ch, cor], i) => ({ id, nome: n, cargo: c, empresa_id: e, chefe: ch, cor, ativo: true, ordem: i, missao: "Missão fictícia.", rotina: "Rotina fictícia.", embasamento: "Embasamento fictício." }));
    propostas = [{ id: "p1", agente_id: "rui", data: "2026-12-08", texto: "Agendar a revisão preventiva do caminhão 2.", motivo: "Passou 2.000 km do intervalo.", status: "aguardando" }];
    mensagens = [{ de: "rui", para: "otavio", data: "2026-12-08", texto: "Revisão do caminhão 2 deve custar perto de R$ 4 mil; reservar caixa." }];
    relatorios = [{ agente_id: "rui", data: "2026-12-08", resumo: "Semana com 12 fretes.", alertas: ["Seguro vence em 20 dias"] }];
    return { data: "2026-12-08", ata: "Reunião fictícia de demonstração.", metas: [{ meta: "Meta de exemplo", andamento: "60%", responsavel: "Otávio" }], times: [{ objetivo: "Frota em dia", agentes: ["rui", "otavio"], proximo_passo: "Orçar a revisão." }] };
  }
  const desde = new Date(Date.now() - 2 * 864e5).toISOString().slice(0, 10);
  const [ag, rel, msg, reu, prop] = await Promise.all([
    cli.from("agentes").select("id,nome,cargo,empresa_id,chefe,missao,embasamento,rotina,cor,ordem,ativo").order("ordem"),
    cli.from("agentes_relatorios").select("agente_id,data,resumo,alertas").order("criado_em", { ascending: false }).limit(60),
    cli.from("agentes_mensagens").select("de,para,texto,data").gte("data", desde).order("criado_em", { ascending: false }).limit(60),
    cli.from("agentes_reunioes").select("data,ata,metas,times").order("data", { ascending: false }).limit(1),
    cli.from("agentes_propostas").select("id,agente_id,data,texto,motivo,status").eq("status", "aguardando").order("criado_em", { ascending: false }),
  ]);
  const erro = [ag, rel, msg, reu, prop].find(r => r.error); if (erro) throw erro.error;
  agentes = ag.data; relatorios = rel.data; mensagens = msg.data; propostas = prop.data;
  return reu.data?.[0];
}

async function iniciar() {
  try {
    if (!demo) {
      if (!(await db.sessaoAtual())) { $("estado").textContent = "sem login"; $("ata").textContent = "Entre primeiro no JARVIS (login de sócio) e depois volte aqui."; return; }
      cli = await db.supabase();
    }
    const reu = await carregar();
    porId = Object.fromEntries(agentes.map(a => [a.id, a]));
    desenharReuniao(reu); desenharPropostas(); desenharOrg(); desenharMensagens("mensagens", mensagens);
    $("estado").textContent = demo ? "demonstração" : `${agentes.filter(a => a.ativo).length} agentes ativos`;
    const q = new URLSearchParams(location.search).get("agente"); if (q) abrir(q);
  } catch (e) { $("estado").textContent = "erro"; $("ata").textContent = "Não consegui abrir a equipe agora (" + (e.message || e) + ")."; }
}
iniciar();

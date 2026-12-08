// J.A.R.V.I.S. · segurança pessoal do André.
const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
// 1) Código de coação (silencioso): uma frase que só o André sabe. Dita no meio de qualquer pedido, o JARVIS
//    responde normalmente, mas entra em "modo fachada" (não mostra dados reais, não executa nada) e grava o alerta
//    com a localização, que se repete a cada 2 min. Sai só com o código de liberação.
// 2) Emergência (aberta): "Jarvis, emergência" / "socorro" → tela de emergência com ligar 190, ligar e mandar SMS
//    com a localização aos contatos de confiança, e o alerta gravado.
// As frases nunca ficam guardadas: só um resumo criptográfico (SHA-256 com sal) em notas_internas.
// Contatos de emergência ficam em notas_internas (só sócios leem). Nada disso fica no código (repositório público).
const K_COACAO = "jarvis_coacao_ativa";
const CH_CODIGOS = "jarvis_codigos";     // notas_internas: { sal, coacao: {n, h}, liberacao: {n, h} }
const CH_CONTATOS = "jarvis_emergencia"; // notas_internas: [{ nome, tel }]

const semAc = s => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const palavras = s => semAc(s).replace(/[^a-z0-9 ]+/g, " ").split(/\s+/).filter(Boolean);
async function sha(txt) {
  const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(txt));
  return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, "0")).join("");
}
async function resumo(frase, sal) { return sha(sal + "|" + palavras(frase).join(" ")); }
/** A frase (n palavras) aparece em qualquer trecho do que foi dito? */
async function contem(texto, cod, sal) {
  if (!cod?.h || !cod?.n) return false;
  const w = palavras(texto);
  for (let i = 0; i + cod.n <= w.length; i++) if (await sha(sal + "|" + w.slice(i, i + cod.n).join(" ")) === cod.h) return true;
  return false;
}

let ctx = null; // { db, D, aparelho, aoCoacao, aoLiberar, aoEmergencia }
export function iniciar(c) { ctx = c; if (emCoacao()) { vigiarPosicao(); } }
const nota = ch => { try { return JSON.parse(ctx.D().notas_internas?.find(x => x.chave === ch)?.texto || "null"); } catch { return null; } };
const gravarNota = (chave, obj) => ctx.db.salvarMuitos("notas_internas", [{ chave, texto: JSON.stringify(obj), atualizado_em: new Date().toISOString() }], "chave");
export const codigos = () => nota(CH_CODIGOS);
export const contatos = () => nota(CH_CONTATOS) || [];
export const emCoacao = () => localStorage.getItem(K_COACAO) === "1";

// ---------------- localização + registro do alerta ----------------
function posicao() {
  return new Promise(res => {
    if (!navigator.geolocation) return res(null);
    navigator.geolocation.getCurrentPosition(p => res(p.coords), () => res(null), { enableHighAccuracy: true, timeout: 8000, maximumAge: 30000 });
  });
}
export async function registrarAlerta(tipo, detalhe = "") {
  const c = await posicao();
  const reg = { tipo, lat: c?.latitude ?? null, lon: c?.longitude ?? null, precisao_m: c?.accuracy ?? null, aparelho: ctx.aparelho(), detalhe: String(detalhe).slice(0, 300) };
  try {
    if (ctx.db.getModo() === "supabase") { const cli = await ctx.db.supabase(); await cli.from("jarvis_alertas").insert(reg); }
    else localStorage.setItem("jarvis_ultimo_alerta_demo", JSON.stringify({ ...reg, em: new Date().toISOString() }));
  } catch { /* sem rede: tenta de novo na próxima posição */ }
  return c;
}
let timerPos = null;
function vigiarPosicao() {
  if (timerPos) return;
  timerPos = setInterval(() => { if (emCoacao()) registrarAlerta("posicao", "coação em andamento"); else { clearInterval(timerPos); timerPos = null; } }, 2 * 60 * 1000);
}
const mapa = c => c ? `https://maps.apple.com/?q=${c.latitude.toFixed(6)},${c.longitude.toFixed(6)}` : "";

// ---------------- verificação de cada fala (antes de qualquer outra coisa) ----------------
/** Retorna { tratado: true, resposta } quando a fala é coação/liberação/emergência. */
export async function verificarFala(texto) {
  const cod = codigos();
  if (cod?.sal) {
    if (emCoacao() && await contem(texto, cod.liberacao, cod.sal)) {
      localStorage.removeItem(K_COACAO); registrarAlerta("liberado", "código de liberação dito");
      ctx.aoLiberar?.();
      return { tratado: true, resposta: "Entendido, André. Tudo normalizado. Os registros do alerta ficaram guardados." };
    }
    if (!emCoacao() && await contem(texto, cod.coacao, cod.sal)) {
      localStorage.setItem(K_COACAO, "1");
      registrarAlerta("coacao", "código de coação dito");
      vigiarPosicao(); ctx.aoCoacao?.();
      return { tratado: true, resposta: "Pois não, André. Estou à disposição." }; // resposta neutra: nada denuncia o alerta
    }
  }
  if (/\b(emergencia|socorro|estou sendo (assaltado|sequestrado|roubado|ameacado)|chame a policia|ligue para a policia|ligue 190)\b/.test(semAc(texto))) {
    emergencia("pedido de emergência: " + texto);
    return { tratado: true, resposta: "Alerta de emergência acionado, André. Na tela: ligar 190 ou avisar seus contatos com a sua localização." };
  }
  return { tratado: false };
}

// ---------------- tela de emergência ----------------
export async function emergencia(detalhe) {
  ctx.aoEmergencia?.();
  let el = document.getElementById("emergencia");
  if (!el) { el = document.createElement("div"); el.id = "emergencia"; el.className = "emergencia"; document.body.appendChild(el); }
  el.hidden = false;
  el.innerHTML = `<div class="em-box"><div class="em-tit">⚠ EMERGÊNCIA</div><div class="em-sub">Obtendo sua localização…</div><div class="em-acoes"><a class="em-btn forte" href="tel:190">Ligar 190 · Polícia</a></div>
    <button type="button" class="trava-link" id="emFechar">fechar (estou bem)</button></div>`;
  el.querySelector("#emFechar").onclick = () => { el.hidden = true; registrarAlerta("liberado", "emergência encerrada pelo André"); };
  const c = await registrarAlerta("emergencia", detalhe);
  const msg = `ALERTA do André Gobbo: preciso de ajuda.${c ? " Minha localização: " + mapa(c) : ""}`;
  const sms = tel => `sms:${tel}${/iP(hone|ad)/.test(navigator.userAgent) ? "&" : "?"}body=${encodeURIComponent(msg)}`;
  const cs = contatos();
  el.querySelector(".em-sub").textContent = c ? `Localização registrada (precisão de ${Math.round(c.accuracy)} m).` : "Sem localização (permita o acesso à localização).";
  el.querySelector(".em-acoes").innerHTML = `<a class="em-btn forte" href="tel:190">Ligar 190 · Polícia</a>`
    + (cs.length > 1 ? `<a class="em-btn forte" href="${sms(cs.map(x => encodeURIComponent(x.tel)).join(","))}">SMS para todos (${cs.map(x => esc(x.nome.split(" ")[0])).join(" e ")})</a>` : "")
    + cs.map(x => `<a class="em-btn" href="https://wa.me/${x.tel.replace(/\D/g, "")}?text=${encodeURIComponent(msg)}" target="_blank" rel="noopener">WhatsApp · ${esc(x.nome)}</a>`
      + `<a class="em-btn" href="${sms(encodeURIComponent(x.tel))}">SMS · ${esc(x.nome)}</a><a class="em-btn" href="tel:${encodeURIComponent(x.tel)}">Ligar · ${esc(x.nome)}</a>`).join("")
    + (cs.length ? "" : `<div class="em-sub">Nenhum contato de emergência cadastrado. Diga “Jarvis, contato de emergência”.</div>`);
}

// ---------------- configuração (só com a biometria já confirmada) ----------------
function perguntar(t) { const v = window.prompt(t); return v == null ? null : v.trim(); }
export async function configurarCodigos() {
  const c1 = perguntar("Código de COAÇÃO (frase de 2 a 6 palavras que pareça natural, ex.: “confere o estoque de lona azul”). Ninguém verá esta frase:");
  if (!c1) return "Configuração cancelada, André.";
  if (perguntar("Repita o código de coação:") !== c1) return "Os códigos não conferem. Nada foi alterado.";
  const l1 = perguntar("Código de LIBERAÇÃO (outra frase, para encerrar o alerta quando estiver seguro):");
  if (!l1 || semAc(l1) === semAc(c1)) return "Código de liberação inválido. Nada foi alterado.";
  if (perguntar("Repita o código de liberação:") !== l1) return "Os códigos não conferem. Nada foi alterado.";
  const nc = palavras(c1).length, nl = palavras(l1).length;
  if (nc < 2 || nl < 2) return "Use pelo menos 2 palavras em cada código, André.";
  const sal = [...crypto.getRandomValues(new Uint8Array(16))].map(x => x.toString(16).padStart(2, "0")).join("");
  await gravarNota(CH_CODIGOS, { sal, coacao: { n: nc, h: await resumo(c1, sal) }, liberacao: { n: nl, h: await resumo(l1, sal) }, em: new Date().toISOString() });
  return "Códigos gravados, André. Guardei apenas uma impressão criptográfica: nem no banco a frase aparece.";
}
export async function adicionarContato() {
  const nome = perguntar("Nome do contato de emergência:"); if (!nome) return "Cancelado, André.";
  const tel = (perguntar(`Celular de ${nome} com DDD (ex.: +55 11 99999-9999):`) || "").replace(/[^\d+]/g, "");
  if (tel.replace(/\D/g, "").length < 10) return "Número inválido. Nada foi gravado.";
  const lista = contatos().filter(x => x.tel !== tel); lista.push({ nome, tel: tel.startsWith("+") ? tel : "+55" + tel });
  await gravarNota(CH_CONTATOS, lista);
  return `${nome} cadastrado como contato de emergência, André. São ${lista.length} contato(s).`;
}
export function estadoSeguranca() {
  const c = codigos();
  return `Segurança: código de coação ${c?.coacao ? "configurado" : "NÃO configurado"}; contatos de emergência: ${contatos().length}; Face ID/Touch ID a cada nova conversa.`;
}

// J.A.R.V.I.S. · trava biométrica (Face ID no iPhone, Touch ID no Mac) e modo intruso.
// Usa uma chave de acesso (WebAuthn) presa ao aparelho: a biometria nunca sai do aparelho.
// - ao abrir: exige a biometria antes de carregar qualquer dado;
// - a cada pedido: confirma de novo que é o André (só uma conversa seguida, em até GRACA_MS, não pede outra vez);
// - falhou: modo intruso — esconde tudo, não executa nada e registra a tentativa no banco.
// É uma camada por cima do login do Gobbo Gestão + regras do banco (RLS), que continuam protegendo os dados.
const K_ID = "jarvis_trava_id";
const K_INTRUSO = "jarvis_intruso";
const VOLTA_MS = 2 * 60 * 1000;   // trava de novo depois de 2 min fora do app
const PARADO_MS = 10 * 60 * 1000; // ou 10 min sem mexer
export const GRACA_MS = 3 * 60 * 1000; // conversa em andamento: cada pedido renova; parado 3 min = confere de novo
const MAX_FALHAS = 2;

const b64 = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const deB64 = s => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), c => c.charCodeAt(0));
const aleatorio = n => crypto.getRandomValues(new Uint8Array(n));
const ehIOS = /iPhone|iPad/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
export const nomeBio = () => ehIOS ? "Face ID" : /Mac/.test(navigator.userAgent) ? "Touch ID" : "biometria";
export const aparelho = () => ehIOS ? "iPhone/iPad" : /Mac/.test(navigator.userAgent) ? "Mac" : (navigator.platform || "outro");

export async function temBiometria() {
  try { return !!window.PublicKeyCredential && await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable(); }
  catch { return false; }
}
export const configurada = () => !!localStorage.getItem(K_ID);

async function registrar(usuario) {
  const cred = await navigator.credentials.create({ publicKey: {
    challenge: aleatorio(32),
    rp: { name: "JARVIS Gobbo", id: location.hostname },
    user: { id: aleatorio(16), name: usuario || "socio", displayName: "JARVIS · " + (usuario || "sócio") },
    pubKeyCredParams: [{ type: "public-key", alg: -7 }, { type: "public-key", alg: -257 }],
    authenticatorSelection: { authenticatorAttachment: "platform", userVerification: "required", residentKey: "preferred" },
    timeout: 60000, attestation: "none",
  } });
  localStorage.setItem(K_ID, b64(cred.rawId));
}
async function verificar() {
  const id = localStorage.getItem(K_ID);
  const r = await navigator.credentials.get({ publicKey: {
    challenge: aleatorio(32), rpId: location.hostname, userVerification: "required", timeout: 60000,
    allowCredentials: [{ type: "public-key", id: deB64(id), transports: ["internal"] }],
  } });
  if (!r || b64(r.rawId) !== id) throw new Error("chave diferente");
  const flags = new Uint8Array(r.response.authenticatorData)[32];
  if (!(flags & 0x04)) throw new Error("sem verificação do usuário"); // UV: rosto/digital conferidos
}

// ---------------- telas ----------------
function tela() {
  let el = document.getElementById("trava");
  if (el) return el;
  el = document.createElement("div");
  el.id = "trava"; el.className = "trava"; el.hidden = true;
  el.innerHTML = `<div class="trava-box">
      <img class="trava-logo-img" src="icons/jarvis-192.png" alt="">
      <div class="trava-tit">J.A.R.V.I.S.</div>
      <div class="trava-sub" id="travaSub"></div>
      <button type="button" class="trava-btn" id="travaBtn"></button>
      <button type="button" class="trava-link" id="travaCancel" hidden>cancelar pedido</button>
      <div class="trava-msg" id="travaMsg"></div>
      <button type="button" class="trava-link" id="travaReset" hidden>Configurar de novo (pede o login do Gobbo)</button>
    </div>`;
  document.body.appendChild(el);
  return el;
}

let cfg = {};            // { usuario, sair, registrar(evento, detalhe), aoTravar, aoDestravar, aoIntruso, aoSairIntruso }
let ultimaVerif = 0, falhas = 0, aberto = false;
export const verificadoAgora = () => dispensada || Date.now() - ultimaVerif < GRACA_MS;
export const emIntruso = () => document.documentElement.classList.contains("intruso");

/** Mostra a tela e espera a biometria. Resolve true (é o André) ou false (cancelou / falhou). */
function pedir({ titulo, botao, cancelavel = false, auto = false }) {
  return new Promise(resolve => {
    const el = tela(), sub = el.querySelector("#travaSub"), btn = el.querySelector("#travaBtn"),
      msg = el.querySelector("#travaMsg"), reset = el.querySelector("#travaReset"), canc = el.querySelector("#travaCancel");
    aberto = true; el.hidden = false; el.classList.toggle("vermelha", emIntruso());
    document.documentElement.classList.add("travado");
    sub.textContent = titulo; btn.textContent = botao; msg.textContent = "";
    reset.hidden = !configurada() || !cfg.sair || emIntruso(); canc.hidden = !cancelavel;
    const fim = ok => { aberto = false; el.hidden = true; document.documentElement.classList.remove("travado"); resolve(ok); };
    canc.onclick = () => fim(false);
    reset.onclick = async () => { localStorage.removeItem(K_ID); try { await cfg.sair?.(); } catch { /* */ } location.href = "index.html"; };
    btn.onclick = async () => {
      btn.disabled = true; msg.textContent = "";
      try {
        if (!configurada()) await registrar(cfg.usuario);
        await verificar();
        ultimaVerif = Date.now(); falhas = 0;
        fim(true);
      } catch (e) {
        falhas++;
        if (falhas >= MAX_FALHAS) { fim(false); return; }
        msg.textContent = e?.name === "NotAllowedError" ? `Não reconhecido. Tente de novo (${MAX_FALHAS - falhas} tentativa restante).` : "Não deu certo: " + (e?.message || e);
      } finally { btn.disabled = false; }
    };
    // o navegador só abre o Face ID/Touch ID logo depois de um toque ou tecla; se houve, já dispara
    if (auto && configurada() && (navigator.userActivation ? navigator.userActivation.isActive : !ehIOS)) setTimeout(() => btn.click(), 60);
  });
}

// ---------------- modo intruso ----------------
function entrarIntruso(motivo) {
  if (emIntruso()) return;
  document.documentElement.classList.add("intruso");
  try { sessionStorage.setItem(K_INTRUSO, "1"); } catch { /* */ }
  cfg.aoIntruso?.(motivo);
  cfg.registrar?.("intruso", motivo).catch?.(() => {});
}
function sairIntruso() {
  document.documentElement.classList.remove("intruso");
  try { sessionStorage.removeItem(K_INTRUSO); } catch { /* */ }
  cfg.aoSairIntruso?.();
}
/** Tela vermelha do intruso: só sai com a biometria do André. */
async function telaIntruso() {
  for (;;) {
    falhas = 0;
    const ok = await pedir({ titulo: "ACESSO NEGADO. Este JARVIS é exclusivo do André. Tentativa registrada.", botao: `Sou o André · ${nomeBio()}` });
    if (ok) { cfg.registrar?.("liberado", "biometria confirmada após modo intruso").catch?.(() => {}); sairIntruso(); return; }
    cfg.registrar?.("negado", "falhou na tela do intruso").catch?.(() => {});
  }
}

// ---------------- API ----------------
/** Ao abrir: só segue com a biometria. opts: ver cfg. */
export async function exigir(opts = {}) {
  cfg = { ...cfg, ...opts };
  if (!(await temBiometria())) return { biometria: false };
  if (sessionStorage.getItem(K_INTRUSO)) { entrarIntruso("reabriu no modo intruso"); await telaIntruso(); return { biometria: true }; }
  for (;;) {
    const novo = !configurada();
    const ok = await pedir({ titulo: novo ? `Proteja o JARVIS com ${nomeBio()} neste aparelho. Só você terá acesso.` : "Acesso exclusivo. Identifique-se.",
      botao: novo ? `Ativar ${nomeBio()}` : `Desbloquear com ${nomeBio()}`, auto: !novo && !ehIOS });
    if (ok) return { biometria: true };
    if (configurada()) { entrarIntruso("falhou ao abrir"); await telaIntruso(); return { biometria: true }; }
  }
}

/** Antes de cada pedido. true = é o André, pode executar. false = não executa (cancelou ou virou intruso). */
let dispensada = false;
/** Só para a demonstração local sem ?trava: não pede biometria. */
export function dispensar() { dispensada = true; }
export async function confirmarPedido(resumo = "") {
  if (dispensada || !configurada()) return true;               // aparelho sem biometria: vale só o login
  if (emIntruso() || aberto) return false;   // tela de trava já aberta: nada passa por trás dela
  if (verificadoAgora()) { ultimaVerif = Date.now(); return true; }
  falhas = 0;
  const ok = await pedir({ titulo: `Confirme que é você, André, para: “${String(resumo).slice(0, 80)}”`, botao: `Confirmar com ${nomeBio()}`, cancelavel: true, auto: true });
  if (ok) return true;
  if (falhas >= MAX_FALHAS) {
    entrarIntruso("biometria falhou num pedido: " + String(resumo).slice(0, 120));
    telaIntruso();
  }
  return false;
}

/** Voz não reconhecida (09/12): pede a biometria AGORA, mesmo dentro da conversa em andamento. */
export async function confirmarForcado(resumo = "") {
  if (dispensada || !configurada()) return true;
  ultimaVerif = 0;
  return confirmarPedido(resumo);
}
export function vigiar(opts = {}) {
  cfg = { ...cfg, ...opts };
  const marcar = () => { ultimo = Date.now(); };
  let ultimo = Date.now(), saiuEm = 0;
  ["pointerdown", "keydown", "touchstart"].forEach(ev => addEventListener(ev, marcar, { passive: true }));
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) { saiuEm = Date.now(); ultimaVerif = 0; return; }
    if (saiuEm && Date.now() - saiuEm > VOLTA_MS) travar();
  });
  setInterval(() => { if (!document.hidden && Date.now() - ultimo > PARADO_MS) travar(); }, 30000);
}
export async function travar() {
  if (aberto || !configurada() || emIntruso()) return;
  ultimaVerif = 0;
  cfg.aoTravar?.();
  await exigir();
  cfg.aoDestravar?.();
}

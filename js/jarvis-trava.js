// J.A.R.V.I.S. · trava biométrica (Face ID no iPhone, Touch ID no Mac).
// Usa uma chave de acesso (WebAuthn) presa ao aparelho: a biometria nunca sai do aparelho e nada vai para o servidor.
// É uma trava de tela por cima do login do Gobbo Gestão + regras do banco (RLS), que continuam sendo a proteção dos dados.
const K_ID = "jarvis_trava_id";        // id da chave de acesso deste aparelho
const K_DESL = "jarvis_trava_off";     // marcado quando o aparelho não tem biometria
const VOLTA_MS = 2 * 60 * 1000;        // trava de novo depois de 2 min fora do app
const PARADO_MS = 10 * 60 * 1000;      // ou depois de 10 min sem mexer

const b64 = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const deB64 = s => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), c => c.charCodeAt(0));
const aleatorio = n => crypto.getRandomValues(new Uint8Array(n));
const nomeBio = () => /iPhone|iPad/.test(navigator.userAgent) ? "Face ID" : /Mac/.test(navigator.userAgent) ? "Touch ID" : "biometria";

export async function temBiometria() {
  try { return !!window.PublicKeyCredential && await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable(); }
  catch { return false; }
}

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
  // userVerification "required" = o aparelho só devolve a assinatura depois de conferir o rosto/digital
  if (!r || b64(r.rawId) !== id) throw new Error("chave diferente");
  const flags = new Uint8Array(r.response.authenticatorData)[32];
  if (!(flags & 0x04)) throw new Error("sem verificação do usuário");
}

function tela() {
  let el = document.getElementById("trava");
  if (el) return el;
  el = document.createElement("div");
  el.id = "trava"; el.className = "trava";
  el.innerHTML = `<div class="trava-box">
      <div class="trava-logo">◈</div>
      <div class="trava-tit">J.A.R.V.I.S.</div>
      <div class="trava-sub" id="travaSub"></div>
      <button type="button" class="trava-btn" id="travaBtn"></button>
      <div class="trava-msg" id="travaMsg"></div>
      <button type="button" class="trava-link" id="travaReset" hidden>Configurar de novo (pede o login do Gobbo)</button>
    </div>`;
  document.body.appendChild(el);
  return el;
}

let aberto = false;
/** Mostra a trava e só resolve depois da biometria. opts: { usuario, sair } */
export function exigir(opts = {}) {
  return new Promise(async resolve => {
    const bio = await temBiometria();
    if (!bio) {
      // aparelho sem Face ID/Touch ID (ou navegador sem suporte): fica valendo só o login do Gobbo
      localStorage.setItem(K_DESL, "1");
      return resolve({ biometria: false });
    }
    localStorage.removeItem(K_DESL);
    aberto = true;
    const el = tela(); el.hidden = false;
    document.documentElement.classList.add("travado");
    const sub = el.querySelector("#travaSub"), btn = el.querySelector("#travaBtn"), msg = el.querySelector("#travaMsg"), reset = el.querySelector("#travaReset");
    const novo = !localStorage.getItem(K_ID);
    sub.textContent = novo ? `Proteja o JARVIS com ${nomeBio()} neste aparelho.` : "Acesso protegido. Identifique-se.";
    btn.textContent = novo ? `Ativar ${nomeBio()}` : `Desbloquear com ${nomeBio()}`;
    msg.textContent = ""; reset.hidden = novo;
    const ok = () => { aberto = false; el.hidden = true; document.documentElement.classList.remove("travado"); marcar(); resolve({ biometria: true }); };
    btn.onclick = async () => {
      btn.disabled = true; msg.textContent = "";
      try {
        if (!localStorage.getItem(K_ID)) await registrar(opts.usuario);
        await verificar();
        ok();
      } catch (e) {
        msg.textContent = e?.name === "NotAllowedError" ? "Não confirmado. Toque para tentar de novo." : "Não deu certo: " + (e?.message || e);
        reset.hidden = !localStorage.getItem(K_ID);
      } finally { btn.disabled = false; }
    };
    reset.onclick = async () => {
      // trocar a chave exige entrar de novo com a senha do Gobbo Gestão
      localStorage.removeItem(K_ID);
      try { await opts.sair?.(); } catch { /* */ }
      location.href = "index.html";
    };
    // no Mac (Touch ID) dá para abrir direto; no iPhone o Safari exige um toque
    if (!novo && !/iPhone|iPad/.test(navigator.userAgent)) setTimeout(() => btn.click(), 250);
  });
}

// ---- travar de novo: saiu do app por um tempo ou ficou parado ----
let ultimo = Date.now(), saiuEm = 0, cfg = {};
const marcar = () => { ultimo = Date.now(); };
export function vigiar(opts = {}) {
  cfg = opts;
  ["pointerdown", "keydown", "touchstart"].forEach(ev => addEventListener(ev, marcar, { passive: true }));
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) { saiuEm = Date.now(); return; }
    if (saiuEm && Date.now() - saiuEm > VOLTA_MS) travar();
  });
  setInterval(() => { if (!document.hidden && Date.now() - ultimo > PARADO_MS) travar(); }, 30000);
}
export function travar() {
  if (aberto || localStorage.getItem(K_DESL) || !localStorage.getItem(K_ID)) return;
  cfg.aoTravar?.();
  exigir(cfg).then(() => cfg.aoDestravar?.());
}

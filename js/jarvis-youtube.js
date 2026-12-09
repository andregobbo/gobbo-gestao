// Música do bom dia sem abrir app nenhum (pedido do André, 08/12): o Back in Black do AC/DC pelo player OFICIAL do
// YouTube (clipe oficial do canal acdcVEVO), escondido na página. Não copia nem guarda a música: só toca o vídeo oficial.
// iPhone: som de vídeo só é liberado por um toque. No 1º toque do André na sessão o player é "destravado" (play mudo e
// pausa na hora); depois disso o JARVIS pode tocar a música sozinho, inclusive quando o pedido vem por voz.
const VIDEO = "pAgnJDJN4VA"; // AC/DC - Back In Black (Official Video), acdcVEVO
let player = null, pronto = false, destravado = false, carregando = null;
// Só instrumental (pedido do André, 08/12): o vocal entra aos ~26,6 s; tocamos só a introdução de guitarra da gravação
// original e repetimos o riff em loop enquanto o JARVIS fala (1ª vez do começo, depois volta para o riff).
const FIM_INSTR = 23.5, VOLTA_RIFF = 6;
let laco = null;
function vigiarLaco() {
  clearInterval(laco);
  laco = setInterval(() => {
    try { if (player.getPlayerState() === 1 && player.getCurrentTime() >= FIM_INSTR) player.seekTo(VOLTA_RIFF, true); } catch { /* */ }
  }, 120);
}

function carregarApi() {
  if (carregando) return carregando;
  carregando = new Promise(ok => {
    if (window.YT?.Player) return ok();
    const antes = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => { antes?.(); ok(); };
    const s = document.createElement("script"); s.src = "https://www.youtube.com/iframe_api"; s.async = true;
    s.onerror = () => ok(); document.head.appendChild(s);
  });
  return carregando;
}
/** Prepara o player escondido (chamado ao abrir o JARVIS). */
export async function preparar() {
  if (player) return;
  await carregarApi();
  if (!window.YT?.Player || player) return;
  const box = document.createElement("div");
  box.id = "ytMusica";
  box.style.cssText = "position:fixed;left:0;bottom:0;width:4px;height:4px;opacity:.01;pointer-events:none;z-index:-1;overflow:hidden";
  box.innerHTML = '<div id="ytMusicaPlayer"></div>';
  document.body.appendChild(box);
  player = new YT.Player("ytMusicaPlayer", {
    host: "https://www.youtube-nocookie.com", videoId: VIDEO, width: 4, height: 4,
    playerVars: { playsinline: 1, controls: 0, disablekb: 1, fs: 0, rel: 0, modestbranding: 1, iv_load_policy: 3 },
    events: { onReady: () => { pronto = true; } },
  });
}
/** No toque do André (gesto): play mudo e pausa na hora, para o iPhone liberar o som depois. */
export function destravar() {
  if (destravado || !pronto) return;
  try { player.mute(); player.playVideo(); setTimeout(() => { try { player.pauseVideo(); player.seekTo(0, true); player.unMute(); } catch { /* */ } }, 250); destravado = true; } catch { /* */ }
}
const estado = () => { try { return player.getPlayerState(); } catch { return -1; } };
/** Toca do começo. Resolve true se a música começou de verdade em até 3 s. */
export function tocar(volume = 45) {
  if (!pronto) return Promise.resolve(false);
  try { player.unMute(); player.setVolume(volume); player.seekTo(0, true); player.playVideo(); vigiarLaco(); } catch { return Promise.resolve(false); }
  return new Promise(ok => {
    const t0 = Date.now();
    const v = setInterval(() => {
      if (estado() === 1 && !player.isMuted?.()) { clearInterval(v); ok(true); }
      else if (Date.now() - t0 > 3000) { clearInterval(v); try { player.pauseVideo(); } catch { /* */ } ok(false); }
    }, 150);
  });
}
/** Abaixa (onde o aparelho deixa) enquanto o JARVIS fala; no iPhone o volume do vídeo é fixo. */
export function volume(v) { try { player?.setVolume(v); } catch { /* */ } }
export const tocando = () => estado() === 1;
/** Para com um fade curto (no iPhone para direto). */
export function parar() {
  if (!player || !tocando()) return;
  let v = 45; const f = setInterval(() => { v -= 6; if (v <= 0) { clearInterval(f); clearInterval(laco); try { player.pauseVideo(); } catch { /* */ } } else volume(v); }, 120);
}

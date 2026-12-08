// Volta da autorização do Spotify (spotify.html): repassa o código de uso único para a função jarvis-spotify.
(async () => {
  const q = new URLSearchParams(location.search), tit = document.getElementById("tit"), txt = document.getElementById("txt");
  history.replaceState(null, "", location.pathname); // o código não fica no histórico
  if (q.get("error")) { tit.textContent = "Conexão cancelada"; txt.textContent = "Nada mudou. Quando quiser, diga “Jarvis, conectar Spotify”."; return; }
  if (!q.get("code") || !q.get("state")) { tit.textContent = "Nada para conectar"; txt.textContent = "Peça ao JARVIS: “conectar Spotify”."; return; }
  try {
    const r = await fetch("https://uafyxzseyyevvdwnctfm.supabase.co/functions/v1/jarvis-spotify", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ acao: "trocar", code: q.get("code"), state: q.get("state") }) });
    const d = await r.json();
    if (d.ok) { tit.textContent = "Spotify conectado!"; txt.textContent = "Pronto, André. Agora é só dizer “Jarvis, solta o som” ou “toca … no Spotify” que eu dou o play."; }
    else { tit.textContent = "Não deu certo"; txt.textContent = (d.erro || "Erro desconhecido") + ". Tente de novo pelo JARVIS: “conectar Spotify”."; }
  } catch { tit.textContent = "Sem conexão"; txt.textContent = "Não consegui falar com o servidor. Tente de novo."; }
})();

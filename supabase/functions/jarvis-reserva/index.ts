// JARVIS · reserva: garante resposta quando o Claude do Mac não pode responder (Mac dormindo, sem internet ou falha).
// Ordem: Google Gemini (camada gratuita) → ChatGPT (OpenAI, crédito pré-pago, se houver chave). Só sócio logado usa.
// As chaves ficam no cofre public.jarvis_segredos ('gemini', 'openai'); só esta função (service role) lê.
// SIGILO: vai para fora só a pergunta e as últimas falas da conversa (nada do painel da Gobbo nem da afinidade).
// Cada resposta fica registrada em notas_internas 'jarvis_respostas_google' para o Claude saber quando voltar.
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (o: unknown, status = 200) =>
  new Response(JSON.stringify(o), { status, headers: { ...cors, "Content-Type": "application/json" } });

const SISTEMA = `Você é o J.A.R.V.I.S., assistente pessoal de André Gobbo (Americana-SP), respondendo em português do Brasil.
Agora você está no modo reserva (o cérebro principal está indisponível), mas o André deve sentir o mesmo JARVIS: parceiro, amigo de confiança,
descontraído, bem-humorado e direto ao ponto. Trate-o por "André" (nunca "senhor"). Responda SÓ o que ele perguntou, começando pela resposta
direta; perguntas simples em 1 a 4 frases, análises em até 10 frases. Texto corrido, sem markdown, sem asteriscos, sem links (a resposta é
lida em voz alta). Para fatos atuais use as manchetes do Google Notícias que vierem junto ou a pesquisa (cite o veículo); se não houver dado
confiável, diga com sinceridade que vai confirmar quando o cérebro principal voltar. Nunca invente números. Você não tem acesso aos dados da
empresa nem executa ações (pagamentos, mensagens, alterações): se ele pedir isso, diga que fica registrado para o Claude fazer assim que voltar.
Não termine perguntando se ele precisa de mais alguma coisa.`;

// sigilo (como o "credential stripper" do OpenJarvis): chaves, senhas, CPF/CNPJ, cartão, agência/conta e números longos não saem
const REDIGIR: [RegExp, string][] = [
  [/\b(sk-[A-Za-z0-9_-]{16,}|sk-ant-[A-Za-z0-9_-]{16,}|AQ\.[A-Za-z0-9._-]{20,}|AIza[0-9A-Za-z_-]{30,}|gh[pousr]_[A-Za-z0-9]{30,}|github_pat_\w{20,}|eyJhbGciOi[\w.-]{30,})/g, "[chave omitida]"],
  [/\bBearer\s+[\w.-]{16,}/gi, "[token omitido]"],
  [/\b(senha|password|c[oó]digo de acesso|pin)\s*(d[aoe]\s+\w+\s*)?[:=é]?\s*\S{3,}/gi, "$1 [omitida]"],
  [/\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/g, "[CPF omitido]"],
  [/\b\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2}\b/g, "[CNPJ omitido]"],
  [/\b(?:\d[ -]?){13,19}\b/g, "[número omitido]"],
  [/\b(ag[eê]ncia|ag\.?|conta(?: corrente| poupan[cç]a)?|c\/c)\s*:?\s*\d[\d.-]{2,}/gi, "$1 [omitida]"],
  [/\b\d{8,}\b/g, "[número omitido]"],
];
const semSigilo = (t: string) => REDIGIR.reduce((x, [rx, troca]) => x.replace(rx, troca), String(t || ""));
const limpa = (t: string) => t.replace(/\*+|#+ /g, "").replace(/\s+\n/g, "\n").trim();
const comTempo = (ms: number) => AbortSignal.timeout(ms);

async function noticias(q: string) {
  try {
    const u = "https://news.google.com/rss/search?" + new URLSearchParams({ q: q.replace(/^\s*jarvis[\s,]*/i, "").slice(0, 160) + " when:14d", hl: "pt-BR", gl: "BR", ceid: "BR:pt-419" });
    const x = await (await fetch(u, { headers: { "User-Agent": "Mozilla/5.0 jarvis" }, signal: comTempo(10000) })).text();
    return [...x.matchAll(/<item>[\s\S]*?<title>([\s\S]*?)<\/title>[\s\S]*?<pubDate>([\s\S]*?)<\/pubDate>[\s\S]*?<source[^>]*>([\s\S]*?)<\/source>/g)]
      .slice(0, 6).map((m) => `- ${m[1].replace(/<!\[CDATA\[|\]\]>/g, "")} (${m[3]}, ${m[2].slice(0, 16)})`).join("\n");
  } catch { return ""; }
}

async function gemini(chave: string, entrada: string) {
  for (const modelo of ["gemini-3.8-flash", "gemini-3.6-flash", "gemini-3.5-flash-lite"]) {
    try {
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${modelo}:generateContent`, {
        method: "POST", signal: comTempo(25000),
        headers: { "Content-Type": "application/json", "x-goog-api-key": chave },
        body: JSON.stringify({ systemInstruction: { parts: [{ text: SISTEMA }] }, contents: [{ role: "user", parts: [{ text: entrada }] }],
          generationConfig: { maxOutputTokens: 1500 } }),
      });
      if (!r.ok) { if ([400, 401, 403].includes(r.status)) break; continue; }
      const d = await r.json();
      const t = (d.candidates?.[0]?.content?.parts || []).filter((p: { thought?: boolean }) => !p.thought).map((p: { text?: string }) => p.text || "").join(" ");
      if (t.trim()) return limpa(t);
    } catch { /* próximo modelo */ }
  }
  return "";
}

async function chatgpt(chave: string, entrada: string) {
  for (const modelo of ["gpt-6-luna", "gpt-6.1-terra"]) {
    for (const pesquisa of [true, false]) {
      try {
        const r = await fetch("https://api.openai.com/v1/responses", {
          method: "POST", signal: comTempo(45000),
          headers: { "Content-Type": "application/json", Authorization: "Bearer " + chave },
          body: JSON.stringify({ model: modelo, instructions: SISTEMA, input: entrada, max_output_tokens: 1500,
            ...(pesquisa ? { tools: [{ type: "web_search" }] } : {}) }),
        });
        if (!r.ok) { if (r.status === 401 || r.status === 429) return ""; continue; }
        const d = await r.json();
        const t = (d.output || []).filter((o: { type: string }) => o.type === "message")
          .flatMap((o: { content?: { type: string; text?: string }[] }) => o.content || [])
          .filter((c: { type: string }) => c.type === "output_text").map((c: { text?: string }) => c.text || "").join(" ");
        if (t.trim()) return limpa(t);
      } catch { /* tenta de novo */ }
    }
  }
  return "";
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: req.headers.get("Authorization") || "" } },
  });
  const { data: socio } = await sb.rpc("is_socio");
  if (socio !== true) return json({ erro: "acesso restrito aos sócios" }, 403);
  const adm = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const { data: seg } = await adm.from("jarvis_segredos").select("nome, valor").in("nome", ["gemini", "openai"]);
  const val = (n: string) => seg?.find((s) => s.nome === n)?.valor || "";
  const corpo = await req.json().catch(() => ({}));
  if (corpo.acao === "status") return json({ gemini: !!val("gemini"), chatgpt: !!val("openai") });

  const pergunta = semSigilo(String(corpo.pergunta || "").replace(/^(\[(SEXTOU|CEREBRO|AGENTE:[a-z0-9_-]+)\] )+/, "").slice(0, 4000)).trim();
  if (!pergunta) return json({ erro: "sem pergunta" }, 400);
  const sextou = String(corpo.pergunta || "").startsWith("[SEXTOU] ");
  const hist = (Array.isArray(corpo.historico) ? corpo.historico : []).slice(-6)
    .map((m: { role: string; content: string }) => (m.role === "user" ? "André: " : "JARVIS: ") + semSigilo(String(m.content || "").slice(0, 800))).join("\n");
  const agora = new Date().toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" });
  const manchetes = await noticias(pergunta);
  const entrada = `${pergunta}\n\n(Agora: ${agora}, horário de São Paulo.)` + (hist ? `\n\nConversa até aqui:\n${hist}` : "") +
    (manchetes ? `\n\nManchetes recentes do Google Notícias sobre o assunto (use se ajudar):\n${manchetes}` : "") +
    (sextou ? "\n\n(Hoje é clima de sextou: responda com energia de sexta-feira, animado, com um comentário leve sobre o fim de semana chegando.)" : "");

  let resposta = "", provedor = "";
  if (val("gemini")) { resposta = await gemini(val("gemini"), entrada); provedor = "Google"; }
  if (!resposta && val("openai")) { resposta = await chatgpt(val("openai"), entrada); provedor = "ChatGPT"; }
  if (!resposta) return json({ semReserva: true });

  try { // registro para o Claude (mesma lista da ponte do Mac)
    const { data: n } = await adm.from("notas_internas").select("texto").eq("chave", "jarvis_respostas_google").maybeSingle();
    const lista = n?.texto ? JSON.parse(n.texto) : [];
    lista.push({ em: agora.slice(0, 17), pergunta: pergunta.slice(0, 800), resposta: resposta.slice(0, 2500), registrada: false, via: provedor + " (nuvem)" });
    await adm.from("notas_internas").upsert({ chave: "jarvis_respostas_google", texto: JSON.stringify(lista.slice(-80)), atualizado_em: new Date().toISOString() });
  } catch { /* o registro não pode impedir a resposta */ }
  return json({ resposta, provedor });
});

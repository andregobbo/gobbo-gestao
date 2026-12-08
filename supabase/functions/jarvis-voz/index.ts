// JARVIS · voz neural. Provedor principal: Microsoft Azure Speech (camada gratuita F0, 500 mil caracteres/mês,
// voz brasileira fixa = identidade do JARVIS). Reserva: ElevenLabs (exige plano pago para criar voz). Só sócio logado usa. A chave da ElevenLabs e o código da voz escolhida
// ficam no cofre public.jarvis_segredos (o app não lê de volta; só esta função, com a service role).
// Ações:
//   status    → { chave, voz }
//   desenhar  → cria 3 amostras de uma voz ORIGINAL masculina no estilo amigo e descontraído do vídeo de referência (sem copiar a voz de ninguém)
//   escolher  → grava a amostra escolhida como a voz do JARVIS
//   falar     → devolve o áudio (mp3) do texto na voz do JARVIS
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (o: unknown, status = 200) =>
  new Response(JSON.stringify(o), { status, headers: { ...cors, "Content-Type": "application/json" } });
const API = "https://api.elevenlabs.io/v1";

// Voz original descrita por características (não imita nenhuma pessoa real).
const DESCRICAO = "Voz masculina brasileira, nativa do Brasil, com sotaque paulista neutro e natural (português do Brasil, " +
  "nada de sotaque de Portugal, espanhol ou estrangeiro). Homem de 30 a 40 anos, timbre médio-grave e encorpado, voz " +
  "sorridente e carismática de quem conversa com um amigo próximo. Fala rápida, fluida e descontraída, com energia " +
  "positiva e humor leve, como um apresentador de podcast brasileiro. Assistente de inteligência artificial pessoal, " +
  "com um leve brilho digital limpo. Gravação de estúdio, microfone próximo.";
const AMOSTRA = "Bom dia, André! O mundo não parou enquanto você dormia, mas relaxa que eu fiquei de olho em tudo. " +
  "Lá fora tá fazendo vinte e três graus, céu limpo. Bora organizar o dia? O que manda primeiro?";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const auth = req.headers.get("Authorization") || "";
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: auth } },
  });
  const { data: socio } = await sb.rpc("is_socio");
  if (socio !== true) return json({ erro: "acesso restrito aos sócios" }, 403);

  const adm = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const { data: seg } = await adm.from("jarvis_segredos").select("nome, valor")
    .in("nome", ["elevenlabs", "elevenlabs_voz", "azure_fala", "azure_regiao", "azure_voz"]);
  const val = (n: string) => seg?.find((s) => s.nome === n)?.valor || "";
  const chave = val("elevenlabs"), voz = val("elevenlabs_voz");
  const az = { chave: val("azure_fala"), regiao: val("azure_regiao"), voz: val("azure_voz") };
  const corpo = await req.json().catch(() => ({}));
  const acao = corpo.acao || "falar";
  if (acao === "status") return json({ chave: !!(az.chave || chave), voz: !!((az.chave && az.voz) || voz), azure: !!az.chave, azureVoz: az.voz ? az.voz.replace(/^pt-BR-|Neural$/g, "") : "", azureVozId: az.voz });

  // ---------------- Azure ----------------
  // Pronúncia do nome (08/12): "JARVIS" / "J.A.R.V.I.S." em maiúsculas a voz soletrava. O certo é como no filme, em inglês:
  // "DJÁR-vis" (/ˈdʒɑːrvɪs/, J de "Djavan", força na 1ª sílaba). Escrito "Djárvis" a voz brasileira fala exatamente assim.
  const pronuncia = (t: string) => t.replace(/\bJ\.A\.R\.V\.I\.S\.(?=\s+[a-zà-ú])/g, "Djárvis").replace(/\bj\.?\s?a\.?\s?r\.?\s?v\.?\s?i\.?\s?s\b/gi, "Djárvis");
  const ssml = (nome: string, texto: string) => {
    const esc = pronuncia(texto).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    return `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="pt-BR"><voice name="${nome}">` +
      `<prosody rate="+6%" pitch="-2%">${esc}</prosody></voice></speak>`;
  };
  const falarAzure = (nome: string, texto: string) => fetch(`https://${az.regiao}.tts.speech.microsoft.com/cognitiveservices/v1`, {
    method: "POST",
    headers: { "Ocp-Apim-Subscription-Key": az.chave, "Content-Type": "application/ssml+xml",
      "X-Microsoft-OutputFormat": "audio-24khz-48kbitrate-mono-mp3", "User-Agent": "jarvis-gobbo" },
    body: ssml(nome, texto),
  });
  const b64 = (buf: ArrayBuffer) => { let s = ""; const u = new Uint8Array(buf); for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s); };

  if (acao === "amostras_azure") {
    if (!az.chave) return json({ semChave: true }, 400);
    const l = await fetch(`https://${az.regiao}.tts.speech.microsoft.com/cognitiveservices/voices/list`, { headers: { "Ocp-Apim-Subscription-Key": az.chave } });
    if (!l.ok) return json({ erro: "Azure " + l.status + ": " + (await l.text()).slice(0, 200) }, 502);
    const todas = await l.json() as { ShortName: string; Locale: string; Gender: string; LocalName?: string }[];
    const masc = todas.filter((v) => v.Locale === "pt-BR" && v.Gender === "Male");
    // as mais naturais primeiro (multilíngues/HD), depois as demais
    masc.sort((a, b) => Number(/Multilingual|HD/.test(b.ShortName)) - Number(/Multilingual|HD/.test(a.ShortName)));
    const escolhidas = masc.slice(0, 8);
    const amostras = [];
    for (const v of escolhidas) {
      const r = await falarAzure(v.ShortName, AMOSTRA);
      if (r.ok) amostras.push({ id: v.ShortName, nome: v.LocalName || v.ShortName.replace(/^pt-BR-|Neural$/g, ""), audio: b64(await r.arrayBuffer()) });
    }
    if (!amostras.length) return json({ erro: "nenhuma voz masculina em português disponível nessa região" }, 502);
    return json({ amostras, provedor: "azure" });
  }
  if (acao === "escolher_azure") {
    if (!/^pt-BR-[A-Za-z0-9:-]+$/.test(String(corpo.id || ""))) return json({ erro: "voz inválida" }, 400);
    await adm.from("jarvis_segredos").upsert({ nome: "azure_voz", valor: String(corpo.id), atualizado_em: new Date().toISOString() });
    return json({ ok: true });
  }
  if (acao === "falar" && az.chave && az.voz) {
    const texto = String(corpo.texto || "").slice(0, 1500).trim();
    if (!texto) return json({ erro: "sem texto" }, 400);
    let r = await falarAzure(az.voz, texto);
    for (let t = 1; t <= 2 && !r.ok && (r.status === 429 || r.status >= 500); t++) { // oscilação da Azure: mesma voz, nova tentativa
      await new Promise((ok) => setTimeout(ok, 400 * t)); r = await falarAzure(az.voz, texto);
    }
    if (r.ok) return new Response(r.body, { headers: { ...cors, "Content-Type": "audio/mpeg", "Cache-Control": "no-store" } });
    // identidade (08/12): nunca troca para outra voz (ElevenLabs); o app mostra a resposta por escrito
    return json({ erro: "Azure " + r.status + ": " + (await r.text()).slice(0, 200) }, 502);
  }
  if (!chave) return json({ semChave: true }, 400);
  const h = { "xi-api-key": chave, "Content-Type": "application/json" };

  if (acao === "desenhar") {
    const r = await fetch(`${API}/text-to-voice/design?output_format=mp3_44100_128`, {
      method: "POST", headers: h,
      body: JSON.stringify({ voice_description: DESCRICAO, text: AMOSTRA, model_id: "eleven_ttv_v3", guidance_scale: 5 }),
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) return json({ erro: "ElevenLabs " + r.status + ": " + JSON.stringify(d).slice(0, 300) }, 502);
    return json({ amostras: (d.previews || []).map((p: { generated_voice_id: string; audio_base_64: string }) => ({ id: p.generated_voice_id, audio: p.audio_base_64 })) });
  }

  if (acao === "escolher") {
    if (!corpo.id) return json({ erro: "sem amostra" }, 400);
    const r = await fetch(`${API}/text-to-voice`, {
      method: "POST", headers: h,
      body: JSON.stringify({ voice_name: "JARVIS Gobbo", voice_description: DESCRICAO, generated_voice_id: String(corpo.id) }),
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok || !d.voice_id) return json({ erro: "ElevenLabs " + r.status + ": " + JSON.stringify(d).slice(0, 300) }, 502);
    await adm.from("jarvis_segredos").upsert({ nome: "elevenlabs_voz", valor: d.voice_id, atualizado_em: new Date().toISOString() });
    return json({ ok: true });
  }

  // falar
  if (!voz) return json({ semVoz: true }, 400);
  const texto = String(corpo.texto || "").slice(0, 1500).trim();
  if (!texto) return json({ erro: "sem texto" }, 400);
  // frases curtas (avisos) no modelo rápido; respostas no v3 (o mesmo da criação da voz, mais natural);
  // sempre em português (language_code "pt"). Se o modelo recusar, tenta o seguinte da lista.
  const modelos = corpo.rapido ? ["eleven_flash_v2_5", "eleven_multilingual_v2"] : ["eleven_v3", "eleven_flash_v2_5", "eleven_multilingual_v2"];
  let r: Response | null = null, erro = "";
  for (const modelo of modelos) {
    const corpoTts: Record<string, unknown> = { text: texto, model_id: modelo,
      voice_settings: { stability: 0.5, similarity_boost: 0.8, style: 0.3, use_speaker_boost: true, speed: 1.05 } };
    if (modelo !== "eleven_multilingual_v2") corpoTts.language_code = "pt";
    r = await fetch(`${API}/text-to-speech/${voz}?output_format=mp3_44100_64`, {
      method: "POST", headers: { ...h, Accept: "audio/mpeg" }, body: JSON.stringify(corpoTts) });
    if (r.ok) break;
    erro = "ElevenLabs " + r.status + " (" + modelo + "): " + (await r.text()).slice(0, 200);
    if (r.status === 401 || r.status === 429) break; // chave/crédito: não adianta trocar de modelo
  }
  if (!r || !r.ok) return json({ erro }, 502);
  return new Response(r.body, { headers: { ...cors, "Content-Type": "audio/mpeg", "Cache-Control": "no-store" } });
});

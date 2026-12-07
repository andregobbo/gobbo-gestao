// JARVIS · bom dia: manchetes do Google Notícias (RSS público) sobre os temas da Gobbo.
// Não recebe nem envia nenhum dado da empresa: só busca notícias públicas por tema.
const TEMAS: [string, string][] = [
  ["Transporte e logística", "transporte rodoviário de cargas OR caminhoneiros OR logística rodovias"],
  ["Diesel e combustíveis", "preço do diesel OR Petrobras diesel OR combustíveis ANP"],
  ["Economia", "dólar OR Selic OR inflação IPCA economia brasileira"],
  ["Bebidas e água mineral", "água mineral mercado OR indústria de bebidas Brasil"],
  ["Mundo", "principais notícias do mundo hoje"],
];
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const limpa = (s: string) => s.replace(/<!\[CDATA\[|\]\]>/g, "").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").trim();

async function buscar(q: string) {
  const url = `https://news.google.com/rss/search?q=${encodeURIComponent(q + " when:2d")}&hl=pt-BR&gl=BR&ceid=BR:pt-419`;
  const xml = await (await fetch(url, { headers: { "User-Agent": "Mozilla/5.0 (compatible; noticias)" } })).text();
  return [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].slice(0, 4).map(m => {
    const it = m[1];
    const tag = (t: string) => limpa((it.match(new RegExp(`<${t}[^>]*>([\\s\\S]*?)</${t}>`)) || [])[1] || "");
    const fonte = tag("source");
    let titulo = tag("title");
    if (fonte && titulo.endsWith(" - " + fonte)) titulo = titulo.slice(0, -(fonte.length + 3));
    return { titulo, fonte, link: tag("link"), data: tag("pubDate") };
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const out = await Promise.all(TEMAS.map(async ([tema, q]) => {
    try { return { tema, itens: await buscar(q) }; } catch { return { tema, itens: [] }; }
  }));
  return new Response(JSON.stringify({ em: new Date().toISOString(), temas: out }),
    { headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "max-age=900" } });
});

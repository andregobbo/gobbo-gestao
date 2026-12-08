// JARVIS · Apple Saúde: recebe do Atalho do iPhone do André (automação diária) o resumo da noite e do dia anterior:
// horas de sono, passos, frequência cardíaca em repouso e energia ativa. Só aceita com o token pessoal (o cofre guarda
// apenas o hash sha-256). Guarda os últimos 30 dias em notas_internas 'jarvis_corpo' (só sócios leem), para o bom dia.
import { createClient } from "npm:@supabase/supabase-js@2";

const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { "Content-Type": "application/json" } });
const sha256 = async (t: string) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t)))]
  .map((b) => b.toString(16).padStart(2, "0")).join("");

// número em qualquer formato que o Atalho mande ("6,5", "6.5 h", "8 200", 8200, ["7000","1200"] → soma)
function num(v: unknown): number | null {
  if (v == null || v === "") return null;
  if (Array.isArray(v)) { const xs = v.map(num).filter((x): x is number => x != null); return xs.length ? xs.reduce((a, b) => a + b, 0) : null; }
  if (typeof v === "number") return isFinite(v) ? v : null;
  const s = String(v).split(/\n/).map((x) => x.trim()).filter(Boolean);
  if (s.length > 1) return num(s);
  const m = String(v).replace(/\s/g, "").replace(",", ".").match(/-?\d+(\.\d+)?/);
  return m ? +m[0] : null;
}
// sono: aceita horas decimais, minutos ou segundos (o Atalho costuma mandar a soma das durações em segundos)
function horasSono(v: unknown): number | null {
  const n = num(v);
  if (n == null || n <= 0) return null;
  const h = n > 3600 ? n / 3600 : n > 24 ? n / 60 : n;
  return h > 0 && h < 20 ? Math.round(h * 10) / 10 : null;
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ erro: "use POST" }, 405);
  const token = req.headers.get("x-jarvis-saude") || "";
  if (token.length < 30) return json({ erro: "sem token" }, 401);
  const adm = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const { data: seg } = await adm.from("jarvis_segredos").select("valor").eq("nome", "saude_token_hash").maybeSingle();
  if (!seg?.valor || seg.valor !== await sha256(token)) return json({ erro: "token inválido" }, 401);

  const c = await req.json().catch(() => ({}));
  const hoje = new Date().toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });
  const reg = {
    data: hoje,
    sono_h: horasSono(c.sono ?? c.sono_h ?? c.sleep),
    passos: (() => { const p = num(c.passos ?? c.steps); return p != null ? Math.round(p) : null; })(),
    fc_repouso: (() => { const f = num(c.fc_repouso ?? c.fc ?? c.resting_hr); return f != null && f > 25 && f < 200 ? Math.round(f) : null; })(),
    energia_kcal: (() => { const e = num(c.energia ?? c.kcal); return e != null ? Math.round(e) : null; })(),
    recebido_em: new Date().toISOString(),
  };
  if (reg.sono_h == null && reg.passos == null && reg.fc_repouso == null && reg.energia_kcal == null) return json({ erro: "nenhum dado reconhecido" }, 400);
  const { data: n } = await adm.from("notas_internas").select("texto").eq("chave", "jarvis_corpo").maybeSingle();
  let lista: { data: string }[] = [];
  try { lista = n?.texto ? JSON.parse(n.texto) : []; } catch { lista = []; }
  lista = [...lista.filter((x) => x.data !== hoje), reg].slice(-30);
  await adm.from("notas_internas").upsert({ chave: "jarvis_corpo", texto: JSON.stringify(lista), atualizado_em: new Date().toISOString() });
  return json({ ok: true, recebido: reg });
});

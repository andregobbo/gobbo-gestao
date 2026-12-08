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

// duração de uma amostra de sono como o Atalho manda: segundos ("1800"), relógio ("28:09" = m:ss, "1:06:52" = h:mm:ss) ou "7 h 20 min"
function segundos(v: string): number | null {
  const t = v.trim();
  if (!t) return null;
  const r = t.match(/^(\d+):(\d{1,2})(?::(\d{1,2}))?$/);
  if (r) return r[3] != null ? +r[1] * 3600 + +r[2] * 60 + +r[3] : +r[1] * 60 + +r[2];
  const hm = t.match(/(?:(\d+(?:[.,]\d+)?)\s*h)?\s*(?:(\d+)\s*min)?\s*(?:(\d+)\s*s)?/i);
  if (hm && (hm[1] || hm[2] || hm[3])) return (hm[1] ? +hm[1].replace(",", ".") * 3600 : 0) + (hm[2] ? +hm[2] * 60 : 0) + (hm[3] ? +hm[3] : 0);
  const n = num(t);
  return n == null ? null : n;
}
const linhas = (v: unknown) => (Array.isArray(v) ? v.map(String) : String(v ?? "").split(/\n/)).map((x) => x.trim()).filter(Boolean);
// soma só o tempo dormindo: ignora "Em Cama"/"Acordado" quando houver fases de sono; se só houver "Em Cama", usa ela
function sonoPorFases(dur: unknown, tipos: unknown): number | null {
  const d = linhas(dur), t = linhas(tipos);
  if (!d.length) return null;
  const seg = d.map(segundos);
  const fora = (x: string) => /cama|bed|acordad|awake/i.test(x);
  const usarTipos = t.length === d.length && t.some((x) => !fora(x));
  let s = 0;
  seg.forEach((x, i) => { if (x != null && (!usarTipos || !fora(t[i]))) s += x; });
  return s > 0 ? s : null;
}
const inteiro = (v: unknown) => { const xs = linhas(v).map((x) => parseFloat(x.replace(/\s/g, "").replace(/[.,](\d{3})(?!\d)/g, "$1").replace(",", "."))).filter((x) => isFinite(x)); return xs.length ? xs.reduce((a, b) => a + b, 0) : null; };

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ erro: "use POST" }, 405);
  const token = req.headers.get("x-jarvis-saude") || "";
  const teste = token === "COLE_AQUI_O_TOKEN_DO_JARVIS"; // modo teste do Atalho recém-importado: só mostra o que leu, não grava nada
  if (!teste && token.length < 30) return json({ erro: "sem token" }, 401);
  const adm = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const { data: seg } = await adm.from("jarvis_segredos").select("valor").eq("nome", "saude_token_hash").maybeSingle();
  if (!teste && (!seg?.valor || seg.valor !== await sha256(token))) return json({ erro: "token inválido" }, 401);

  const c = await req.json().catch(() => ({}));
  const hoje = new Date().toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });
  const reg = {
    data: hoje,
    sono_h: c.sono_tipo != null || /:/.test(String(c.sono ?? "")) ? (() => { const x = sonoPorFases(c.sono, c.sono_tipo); return x == null ? null : horasSono(x / 3600); })() : horasSono(c.sono ?? c.sono_h ?? c.sleep),
    passos: (() => { const p = typeof (c.passos ?? c.steps) === "number" ? num(c.passos ?? c.steps) : inteiro(c.passos ?? c.steps); return p != null ? Math.round(p) : null; })(),
    fc_repouso: (() => { const f = num(c.fc_repouso ?? c.fc ?? c.resting_hr); return f != null && f > 25 && f < 200 ? Math.round(f) : null; })(),
    energia_kcal: (() => { const e = num(c.energia ?? c.kcal); return e != null ? Math.round(e) : null; })(),
    recebido_em: new Date().toISOString(),
  };
  if (teste) return json({ teste: true, aviso: "Leitura OK. Agora cole o token do JARVIS no cabeçalho x-jarvis-saude.", leu: reg, bruto: c });
  if (reg.sono_h == null && reg.passos == null && reg.fc_repouso == null && reg.energia_kcal == null) return json({ erro: "nenhum dado reconhecido" }, 400);
  const { data: n } = await adm.from("notas_internas").select("texto").eq("chave", "jarvis_corpo").maybeSingle();
  let lista: { data: string }[] = [];
  try { lista = n?.texto ? JSON.parse(n.texto) : []; } catch { lista = []; }
  lista = [...lista.filter((x) => x.data !== hoje), reg].slice(-30);
  await adm.from("notas_internas").upsert({ chave: "jarvis_corpo", texto: JSON.stringify(lista), atualizado_em: new Date().toISOString() });
  return json({ ok: true, recebido: reg });
});

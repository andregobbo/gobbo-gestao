#!/usr/bin/env python3
"""Backup diário e criptografado do banco do Gobbo Gestão (Supabase).

- Exporta TODAS as tabelas do esquema public (paginando), compacta (gzip) e criptografa (AES-256, openssl, PBKDF2 200 mil voltas).
- Grava em privado/backups (Mac, disco com FileVault, fora do Git) e numa cópia no OneDrive (Gobbo-Backup).
- Mantém os últimos 30 backups em cada lugar.
- Segredos NUNCA ficam aqui (o repositório é público): vêm do Chaves (Keychain) do macOS, cadastrados pelo André:
    gobbo-backup-supabase  -> chave secreta do Supabase (sb_secret_...)
    gobbo-backup-senha     -> senha que criptografa o backup (guardar também no app Senhas!)
Restaurar/ler:  openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 -in ARQUIVO.enc -pass pass:SENHA | gunzip > backup.json
"""
import datetime, gzip, json, os, subprocess, sys, urllib.request, urllib.parse

URL = "https://uafyxzseyyevvdwnctfm.supabase.co"
RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DESTINOS = [os.path.join(RAIZ, "privado", "backups"),
            os.path.expanduser("~/Library/CloudStorage/OneDrive-Pessoal/Gobbo-Backup")]
MANTER = 30
PULAR = {"backups", "jarvis_segredos", "jarvis_push_config"}  # cópias internas (23 MB) e cofres de chaves: não saem do servidor
LOG = os.path.join(RAIZ, "privado", "backups", "backup.log")


def log(msg):
    os.makedirs(os.path.dirname(LOG), exist_ok=True)
    linha = f"{datetime.datetime.now():%Y-%m-%d %H:%M:%S} {msg}"
    print(linha)
    with open(LOG, "a") as f:
        f.write(linha + "\n")


def segredo(nome):
    r = subprocess.run(["security", "find-generic-password", "-s", nome, "-w"], capture_output=True, text=True)
    if r.returncode != 0 or not r.stdout.strip():
        raise SystemExit(f"falta o segredo '{nome}' no Chaves do macOS")
    return r.stdout.strip()


def pedir(caminho, chave, extra=None):
    req = urllib.request.Request(URL + caminho, headers={"apikey": chave, "Accept": "application/json", **(extra or {})})
    with urllib.request.urlopen(req, timeout=120) as r:
        return json.loads(r.read().decode("utf-8"))


def tabelas(chave):
    spec = pedir("/rest/v1/", chave, {"Accept": "application/openapi+json"})
    return sorted(p.strip("/") for p in spec.get("paths", {}) if p.count("/") == 1 and p != "/" and not p.startswith("/rpc")
                  and p.strip("/") not in PULAR)


def exportar(chave, tabela):
    linhas, ini, passo = [], 0, 1000
    while True:
        lote = pedir(f"/rest/v1/{urllib.parse.quote(tabela)}?select=*", chave,
                     {"Range-Unit": "items", "Range": f"{ini}-{ini + passo - 1}"})
        linhas += lote
        if len(lote) < passo:
            return linhas
        ini += passo


# Configuração do Claude no Mac (pedido do André em 07/12/2026): rotinas, memória, ajustes e os agendadores do Mac.
# As conversas (≈1 GB) ficam de fora para o backup diário continuar pequeno.
CLAUDE = [("~/.claude/scheduled-tasks", "*/SKILL.md"), ("~/.claude/projects/-Users-mac-Projetos-gobbo-gestao/memory", "*.md"),
          ("~/.claude", "settings.json"), ("~/.claude", "CLAUDE.md"), ("~/Library/LaunchAgents", "com.gobbo.*.plist"),
          ("/Library/Gobbo", "vigia-rotinas.py"), ("/Library/LaunchDaemons", "com.gobbo.*.plist")]


def claude():
    import glob
    arqs = {}
    for base, padrao in CLAUDE:
        for f in sorted(glob.glob(os.path.join(os.path.expanduser(base), padrao))):
            try:
                with open(f, encoding="utf-8") as h:
                    arqs[f.replace(os.path.expanduser("~"), "~")] = h.read()
            except OSError:
                pass
    return arqs


def main():
    chave, senha = segredo("gobbo-backup-supabase"), segredo("gobbo-backup-senha")
    dados, total = {}, 0
    falhas = []
    for t in tabelas(chave):
        try:
            dados[t] = exportar(chave, t)
        except Exception as e:  # uma visão quebrada não derruba o backup inteiro
            falhas.append(f"{t} ({e})")
            continue
        total += len(dados[t])
    if falhas:
        log("aviso: não exportadas: " + "; ".join(falhas))
    cl = claude()
    pacote = gzip.compress(json.dumps({"gerado_em": datetime.datetime.now().isoformat(), "tabelas": dados, "claude": cl},
                                      ensure_ascii=False, default=str).encode("utf-8"))
    env = {**os.environ, "GOBBO_BKP": senha}
    cifrado = subprocess.run(["openssl", "enc", "-aes-256-cbc", "-pbkdf2", "-iter", "200000", "-salt", "-pass", "env:GOBBO_BKP"],
                             input=pacote, capture_output=True, env=env, check=True).stdout
    nome = f"gobbo-{datetime.date.today():%Y-%m-%d}.json.gz.enc"
    for d in DESTINOS:
        if "OneDrive" in d and not os.path.isdir(os.path.dirname(d)):
            log(f"OneDrive não encontrado ({d}); só cópia local")
            continue
        try:
            os.makedirs(d, exist_ok=True)
            with open(os.path.join(d, nome), "wb") as f:
                f.write(cifrado)
            antigos = sorted(x for x in os.listdir(d) if x.startswith("gobbo-") and x.endswith(".enc"))
            for x in antigos[:-MANTER]:
                os.remove(os.path.join(d, x))
        except PermissionError:
            if "OneDrive" not in d:
                raise
            # o macOS barra o launchd de gravar no OneDrive; a conferência da tarde copia o arquivo local para lá
            log(f"aviso: OneDrive bloqueado pelo macOS; {nome} ficou só no Mac (conferência da tarde copia)")
    log(f"OK {nome}: {len(dados)} tabelas, {total} registros, {len(cl)} arquivos do Claude, {len(cifrado) // 1024} KB criptografados")


if __name__ == "__main__":
    try:
        main()
    except SystemExit as e:
        log(f"FALHOU: {e}")
        sys.exit(1)
    except Exception as e:  # noqa
        log(f"FALHOU: {type(e).__name__}: {e}")
        sys.exit(1)

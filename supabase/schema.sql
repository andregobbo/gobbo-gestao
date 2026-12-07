-- =====================================================================
-- Gobbo Logística – Plataforma de gestão
-- Esquema do banco (Supabase / PostgreSQL)
-- Rode este arquivo UMA vez no SQL Editor do Supabase; depois rode seed.sql.
-- =====================================================================

create extension if not exists "pgcrypto";

-- ---------------------------------------------------------------------
-- Perfis de acesso (1 linha por usuário do Supabase Auth)
--   papel = 'socio'     -> acesso total
--   papel = 'motorista' -> vê/lança só as próprias viagens e vê o próprio acerto
-- ---------------------------------------------------------------------
create table if not exists public.perfis (
  id uuid primary key references auth.users (id) on delete cascade,
  nome text not null,
  email text,
  papel text not null default 'motorista' check (papel in ('socio', 'motorista')),
  motorista_id uuid,
  criado_em timestamptz not null default now()
);

create table if not exists public.config (
  id text primary key default 'geral',
  taxa_cartao numeric(6, 4) not null default 0.0899,
  saldo_inicial numeric(14, 2) not null default 0
);

create table if not exists public.categorias (
  id uuid primary key default gen_random_uuid(),
  nome text not null unique,
  grupo text not null,
  ordem int not null default 0
);

create table if not exists public.caminhoes (
  id uuid primary key default gen_random_uuid(),
  nome text not null,
  modelo text,
  placa text,
  ano int,
  situacao text not null default 'ativo' check (situacao in ('ativo', 'vendido', 'parado')),
  venc_seguro date,
  venc_licenciamento date,
  km int,
  obs text
);

create table if not exists public.motoristas (
  id uuid primary key default gen_random_uuid(),
  nome text not null,
  apelido text,
  caminhao_id uuid references public.caminhoes (id) on delete set null,
  admissao date,
  fixo numeric(12, 2) not null default 3500,
  media_ref numeric(12, 2) not null default 200,
  ativo boolean not null default true,
  obs text
);

alter table public.perfis
  drop constraint if exists perfis_motorista_fk,
  add constraint perfis_motorista_fk foreign key (motorista_id) references public.motoristas (id) on delete set null;

create table if not exists public.tabela_fretes (
  id uuid primary key default gen_random_uuid(),
  cidade text not null unique,
  valor_16 numeric(12, 2),
  valor_18 numeric(12, 2)
);

-- Semanas de fechamento com a Levíssima
create table if not exists public.semanas (
  id uuid primary key default gen_random_uuid(),
  codigo text not null unique,          -- ex.: '18.09 a 24.09'
  inicio date not null,
  fim date not null,
  status text not null default 'aberta' check (status in ('aberta', 'fechada', 'paga')),
  total_oficial numeric(14, 2),
  obs text
);

-- Fretes (Kanban: agendado -> em_rota -> entregue -> fechado -> recebido)
create table if not exists public.fretes (
  id uuid primary key default gen_random_uuid(),
  data date not null,
  semana_id uuid references public.semanas (id) on delete set null,
  motorista_id uuid references public.motoristas (id) on delete set null,
  caminhao_id uuid references public.caminhoes (id) on delete set null,
  origem text,
  cliente text not null,
  cidade text,
  tipo text not null default 'Entrega',
  valor numeric(14, 2) not null default 0,
  status text not null default 'agendado' check (status in ('agendado', 'em_rota', 'entregue', 'fechado', 'recebido')),
  fonte text,
  obs text,
  criado_por uuid default auth.uid(),
  criado_em timestamptz not null default now()
);
create index if not exists fretes_data_idx on public.fretes (data);
create index if not exists fretes_motorista_idx on public.fretes (motorista_id);

-- Despesas / contas a pagar (Kanban derivado de vencimento + status)
create table if not exists public.despesas (
  id uuid primary key default gen_random_uuid(),
  competencia date not null,
  vencimento date,
  pagamento date,
  categoria text not null,
  descricao text not null,
  fornecedor text,
  caminhao_id uuid references public.caminhoes (id) on delete set null,
  motorista_id uuid references public.motoristas (id) on delete set null,
  forma text,                             -- 'Pago por sócio' e 'Abatimento' não saem do caixa
  valor numeric(14, 2) not null default 0,
  status text not null default 'a_pagar' check (status in ('a_pagar', 'pago')),
  obs text,
  criado_em timestamptz not null default now()
);
create index if not exists despesas_comp_idx on public.despesas (competencia);
create index if not exists despesas_venc_idx on public.despesas (vencimento);

create table if not exists public.recebimentos (
  id uuid primary key default gen_random_uuid(),
  data date not null,
  semana_id uuid references public.semanas (id) on delete set null,
  descricao text not null,
  tipo text not null,                     -- 'Abatimento', 'Crédito anterior', 'Aporte via cartão (bruto)', 'Recebido por sócio' não entram no caixa
  valor numeric(14, 2) not null default 0,
  obs text,
  criado_em timestamptz not null default now()
);

-- Acertos mensais dos motoristas (Kanban: aberto -> conferido -> pago)
create table if not exists public.acertos (
  id uuid primary key default gen_random_uuid(),
  competencia date not null,              -- 1º dia do mês
  motorista_id uuid references public.motoristas (id) on delete set null,
  motorista_nome text,
  fixo numeric(12, 2) not null default 0,
  comissao numeric(12, 2),
  media numeric(12, 2) not null default 0,
  pernoite numeric(12, 2) not null default 0,
  extras numeric(12, 2) not null default 0,
  vales numeric(12, 2) not null default 0,
  media_paga numeric(12, 2) not null default 0,
  pagamento date,
  status text not null default 'aberto' check (status in ('aberto', 'conferido', 'pago')),
  obs text
);

-- Manutenção da frota (Kanban: solicitada -> em_oficina -> concluida -> paga)
create table if not exists public.manutencoes (
  id uuid primary key default gen_random_uuid(),
  titulo text not null,
  caminhao_id uuid references public.caminhoes (id) on delete set null,
  oficina text,
  valor numeric(14, 2),
  status text not null default 'solicitada' check (status in ('solicitada', 'em_oficina', 'concluida', 'paga')),
  data date not null default current_date,
  obs text
);

-- ---------------------------------------------------------------------
-- Funções auxiliares de permissão
-- ---------------------------------------------------------------------
create or replace function public.is_socio() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.perfis where id = auth.uid() and papel = 'socio');
$$;

create or replace function public.meu_motorista() returns uuid
language sql stable security definer set search_path = public as $$
  select motorista_id from public.perfis where id = auth.uid();
$$;

-- Novo usuário -> cria perfil. Só e-mails da tabela acesso_permitido (definida mais abaixo, só sócios editam)
-- podem criar conta; o papel vem de lá. Qualquer outro cadastro é recusado.
create or replace function public.novo_usuario() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_papel text;
begin
  select papel into v_papel from public.acesso_permitido where lower(email) = lower(new.email);
  if v_papel is null then
    raise exception 'Cadastro não autorizado: e-mail fora da lista de acesso da Gobbo Investimentos';
  end if;
  insert into public.perfis (id, nome, email, papel)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'nome', split_part(new.email, '@', 1)), new.email, v_papel)
  on conflict (id) do nothing;
  return new;
end;
$$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.novo_usuario();

-- ---------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['perfis','config','categorias','caminhoes','motoristas','tabela_fretes','semanas',
                           'fretes','despesas','recebimentos','acertos','manutencoes'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists socio_tudo on public.%I', t);
    execute format('create policy socio_tudo on public.%I for all to authenticated using (public.is_socio()) with check (public.is_socio())', t);
  end loop;
end $$;

-- Leitura geral para qualquer usuário logado (dados de referência)
do $$
declare t text;
begin
  foreach t in array array['config','categorias','caminhoes','motoristas','tabela_fretes','semanas'] loop
    execute format('drop policy if exists leitura_logado on public.%I', t);
    execute format('create policy leitura_logado on public.%I for select to authenticated using (true)', t);
  end loop;
end $$;

-- Perfil: cada um vê o próprio
drop policy if exists perfil_proprio on public.perfis;
create policy perfil_proprio on public.perfis for select to authenticated using (id = auth.uid());

-- Motorista: vê e lança as próprias viagens (não pode alterar valor de fretes já fechados)
drop policy if exists motorista_ve_fretes on public.fretes;
create policy motorista_ve_fretes on public.fretes for select to authenticated
  using (motorista_id = public.meu_motorista());
drop policy if exists motorista_lanca_fretes on public.fretes;
create policy motorista_lanca_fretes on public.fretes for insert to authenticated
  with check (motorista_id = public.meu_motorista() and status in ('agendado', 'em_rota', 'entregue'));
drop policy if exists motorista_move_fretes on public.fretes;
create policy motorista_move_fretes on public.fretes for update to authenticated
  using (motorista_id = public.meu_motorista() and status in ('agendado', 'em_rota', 'entregue'))
  with check (motorista_id = public.meu_motorista() and status in ('agendado', 'em_rota', 'entregue'));

-- Motorista: vê o próprio acerto
drop policy if exists motorista_ve_acerto on public.acertos;
create policy motorista_ve_acerto on public.acertos for select to authenticated
  using (motorista_id = public.meu_motorista());

-- Tempo real (atualiza as telas de todos quando alguém lança algo)
do $$
declare t text;
begin
  foreach t in array array['fretes','despesas','recebimentos','acertos','manutencoes','semanas'] loop
    begin
      execute format('alter publication supabase_realtime add table public.%I', t);
    exception when duplicate_object then null;
    end;
  end loop;
end $$;

-- =====================================================================
-- v2 – Frota (inspirado em Cobli, Sofit, Prolog, Trizy): abastecimentos,
-- manutenção preventiva por km/data e checklist diário do motorista.
-- Pode rodar de novo com segurança (if not exists).
-- =====================================================================
alter table public.caminhoes add column if not exists meta_km_l numeric(6, 2);   -- consumo esperado (km/L)

-- Abastecimentos: registro operacional (o valor financeiro entra no acerto do posto, em Despesas)
create table if not exists public.abastecimentos (
  id uuid primary key default gen_random_uuid(),
  data date not null default current_date,
  caminhao_id uuid references public.caminhoes (id) on delete set null,
  motorista_id uuid references public.motoristas (id) on delete set null,
  km int,                                 -- odômetro no abastecimento (obrigatório no app)
  litros numeric(10, 2) not null,
  valor numeric(12, 2),
  posto text,
  tanque_cheio boolean not null default true,
  obs text,
  criado_por uuid default auth.uid(),
  criado_em timestamptz not null default now()
);
create index if not exists abast_cam_idx on public.abastecimentos (caminhao_id, km);

-- Plano de manutenção preventiva (ex.: troca de óleo a cada 20.000 km ou 180 dias)
create table if not exists public.planos_manutencao (
  id uuid primary key default gen_random_uuid(),
  caminhao_id uuid references public.caminhoes (id) on delete cascade,
  item text not null,
  intervalo_km int,
  intervalo_dias int,
  ultimo_km int,
  ultima_data date,
  obs text
);

-- Checklist diário do motorista (antes de sair)
create table if not exists public.checklists (
  id uuid primary key default gen_random_uuid(),
  data date not null default current_date,
  caminhao_id uuid references public.caminhoes (id) on delete set null,
  motorista_id uuid references public.motoristas (id) on delete set null,
  km int,
  itens jsonb not null default '{}'::jsonb, -- {"Pneus": true, "Freios": false, ...}
  problemas text,
  status text not null default 'ok' check (status in ('ok', 'atencao', 'resolvido')),
  criado_por uuid default auth.uid(),
  criado_em timestamptz not null default now()
);

do $$
declare t text;
begin
  foreach t in array array['abastecimentos','planos_manutencao','checklists'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists socio_tudo on public.%I', t);
    execute format('create policy socio_tudo on public.%I for all to authenticated using (public.is_socio()) with check (public.is_socio())', t);
    begin
      execute format('alter publication supabase_realtime add table public.%I', t);
    exception when duplicate_object then null;
    end;
  end loop;
end $$;

drop policy if exists leitura_logado on public.planos_manutencao;
create policy leitura_logado on public.planos_manutencao for select to authenticated using (true);

drop policy if exists motorista_abast on public.abastecimentos;
create policy motorista_abast on public.abastecimentos for select to authenticated using (motorista_id = public.meu_motorista());
drop policy if exists motorista_abast_ins on public.abastecimentos;
create policy motorista_abast_ins on public.abastecimentos for insert to authenticated with check (motorista_id = public.meu_motorista());

drop policy if exists motorista_check on public.checklists;
create policy motorista_check on public.checklists for select to authenticated using (motorista_id = public.meu_motorista());
drop policy if exists motorista_check_ins on public.checklists;
create policy motorista_check_ins on public.checklists for insert to authenticated with check (motorista_id = public.meu_motorista());

-- =====================================================================
-- v3 – Bônus semanal por média de consumo (km/L)
-- Regra: média < 3,50 = sem bônus; 3,50–3,79 = R$150; >= 3,80 = R$200.
-- Semana = sábado a sexta; cálculo e lançamento automáticos no sábado ~14h (Brasília).
-- =====================================================================
alter table public.config add column if not exists bonus_faixa1_km_l numeric(5, 2) not null default 3.50;
alter table public.config add column if not exists bonus_faixa1_valor numeric(10, 2) not null default 150;
alter table public.config add column if not exists bonus_faixa2_km_l numeric(5, 2) not null default 3.80;
alter table public.config add column if not exists bonus_faixa2_valor numeric(10, 2) not null default 200;

create table if not exists public.bonus_media (
  id uuid primary key default gen_random_uuid(),
  semana_ini date not null,               -- sábado
  semana_fim date not null,               -- sexta
  motorista_id uuid references public.motoristas (id) on delete set null,
  caminhao_id uuid references public.caminhoes (id) on delete set null,
  km numeric(10, 1),
  litros numeric(10, 2),
  media numeric(6, 2),
  valor numeric(10, 2) not null default 0,
  despesa_id uuid references public.despesas (id) on delete set null,
  alerta text,
  calculado_em timestamptz not null default now(),
  unique (semana_ini, motorista_id)
);
alter table public.bonus_media enable row level security;
drop policy if exists socio_tudo on public.bonus_media;
create policy socio_tudo on public.bonus_media for all to authenticated using (public.is_socio()) with check (public.is_socio());
drop policy if exists motorista_ve_bonus on public.bonus_media;
create policy motorista_ve_bonus on public.bonus_media for select to authenticated using (motorista_id = public.meu_motorista());

-- Calcula a média da semana de cada motorista e lança o bônus como despesa "a pagar".
-- A partir do fechamento de 24/10/2026: segunda até o próprio sábado do fechamento (abastecimentos do sábado entram).
-- Antes disso: sábado anterior até sexta.
create or replace function public.calcular_bonus_media(p_sabado date default null)
returns setof public.bonus_media language plpgsql security definer set search_path = public as $$
declare
  v_sab date := coalesce(p_sabado, (now() at time zone 'America/Sao_Paulo')::date);
  v_ini date; v_fim date; m record; cfg record;
  v_km numeric; v_l numeric; v_media numeric; v_val numeric; v_ant int; v_ult int; v_desp uuid; v_alerta text;
begin
  -- Só sócio (pelo app) ou o agendamento do pg_cron (sem usuário) podem calcular.
  if auth.uid() is not null and not public.is_socio() then
    raise exception 'Apenas sócios podem calcular o bônus';
  end if;
  v_sab := v_sab - ((extract(dow from v_sab)::int + 1) % 7); -- ajusta para o sábado da data (dow 6 = sábado)
  if v_sab >= date '2026-10-24' then
    v_ini := v_sab - 5; v_fim := v_sab;
  else
    v_ini := v_sab - 7; v_fim := v_sab - 1;
  end if;
  select * into cfg from public.config limit 1;
  for m in select * from public.motoristas where ativo loop
    select max(km) into v_ant from public.abastecimentos a where a.motorista_id = m.id and a.data < v_ini;
    select max(km), sum(litros) into v_ult, v_l from public.abastecimentos a where a.motorista_id = m.id and a.data between v_ini and v_fim;
    continue when v_ult is null or v_ant is null or coalesce(v_l, 0) = 0;
    v_km := v_ult - v_ant; v_media := round(v_km / v_l, 2);
    v_alerta := case when v_media > 5 or v_media < 2 then 'Média fora do normal – confira se falta abastecimento ou KM digitado errado' end;
    v_val := case when v_alerta is not null then 0
                  when v_media >= cfg.bonus_faixa2_km_l then cfg.bonus_faixa2_valor
                  when v_media >= cfg.bonus_faixa1_km_l then cfg.bonus_faixa1_valor else 0 end;
    v_desp := null;
    if v_val > 0 and v_alerta is null
       and not exists (select 1 from public.bonus_media b where b.semana_ini = v_ini and b.motorista_id = m.id and b.despesa_id is not null) then
      insert into public.despesas (competencia, vencimento, categoria, descricao, fornecedor, motorista_id, caminhao_id, forma, valor, status, obs)
      values (v_sab, v_sab, 'Bônus motorista', 'Bônus média semana ' || to_char(v_ini, 'DD/MM') || '–' || to_char(v_fim, 'DD/MM') || ' – ' || m.nome,
              m.nome, m.id, m.caminhao_id, 'PIX', v_val, 'a_pagar', 'Média ' || v_media || ' km/L (' || v_km || ' km / ' || v_l || ' L) – automático')
      returning id into v_desp;
    end if;
    insert into public.bonus_media (semana_ini, semana_fim, motorista_id, caminhao_id, km, litros, media, valor, despesa_id, alerta)
    values (v_ini, v_fim, m.id, m.caminhao_id, v_km, v_l, v_media, v_val, v_desp, v_alerta)
    on conflict (semana_ini, motorista_id) do update set km = excluded.km, litros = excluded.litros, media = excluded.media,
      valor = excluded.valor, alerta = excluded.alerta, calculado_em = now(),
      despesa_id = coalesce(public.bonus_media.despesa_id, excluded.despesa_id);
  end loop;
  return query select * from public.bonus_media where semana_ini = v_ini;
end $$;
-- Por padrão o Postgres libera EXECUTE para todos (inclusive anon): fecha e libera só para logados.
revoke execute on function public.calcular_bonus_media(date) from public, anon;
grant execute on function public.calcular_bonus_media(date) to authenticated;
-- novo_usuario só roda pelo gatilho de cadastro; ninguém precisa chamá-la pela API.
revoke execute on function public.novo_usuario() from public, anon, authenticated;

-- Agendamento: todo sábado às 14h de Brasília (17h UTC). Requer a extensão pg_cron
-- (Supabase › Database › Extensions › pg_cron › Enable). Se ainda não estiver ativa, este bloco só avisa.
do $$
begin
  create extension if not exists pg_cron;
  perform cron.unschedule(jobid) from cron.job where jobname = 'bonus_media_sabado';
  perform cron.schedule('bonus_media_sabado', '0 17 * * 6', 'select public.calcular_bonus_media()');
exception when others then
  raise notice 'pg_cron indisponível – ative a extensão pg_cron e rode este bloco de novo (%).', sqlerrm;
end $$;

-- =====================================================================
-- v4 – Holding Gobbo Participações: várias empresas, sócios, livro-caixa único e dívidas
-- Sinal do saldo sócio × empresa: positivo = a empresa deve ao sócio.
-- Máquina de cartão (Perfiltex/InfinitePay): sócio recebe aporte do valor bruto;
-- a empresa recebe o líquido e lança a taxa (8,99%) como despesa.
-- =====================================================================
create table if not exists public.empresas (
  id text primary key,
  nome text not null,
  tipo text not null default 'operacional' check (tipo in ('holding','operacional','familia')),
  cnpj text,
  cor text,
  ordem int not null default 0,
  pai_id text references public.empresas(id),
  ativa boolean not null default true,
  obs text
);
create table if not exists public.socios (
  id text primary key,
  nome text not null,
  cor text,
  ordem int not null default 0
);
create table if not exists public.dividas (
  id uuid primary key default gen_random_uuid(),
  credor text not null,
  empresa_id text references public.empresas(id),
  descricao text,
  principal numeric(14,2),
  juros text,
  inicio date,
  status text not null default 'aberta' check (status in ('aberta','quitada','renegociada')),
  obs text
);
create table if not exists public.movimentos (
  id uuid primary key default gen_random_uuid(),
  data date not null,
  empresa_id text references public.empresas(id),
  tipo text not null check (tipo in ('receita','despesa','aporte','retirada','emprestimo_entrada','emprestimo_pagamento','socio_socio','transferencia','saldo_inicial')),
  categoria text,
  descricao text,
  valor numeric(14,2) not null default 0,
  valor_bruto numeric(14,2),
  socio_id text references public.socios(id),
  socio_destino_id text references public.socios(id),
  pago_por text,              -- sócio ou empresa que pagou/recebeu no lugar da empresa
  divida_id uuid references public.dividas(id) on delete set null,
  forma text,
  status text not null default 'pago' check (status in ('previsto','a_pagar','pago')),
  vencimento date,
  conferir boolean not null default false,
  nota text,
  fonte text,
  anexo text,
  origem_ref text unique,     -- chave da importação (evita duplicar ao importar de novo)
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
create index if not exists mov_data_idx on public.movimentos (data);
create index if not exists mov_emp_idx on public.movimentos (empresa_id, data);
-- Saldos dos sócios na Logística partem do "FECHAMENTO CAMINHÃO" de 02/05/2024.
alter table public.config add column if not exists corte_saldo_logistica date default '2024-05-03';

insert into public.empresas (id,nome,tipo,cnpj,cor,ordem,pai_id) values
 ('holding','Gobbo Participações e Investimentos','holding',null,'#0b2e59',0,null),
 ('logistica','Gobbo Logística e Serviços','operacional',null,'#1f6feb',1,'holding'),
 ('sky_cl','SkyFit Campo Limpo Paulista','operacional',null,'#e8590c',2,'holding'),
 ('sky_morato','SkyFit Francisco Morato','operacional',null,'#c2255c',3,'holding'),
 ('familia','Família / Pessoal','familia',null,'#6f42c1',4,null)
on conflict (id) do update set nome=excluded.nome, tipo=excluded.tipo, cnpj=coalesce(excluded.cnpj, public.empresas.cnpj), cor=excluded.cor, ordem=excluded.ordem, pai_id=excluded.pai_id;
insert into public.socios (id,nome,cor,ordem) values
 ('andre','André','#1f6feb',1),('nicolas','Nicolas','#2f9e44',2),('leonardo','Leonardo','#e8590c',3)
on conflict (id) do nothing;

do $$
declare t text;
begin
  foreach t in array array['empresas','socios','dividas','movimentos'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists socio_tudo on public.%I', t);
    execute format('create policy socio_tudo on public.%I for all to authenticated using (public.is_socio()) with check (public.is_socio())', t);
    begin execute format('alter publication supabase_realtime add table public.%I', t);
    exception when duplicate_object then null; end;
  end loop;
end $$;

-- =====================================================================
-- v5 – Conferência: perguntas pendentes e registro do OK dos sócios
-- =====================================================================
create table if not exists public.pendencias (
  id uuid primary key default gen_random_uuid(),
  ordem int not null default 0,
  area text,
  pergunta text not null,
  resposta text,
  status text not null default 'aguardando' check (status in ('aguardando','respondida','ok')),
  respondido_em timestamptz,
  respondido_por text,
  criado_em timestamptz not null default now()
);
alter table public.movimentos add column if not exists conferido_em timestamptz;
alter table public.movimentos add column if not exists conferido_por text;
alter table public.pendencias enable row level security;
drop policy if exists socio_tudo on public.pendencias;
create policy socio_tudo on public.pendencias for all to authenticated using (public.is_socio()) with check (public.is_socio());
do $$ begin alter publication supabase_realtime add table public.pendencias; exception when duplicate_object then null; end $$;

-- ============================================================
-- v6 – Conciliação bancária, comprovantes (Storage) e orçamento × realizado
-- ============================================================
alter table public.movimentos add column if not exists conciliado_ref text;      -- id da transação no extrato (FITID do OFX ou hash da linha)
alter table public.movimentos add column if not exists conciliado_conta text;    -- conta bancária conciliada (ex.: "Sicoob Logística")
alter table public.movimentos add column if not exists conciliado_em timestamptz;
alter table public.movimentos add column if not exists comprovante text;         -- caminho do arquivo no Storage (bucket comprovantes)
create index if not exists movimentos_conciliado_ref_idx on public.movimentos (conciliado_ref);

create table if not exists public.orcamentos (
  id uuid primary key default gen_random_uuid(),
  empresa_id text not null references public.empresas(id),
  categoria text not null,
  ano int not null,
  valor_mensal numeric(14,2) not null default 0,
  obs text,
  atualizado_em timestamptz default now(),
  unique (empresa_id, categoria, ano)
);
alter table public.orcamentos enable row level security;
drop policy if exists socio_tudo on public.orcamentos;
create policy socio_tudo on public.orcamentos for all to authenticated using (public.is_socio()) with check (public.is_socio());
do $$ begin alter publication supabase_realtime add table public.orcamentos; exception when duplicate_object then null; end $$;

-- comprovantes: bucket privado, só sócios leem/gravam
insert into storage.buckets (id, name, public, file_size_limit)
values ('comprovantes', 'comprovantes', false, 10485760)
on conflict (id) do nothing;
drop policy if exists comprovantes_socios on storage.objects;
create policy comprovantes_socios on storage.objects for all to authenticated
  using (bucket_id = 'comprovantes' and public.is_socio())
  with check (bucket_id = 'comprovantes' and public.is_socio());

-- ============================================================
-- v7 – Registro de erros do app (diagnóstico de aparelhos)
-- ============================================================
create table if not exists public.erros_app (
  id uuid primary key default gen_random_uuid(),
  criado_em timestamptz default now(),
  usuario uuid default auth.uid(),
  etapa text, mensagem text, detalhe text, aparelho text, versao text
);
alter table public.erros_app enable row level security;
drop policy if exists registra on public.erros_app;
create policy registra on public.erros_app for insert to authenticated with check (usuario = auth.uid());
drop policy if exists socio_le on public.erros_app;
create policy socio_le on public.erros_app for select to authenticated using (public.is_socio());

-- ---------------------------------------------------------------------
-- v13 – Proteção dos dados (03/10/2026): informações exclusivas dos sócios da Gobbo Investimentos
-- ---------------------------------------------------------------------
-- 1) Sem login (anon) = nenhum acesso a tabelas, sequências ou funções
revoke all on all tables in schema public from anon;
revoke all on all sequences in schema public from anon;
revoke execute on all functions in schema public from anon;
alter default privileges for role postgres in schema public revoke all on tables from anon;
alter default privileges for role postgres in schema public revoke all on sequences from anon;
alter default privileges for role postgres in schema public revoke execute on functions from anon;
alter default privileges for role postgres in schema public revoke execute on functions from public;
revoke execute on function public.is_socio() from public, anon;
revoke execute on function public.meu_motorista() from public, anon;
grant execute on function public.is_socio() to authenticated;
grant execute on function public.meu_motorista() to authenticated;

-- 2) Lista de e-mails autorizados a criar conta (os e-mails são cadastrados direto no banco, nunca neste arquivo)
create table if not exists public.acesso_permitido (
  email text primary key,
  papel text not null default 'motorista' check (papel in ('socio','motorista')),
  criado_em timestamptz not null default now()
);
alter table public.acesso_permitido enable row level security;
drop policy if exists socio_tudo on public.acesso_permitido;
create policy socio_tudo on public.acesso_permitido for all to authenticated using (public.is_socio()) with check (public.is_socio());
revoke execute on function public.novo_usuario() from public, anon, authenticated;

-- 3) Leitura restrita: usuário logado sem vínculo não vê nada; motorista vinculado vê só o necessário
drop policy if exists leitura_logado on public.caminhoes;
drop policy if exists leitura_logado on public.categorias;
drop policy if exists leitura_logado on public.config;
drop policy if exists leitura_logado on public.planos_manutencao;
drop policy if exists leitura_logado on public.motoristas;
drop policy if exists leitura_logado on public.semanas;
drop policy if exists leitura_logado on public.tabela_fretes;
drop policy if exists vinculado_le on public.caminhoes;
drop policy if exists vinculado_le on public.categorias;
drop policy if exists vinculado_le on public.config;
drop policy if exists vinculado_le on public.planos_manutencao;
drop policy if exists proprio_le on public.motoristas;
create policy vinculado_le on public.caminhoes for select to authenticated using (public.meu_motorista() is not null);
create policy vinculado_le on public.categorias for select to authenticated using (public.meu_motorista() is not null);
create policy vinculado_le on public.config for select to authenticated using (public.meu_motorista() is not null);
create policy vinculado_le on public.planos_manutencao for select to authenticated using (public.meu_motorista() is not null);
create policy proprio_le on public.motoristas for select to authenticated using (id = public.meu_motorista());

-- 4) Notas internas sigilosas: textos com saldos/nomes ficam só no banco (o conteúdo nunca vai para este arquivo)
create table if not exists public.notas_internas (
  chave text primary key,
  texto text not null,
  atualizado_em timestamptz not null default now()
);
alter table public.notas_internas enable row level security;
drop policy if exists socio_tudo on public.notas_internas;
create policy socio_tudo on public.notas_internas for all to authenticated using (public.is_socio()) with check (public.is_socio());

-- 5) Auditoria: toda inclusão, alteração e exclusão fica registrada; ninguém edita a auditoria
create table if not exists public.auditoria (
  id bigserial primary key,
  quando timestamptz not null default now(),
  usuario uuid,
  papel text,
  tabela text not null,
  operacao text not null,
  registro_id text,
  antes jsonb,
  depois jsonb
);
create index if not exists auditoria_quando_idx on public.auditoria (quando desc);
create index if not exists auditoria_tab_idx on public.auditoria (tabela, registro_id);
alter table public.auditoria enable row level security;
drop policy if exists socio_le on public.auditoria;
create policy socio_le on public.auditoria for select to authenticated using (public.is_socio());
revoke insert, update, delete, truncate on public.auditoria from authenticated, anon;

create or replace function public.audita() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_reg jsonb := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
begin
  insert into public.auditoria (usuario, papel, tabela, operacao, registro_id, antes, depois)
  values (auth.uid(), coalesce(auth.role(), current_user), tg_table_name, tg_op,
          coalesce(v_reg ->> 'id', v_reg ->> 'chave', v_reg ->> 'email'),
          case when tg_op <> 'INSERT' then to_jsonb(old) end,
          case when tg_op <> 'DELETE' then to_jsonb(new) end);
  return coalesce(new, old);
end $$;
revoke execute on function public.audita() from public, anon, authenticated;

do $$
declare t text;
begin
  foreach t in array array['fretes','despesas','recebimentos','movimentos','abastecimentos','acertos','manutencoes',
    'semanas','dividas','bonus_media','pendencias','orcamentos','tabela_fretes','motoristas','caminhoes','config',
    'empresas','socios','perfis','acesso_permitido','notas_internas','categorias','planos_manutencao','checklists'] loop
    execute format('drop trigger if exists auditoria_trg on public.%I', t);
    execute format('create trigger auditoria_trg after insert or update or delete on public.%I for each row execute function public.audita()', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- v14 – Backup diário dentro do banco (03/10/2026): cópia completa de todas as tabelas, 30 dias guardados
-- (junto com a tabela auditoria, nenhum lançamento se perde: dá para restaurar qualquer registro)
-- ---------------------------------------------------------------------
create table if not exists public.backups (
  id bigserial primary key,
  criado_em timestamptz not null default now(),
  tabela text not null,
  linhas int not null,
  dados jsonb not null
);
create index if not exists backups_criado_idx on public.backups (criado_em desc, tabela);
alter table public.backups enable row level security;
drop policy if exists socio_le on public.backups;
create policy socio_le on public.backups for select to authenticated using (public.is_socio());
revoke insert, update, delete, truncate on public.backups from authenticated, anon;

create or replace function public.fazer_backup() returns table (tabela text, linhas int)
language plpgsql security definer set search_path = public as $$
declare t text; n int; d jsonb;
begin
  if auth.uid() is not null and not public.is_socio() then raise exception 'Apenas sócios'; end if;
  foreach t in array array['config','categorias','caminhoes','motoristas','tabela_fretes','semanas','fretes','despesas',
    'recebimentos','acertos','manutencoes','abastecimentos','planos_manutencao','checklists','bonus_media','empresas',
    'socios','dividas','movimentos','pendencias','orcamentos','notas_internas','perfis','acesso_permitido'] loop
    execute format('select count(*), coalesce(jsonb_agg(to_jsonb(x)), ''[]''::jsonb) from public.%I x', t) into n, d;
    insert into public.backups (tabela, linhas, dados) values (t, n, d);
    tabela := t; linhas := n; return next;
  end loop;
  delete from public.backups b where b.criado_em < now() - interval '30 days';
end $$;
revoke execute on function public.fazer_backup() from public, anon;
grant execute on function public.fazer_backup() to authenticated;

do $$
begin
  perform cron.unschedule(jobid) from cron.job where jobname = 'backup_diario';
  perform cron.schedule('backup_diario', '0 6 * * *', 'select public.fazer_backup()');   -- 3h de Brasília
exception when others then
  raise notice 'pg_cron indisponível – ative a extensão e rode este bloco de novo (%).', sqlerrm;
end $$;

-- JARVIS: fila de tarefas e melhorias pedidas por voz/texto no painel (jarvis.html).
-- O Claude lê esta fila (rotina agendada), executa e responde em "resposta".
create table if not exists public.jarvis_tarefas (
  id uuid primary key default gen_random_uuid(),
  criado_em timestamptz not null default now(),
  tipo text not null default 'tarefa' check (tipo in ('tarefa', 'melhoria', 'lembrete')),
  texto text not null,
  status text not null default 'nova' check (status in ('nova', 'em_andamento', 'feita', 'recusada')),
  resposta text,
  destino text not null default 'claude',   -- futuro: 'chatgpt'
  atualizado_em timestamptz not null default now()
);
alter table public.jarvis_tarefas enable row level security;
drop policy if exists socio_tudo on public.jarvis_tarefas;
create policy socio_tudo on public.jarvis_tarefas for all to authenticated using (public.is_socio()) with check (public.is_socio());
drop trigger if exists auditoria_trg on public.jarvis_tarefas;
create trigger auditoria_trg after insert or update or delete on public.jarvis_tarefas for each row execute function public.audita();

-- JARVIS · registro de acessos (modo intruso). Só inserir e ler; ninguém altera nem apaga pelo app.
create table if not exists public.jarvis_acessos (
  id uuid primary key default gen_random_uuid(),
  em timestamptz not null default now(),
  evento text not null check (evento in ('intruso','negado','liberado')),
  aparelho text,
  detalhe text
);
alter table public.jarvis_acessos enable row level security;
create policy socio_ler on public.jarvis_acessos for select to authenticated using (public.is_socio());
create policy socio_registrar on public.jarvis_acessos for insert to authenticated with check (public.is_socio());
create trigger auditoria_trg after insert or update or delete on public.jarvis_acessos for each row execute function public.audita();

-- JARVIS · alertas de segurança pessoal (coação, emergência, posição). Só inserir e ler.
create table if not exists public.jarvis_alertas (
  id uuid primary key default gen_random_uuid(),
  em timestamptz not null default now(),
  tipo text not null check (tipo in ('coacao','emergencia','posicao','liberado')),
  lat double precision, lon double precision, precisao_m double precision,
  aparelho text, detalhe text
);
alter table public.jarvis_alertas enable row level security;
create policy socio_ler on public.jarvis_alertas for select to authenticated using (public.is_socio());
create policy socio_registrar on public.jarvis_alertas for insert to authenticated with check (public.is_socio());
create trigger auditoria_trg after insert or update or delete on public.jarvis_alertas for each row execute function public.audita();

-- ============ JARVIS · avisos por notificação push (07/12/2026) ============
-- jarvis_avisos: rotinas/alertas gravam aqui; gatilho chama a Edge Function jarvis-push (pg_net) que envia aos aparelhos.
-- jarvis_push_inscricoes: aparelhos ativados. jarvis_push_config: token + chaves VAPID (sem política: só o servidor lê).
-- Detalhes completos na migração "jarvis_avisos_push" e "jarvis_aviso_intruso" (modo intruso vira aviso urgente).

-- JARVIS · tarefa da fila concluída (ou recusada) vira aviso para o André (push + aviso ao vivo). Migração jarvis_tarefa_concluida_aviso.
create or replace function public.jarvis_tarefa_aviso() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status in ('feita','recusada') and old.status is distinct from new.status then
    insert into public.jarvis_avisos (origem, titulo, texto, urgente)
    values ('fila', case when new.status = 'feita' then 'Tarefa concluída' else 'Tarefa não realizada' end,
      left(new.texto, 140) || coalesce(' — ' || left(new.resposta, 300), ''), false);
  end if;
  return new;
end $$;
revoke all on function public.jarvis_tarefa_aviso() from public, anon, authenticated;
drop trigger if exists jarvis_tarefa_aviso_trg on public.jarvis_tarefas;
create trigger jarvis_tarefa_aviso_trg after update of status on public.jarvis_tarefas for each row execute function public.jarvis_tarefa_aviso();

-- JARVIS · cofre da chave do cérebro (migração jarvis_cofre_cerebro). Sem políticas: só a função jarvis-cerebro lê (service role).
create table if not exists public.jarvis_segredos (nome text primary key, valor text not null, atualizado_em timestamptz not null default now());
alter table public.jarvis_segredos enable row level security;
revoke all on public.jarvis_segredos from anon, authenticated;
-- jarvis_definir_chave_cerebro(chave): sócio grava (só aceita sk-ant-…), nunca devolve o valor. jarvis_cerebro_ativo(): diz se há chave.

-- JARVIS · ponte pelo Mac (migração jarvis_ponte_mac): o app grava em jarvis_perguntas, o programa ferramentas/jarvis_ponte.py
-- (LaunchAgent com.gobbo.jarvis-ponte) responde com o Claude Code da assinatura do André; jarvis_ponte.visto_em = sinal de vida.

-- RODADO em 04/12/2026.
-- 27: Agenda compartilhada (agenda_itens) + anotações pessoais em post-its (notas_pessoais).
-- Agenda da UGW (aba "Agenda"): calendário compartilhado por todo o time.
-- Cada linha é um item de um dia:
--   tipo 'nota'   → nota do dia (quem escreveu + texto)
--   tipo 'tarefa' → tarefa com responsável; marcada como feita (feito/feito_por/feito_em)
--   tipo 'feito'  → registro livre do que alguém fez no dia
create table if not exists public.agenda_itens (
  id               uuid primary key default gen_random_uuid(),
  dia              date not null,
  tipo             text not null check (tipo in ('nota', 'tarefa', 'feito')),
  texto            text not null,
  tag              text,          -- etiqueta: ideia, problema, afazer, reuniao, aviso, resultado, financeiro
  responsavel      uuid,          -- tarefa: user_id do responsável (null = todos)
  responsavel_nome text,
  feito            boolean not null default false,
  feito_por        text,
  feito_em         timestamptz,
  autor            uuid,
  autor_nome       text,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create index if not exists agenda_itens_dia_idx on public.agenda_itens (dia);
alter table public.agenda_itens add column if not exists tag text;

alter table public.agenda_itens enable row level security;
drop policy if exists agenda_itens_all on public.agenda_itens;
create policy agenda_itens_all on public.agenda_itens for all using (public.is_member()) with check (public.is_member());
grant select, insert, update, delete on public.agenda_itens to authenticated;
grant all on public.agenda_itens to service_role;
alter publication supabase_realtime add table public.agenda_itens;

select count(*) as agenda_itens from public.agenda_itens;

-- Anotações pessoais (aba "Minhas Anotações"): mural de post-its. Cada pessoa só vê e mexe nas suas.
create table if not exists public.notas_pessoais (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid(),
  texto      text not null default '',
  cor        text not null default 'amarelo',
  fixado     boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists notas_pessoais_user_idx on public.notas_pessoais (user_id, created_at desc);

alter table public.notas_pessoais enable row level security;
drop policy if exists notas_pessoais_dono on public.notas_pessoais;
create policy notas_pessoais_dono on public.notas_pessoais for all
  using (user_id = auth.uid() and public.is_member()) with check (user_id = auth.uid() and public.is_member());
grant select, insert, update, delete on public.notas_pessoais to authenticated;
grant all on public.notas_pessoais to service_role;

select count(*) as notas_pessoais from public.notas_pessoais;

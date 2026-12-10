-- 56: Pix recebidos na Conta Digital Kiwify, no Financeiro (junto do banco), com o aviso de Pix alto no Telegram.
-- A função "kiwify-pix" (supabase/painel/kiwify-pix.ts) lê o extrato da Kiwify a cada 5 minutos e grava aqui
-- cada Pix que ENTROU. Pix a partir do limite (fin_config.pix_limite, padrão R$ 100) é "alto": vai para o
-- Telegram e fica "A Conferir" na Central até alguém marcar como conferido.
-- Substitui os arquivos pix-historico.json / pix-vistos.json do servidor local do PC (Copiloto\servidor.js).
-- Só quem tem acesso ao financeiro lê ou grava (mesma regra das outras tabelas fin_*).

alter table public.fin_config add column if not exists pix_limite numeric(14,2) not null default 100;

create table if not exists public.fin_pix (
  id            text primary key,                     -- 'kw-' + id da transação na Kiwify
  quando        timestamptz not null,                 -- quando o Pix entrou
  dia           date not null,                        -- dia em São Paulo (para somar por dia)
  valor         numeric(14,2) not null,               -- em R$
  nome          text not null default '',             -- quem mandou
  documento     text not null default '',
  banco         text not null default '',
  chave         text not null default '',             -- chave Pix que recebeu
  e2e           text not null default '',             -- identificador do Pix (para devolver)
  descricao     text not null default '',
  situacao      text not null default '',             -- status na Kiwify
  alto          boolean not null default false,       -- valor >= limite na hora em que entrou
  avisado_em    timestamptz,                          -- quando foi para o Telegram (null = ainda não)
  conferido     boolean not null default false,
  conferido_em  timestamptz,
  conferido_por uuid,
  obs           text not null default '',
  created_at    timestamptz not null default now()
);
create index if not exists fin_pix_dia on public.fin_pix (dia);
create index if not exists fin_pix_quando on public.fin_pix (quando desc);
create index if not exists fin_pix_altos on public.fin_pix (quando desc) where alto;

-- total por dia (a tela lê daqui, sem baixar os milhares de Pix pequenos)
create or replace view public.fin_pix_dias with (security_invoker = true) as
  select dia, count(*)::int as qtd, sum(valor)::numeric(14,2) as total, count(*) filter (where alto)::int as altos
  from public.fin_pix group by dia;

alter table public.fin_pix enable row level security;
drop policy if exists fin_all on public.fin_pix;
create policy fin_all on public.fin_pix for all using (public.is_finance()) with check (public.is_finance());
grant select, insert, update, delete on public.fin_pix to authenticated;
grant select on public.fin_pix_dias to authenticated;
grant all on public.fin_pix to service_role;
grant select on public.fin_pix_dias to service_role;

-- tempo real: a tela se atualiza quando entra Pix novo ou alguém marca um como conferido
do $$ begin
  alter publication supabase_realtime add table public.fin_pix;
exception when duplicate_object then null; end $$;

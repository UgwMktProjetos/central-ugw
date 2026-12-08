-- RODADO em 03/12/2026. Função leona-erro publicada (Verify JWT desligado).
-- Erros do fluxo do Leona → aviso na Central (aba "Erros do Leona") + Telegram.
-- O Leona chama a função "leona-erro" (supabase/painel/leona-erro.ts) com o cabeçalho x-leona-key;
-- a função grava aqui e manda no grupo do Telegram (settings.telegram_chat_id). Todo o time vê.

create table if not exists public.leona_erros (
  id          uuid primary key default gen_random_uuid(),
  tipo        text not null,          -- ex.: pagamento_recusado
  valor       numeric,
  funil       text,
  nome        text,                   -- nome da lead
  telefone    text,                   -- telefone da lead (só dígitos)
  dados       jsonb,                  -- tudo o que o Leona mandou
  teste       boolean not null default false,
  telegram_ok boolean,
  visto       boolean not null default false,
  visto_por   text,
  visto_em    timestamptz,
  created_at  timestamptz not null default now()
);
create index if not exists leona_erros_created_idx on public.leona_erros (created_at desc);

alter table public.leona_erros enable row level security;
drop policy if exists leona_erros_all on public.leona_erros;
create policy leona_erros_all on public.leona_erros for all using (public.is_member()) with check (public.is_member());
grant select, insert, update, delete on public.leona_erros to authenticated;
grant all on public.leona_erros to service_role;
alter publication supabase_realtime add table public.leona_erros;

select count(*) as leona_erros from public.leona_erros;

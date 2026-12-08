-- Avisos de queda do Chip Flow já mandados no Telegram (evita repetir). Chave = 'cfq#<id do evento>'.
create table if not exists public.telegram_sent (
  key text primary key,
  created_at timestamptz not null default now()
);
alter table public.telegram_sent enable row level security;

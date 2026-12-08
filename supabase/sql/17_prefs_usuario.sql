-- Preferências de cada usuário (filtros, colunas, campos da ficha) — valem em qualquer aparelho
alter table public.team_members add column if not exists prefs jsonb not null default '{}'::jsonb;

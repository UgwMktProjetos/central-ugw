-- Aba Aquecimento: chips do Chip Flow. Guarda em qual conta do Chip Flow o chip está
-- e quando a sincronização viu o chip cair no Chip Flow (para mover só uma vez).
alter table public.chips add column if not exists chipflow_account text;
alter table public.chips add column if not exists chipflow_down_at timestamptz;
select count(*) as colunas_ok from information_schema.columns
 where table_name = 'chips' and column_name in ('chipflow_account', 'chipflow_down_at');

-- Celular onde o chip está (A, B, C, D, E) — preenchido à mão
alter table public.chips add column if not exists celular text;
alter table public.chips drop constraint if exists chips_celular_check;
alter table public.chips add constraint chips_celular_check check (celular is null or celular in ('A','B','C','D','E'));

-- 45: Agenda com cor por pessoa e ordem manual dos post-its.
-- settings.cores_pessoas = { "<user_id>": "azul", ... } (cor de cada pessoa do time; sem cor = automática)
-- agenda_itens.ordem = posição do post-it dentro do dia (menor = mais em cima; null = ordem automática)
alter table public.settings add column if not exists cores_pessoas jsonb not null default '{}'::jsonb;
alter table public.agenda_itens add column if not exists ordem double precision;

select (select cores_pessoas from public.settings where id = 1) as cores, count(*) filter (where ordem is not null) as com_ordem from public.agenda_itens;

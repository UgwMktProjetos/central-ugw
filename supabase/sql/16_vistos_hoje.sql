-- "Vistos hoje": quem viu o chip no dia (os outros não mexem nele naquele dia)
alter table public.chips add column if not exists visto_em timestamptz;
alter table public.chips add column if not exists visto_por uuid;

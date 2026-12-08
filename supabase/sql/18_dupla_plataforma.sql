-- LEONA e CHIPFLOW ao mesmo tempo: a função check-connections marca aqui {desde, leona, chipflow}; some sozinho quando resolver
alter table public.chips add column if not exists dupla_plataforma jsonb;

-- 41: Aparelhos novos no campo Celular dos chips (tracking-aparelhos de 09/12/2026).
-- Antigos continuam: letras A–F e G5s, e13, A05s, A02. Novos: e20, G7P (Moto G7 Play), A10, A30, A32, RN8 (Redmi Note 8), J2C (Galaxy J2 Core).
alter table public.chips drop constraint if exists chips_celular_check;
alter table public.chips add constraint chips_celular_check check (celular is null or celular in (
  'A', 'B', 'C', 'D', 'E', 'F',
  'G5s', 'e13', 'e20', 'G7P', 'A05s', 'A02', 'A10', 'A30', 'A32', 'RN8', 'J2C'));
select pg_get_constraintdef(oid) from pg_constraint where conname = 'chips_celular_check';

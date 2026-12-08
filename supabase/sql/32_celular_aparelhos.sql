-- Celular: além das letras A–F, os aparelhos com vários WhatsApps Business
-- G5s (Moto G5s, root) · e13 (Moto e13, 4 perfis) · A05s (Galaxy A05s, até 3 WhatsApps) · A02 (Galaxy A02, 1 WhatsApp)
alter table public.chips drop constraint if exists chips_celular_check;
alter table public.chips add constraint chips_celular_check
  check (celular is null or celular in ('A','B','C','D','E','F','G5s','e13','A05s','A02'));

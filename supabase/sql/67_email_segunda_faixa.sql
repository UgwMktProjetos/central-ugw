-- 67: e-mail com duas faixas de chips (15/12/2026). Ex.: Chips 1–10 e 121–125.
-- Pode rodar de novo.
alter table public.email_caixas add column if not exists faixa2_de int, add column if not exists faixa2_ate int;

select count(*) filter (where faixa2_de is not null) as com_segunda_faixa from public.email_caixas;

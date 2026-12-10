-- 58: Gasto da Meta automático e ROI por Campanha e Chip — REMOVIDOS da Central em 10/12/2026 (decisão do dono).
-- Existiram por algumas horas (SQL 48 a 51, funções meta-gasto e leona-vendas). Os dados de anúncio passam a sair do
-- Copiloto de Anúncios, e o Gasto US$ do Faturamento volta a ser digitado.
-- Este arquivo desliga os 4 agendamentos e apaga as tabelas e a view. Os valores que já estão no Faturamento (fin_dias)
-- ficam como estão; só saem as duas colunas que marcavam de onde o gasto veio. As funções são apagadas pelo painel.
select jobname, cron.unschedule(jobname) as desligado from cron.job
 where jobname in ('meta-gasto', 'meta-gasto-fecha-dia', 'leona-vendas', 'leona-vendas-fecha-dia');
drop view if exists public.meta_gasto_dia;
drop table if exists public.meta_gasto, public.meta_contas, public.leona_vendas;
alter table public.fin_dias drop column if exists gasto_fonte, drop column if exists gasto_meta_em;
do $$ begin
  if to_regclass('public.rotinas') is not null then
    delete from public.rotinas where chave in ('meta-gasto', 'leona-vendas');
  end if;
end $$;
select 'removido' as gasto_meta_e_roi,
  (select count(*) from cron.job where jobname like 'meta-gasto%' or jobname like 'leona-vendas%') as agendamentos_restantes,
  to_regclass('public.meta_gasto') is null and to_regclass('public.leona_vendas') is null and to_regclass('public.meta_contas') is null as tabelas_apagadas;

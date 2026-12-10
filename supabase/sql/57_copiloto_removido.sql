-- 57: Copiloto de Anúncios — REMOVIDO da Central em 10/12/2026 (decisão do dono).
-- A área Anúncios existiu por algumas horas: tabelas cop_*, função copiloto-sync e dois agendamentos.
-- Os dados do Copiloto passam a sair direto do Copiloto de Anúncios; a Central fica com o Gasto da Meta e o ROI.
-- Este arquivo apaga o que foi criado no banco. Os agendamentos já tinham sido desligados; a função
-- copiloto-sync é apagada pelo painel (Edge Functions). Não mexe em nenhuma outra tabela.
select jobname, cron.unschedule(jobname) as desligado from cron.job where jobname in ('copiloto-sync', 'copiloto-sync-30d');
drop table if exists public.cop_gasto, public.cop_vendas, public.cop_anuncios, public.cop_conjuntos, public.cop_campanhas,
  public.cop_contas, public.cop_orcamentos_log, public.cop_config, public.cop_sync;

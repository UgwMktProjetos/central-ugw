-- RODADO em 01/12/2026.
-- Puxa o extrato da Conta Simples toda noite às 00:10 de Brasília (03:10 UTC).
-- Rodar só depois de: 20_financeiro.sql, função "conta-simples-sync" publicada e os segredos
-- CONTA_SIMPLES_API_KEY / CONTA_SIMPLES_API_SECRET cadastrados.
select cron.unschedule('conta-simples-sync') where exists (select 1 from cron.job where jobname = 'conta-simples-sync');
select cron.schedule('conta-simples-sync', '10 3 * * *', $$ select public.call_function('conta-simples-sync'); $$);

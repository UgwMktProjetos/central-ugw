-- 49: agenda da função "meta-gasto". Rodar só depois do 48 e de publicar a função.
-- A cada 30 min: lê hoje e ontem. Às 00:05 de Brasília (03:05 UTC): fecha os 3 últimos dias.
select cron.unschedule('meta-gasto') where exists (select 1 from cron.job where jobname = 'meta-gasto');
select cron.schedule('meta-gasto', '*/30 * * * *', $$ select public.call_function('meta-gasto'); $$);
select cron.unschedule('meta-gasto-fecha-dia') where exists (select 1 from cron.job where jobname = 'meta-gasto-fecha-dia');
select cron.schedule('meta-gasto-fecha-dia', '5 3 * * *', $$ select public.call_function('meta-gasto?dias=3'); $$);
select jobname, schedule from cron.job where jobname like 'meta-gasto%';

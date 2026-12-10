-- 51: agenda da função "leona-vendas". Rodar só depois do 50 e de publicar a função.
-- A cada 30 min (no minuto 15 e 45, para não bater com o meta-gasto): hoje e ontem. Às 00:10 de Brasília: os 3 últimos dias.
select cron.unschedule('leona-vendas') where exists (select 1 from cron.job where jobname = 'leona-vendas');
select cron.schedule('leona-vendas', '15,45 * * * *', $$ select public.call_function('leona-vendas'); $$);
select cron.unschedule('leona-vendas-fecha-dia') where exists (select 1 from cron.job where jobname = 'leona-vendas-fecha-dia');
select cron.schedule('leona-vendas-fecha-dia', '10 3 * * *', $$ select public.call_function('leona-vendas?dias=3'); $$);
select jobname, schedule from cron.job where jobname like 'leona-vendas%';

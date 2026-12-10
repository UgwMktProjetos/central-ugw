-- 57: lê os Pix da Kiwify a cada 5 minutos.
-- Rodar só depois de: 56_pix_kiwify.sql, função "kiwify-pix" publicada (Verify JWT DESLIGADO)
-- e os segredos KIWIFY_ACCESS_ID / KIWIFY_PRIVATE_KEY cadastrados.
-- Teste manual antes de agendar: select public.call_function('kiwify-pix');
select cron.unschedule('kiwify-pix') where exists (select 1 from cron.job where jobname = 'kiwify-pix');
select cron.schedule('kiwify-pix', '*/5 * * * *', $$ select public.call_function('kiwify-pix'); $$);

-- 59: Copiloto de Anúncios — desliga a leitura automática.
-- O Copiloto só lê a Meta e a Leona quando alguém clica em "Atualizar Agora" na Central (Anúncios).
-- RODADO em 10/12/2026.
select jobname, cron.unschedule(jobname) as desligado from cron.job where jobname in ('copiloto-sync', 'copiloto-sync-30d');

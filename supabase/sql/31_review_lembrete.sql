-- 31: lembrete do Review do Dia no Telegram, todo dia às 18h de São Paulo (21h UTC).
-- RODADO em 04/12/2026 (job review-lembrete agendado; função publicada com Verify JWT desligado).
-- Precisa da função "review-lembrete" publicada (supabase/painel/review-lembrete.ts, Verify JWT desligado).
select cron.unschedule('review-lembrete') where exists (select 1 from cron.job where jobname = 'review-lembrete');
select cron.schedule('review-lembrete', '0 21 * * *', $$ select public.call_function('review-lembrete'); $$);

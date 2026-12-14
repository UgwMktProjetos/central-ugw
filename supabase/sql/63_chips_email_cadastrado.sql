-- 63: E-mail cadastrado no WhatsApp (14/12/2026).
-- O e-mail planejado de cada chip vem da aba E-mails (faixa de chips de cada caixa, ex.: Chips 1–10).
-- Este campo marca quando o e-mail já foi cadastrado no WhatsApp do chip (vazio = falta cadastrar).
-- Pode rodar de novo.
alter table public.chips add column if not exists email_cadastrado_em timestamptz;

select count(*) filter (where email_cadastrado_em is not null) as ja_cadastrados from public.chips;

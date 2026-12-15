-- 65: Verificação em Duas Etapas do WhatsApp (15/12/2026).
-- Marca quando a verificação em duas etapas foi cadastrada no WhatsApp do chip (vazio = falta cadastrar).
-- Pode rodar de novo.
alter table public.chips add column if not exists duas_etapas_em timestamptz;

select count(*) filter (where duas_etapas_em is not null) as duas_etapas_cadastradas from public.chips;

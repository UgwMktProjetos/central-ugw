-- WhatsApp do chip atualizado ou desatualizado (null = ainda não informado)
alter table public.chips add column if not exists whats_atualizado boolean;

-- RODADO em 03/12/2026 (settings.email_limpeza_auto = true).
-- Limpeza automática do painel E-mails: apaga mensagens com mais de 30 dias.
-- Liga / desliga pelo botão "🧹 Limpeza 30 dias" no painel (settings.email_limpeza_auto, vem ligado).
-- Roda sozinho toda vez que chega um e-mail novo (não precisa de agendador).
alter table public.settings add column if not exists email_limpeza_auto boolean not null default true;

create or replace function public.email_limpeza() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if coalesce((select email_limpeza_auto from public.settings where id = 1), true) then
    delete from public.email_mensagens where recebido_em < now() - interval '30 days';
  end if;
  return null;
end $$;

drop trigger if exists email_limpeza on public.email_mensagens;
create trigger email_limpeza after insert on public.email_mensagens
  for each statement execute function public.email_limpeza();

select email_limpeza_auto from public.settings where id = 1;

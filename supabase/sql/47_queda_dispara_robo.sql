-- 47: quando a Central registra que um número da LEONA caiu (events.type = 'disconnected'),
-- chama na hora o robô "queda-pausa-meta". É a mesma detecção que gera o alerta de queda no grupo.
-- O robô decide o resto: só age das 19h às 09h (São Paulo), confere na Leona que caiu mesmo,
-- pausa as campanhas cujo nome começa com o final do número e avisa no Telegram.
-- Antes vivia fora do repositório como "33_queda_dispara_robo.sql" (já rodado). Igual ao original: rodar de novo não muda nada.
create or replace function public.queda_dispara_robo() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.type = 'disconnected' and new.platform = 'Leona' and coalesce(new.number, '') <> '' then
    perform public.call_function('queda-pausa-meta',
      jsonb_build_object('numero', new.number, 'origem', 'central', 'event_id', new.id));
  end if;
  return new;
end $$;

drop trigger if exists queda_dispara_robo_trg on public.events;
create trigger queda_dispara_robo_trg after insert on public.events
  for each row execute function public.queda_dispara_robo();

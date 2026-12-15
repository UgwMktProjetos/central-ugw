-- 64: Chip Forte continua forte ao voltar (15/12/2026).
-- Antes, quando um Chip Forte que tinha caído era reconectado no ChipFlow (ou voltava para a Leona),
-- o banco zerava was_strong, e no ChipFlow ele recomeça como "aquecendo": a etiqueta 💎 Chip Forte sumia.
-- Regra do Vinícius: uma vez forte, o chip só deixa de ser forte quando
--   • vai para Reposição (perdido, banido de vez);
--   • toma Restrição e depois Em Análise dentro de 7 dias;
--   • toma 2 Restrições, ou 2 Em Análise, dentro de 7 dias.
-- O histórico vem de events (to_status), que o gatilho de log grava depois desta mudança.
-- Pode rodar de novo.
create or replace function public.chips_strong_flag() returns trigger language plpgsql as $f$
declare
  desde timestamptz;
  base  boolean;
begin
  if new.status is distinct from old.status then
    if new.status = 'perdido' then
      new.was_strong := false;
      return new;
    end if;
    base := coalesce(old.was_strong, false);
    if old.status not in ('desconectado', 'restricao', 'em_analise', 'perdido') then
      -- saindo de uma situação conectada: vale também o que ele era agora
      desde := case when old.status_changed_at is not null and old.created_at is not null
                         and old.status_changed_at - old.created_at > interval '1 minute'
                    then old.status_changed_at
                    else coalesce(old.activated_at::timestamptz, old.created_at, old.status_changed_at) end;
      base := base or coalesce(
        (old.status = 'ativo' and coalesce(old.platform, '') <> 'Chip Flow' and old.stage = 'pronto')
        or (old.status = 'ativo' and coalesce(old.platform, '') <> 'Chip Flow' and desde is not null and now() - desde >= interval '15 days')
        or (old.status = 'estoque' and old.platform = 'Chip Flow' and old.stage = 'pronto'), false);
    end if;
    if base and new.status = 'restricao' and exists (
         select 1 from public.events e where e.chip_id = new.id and e.to_status = 'restricao'
            and e.created_at > now() - interval '7 days') then
      base := false; -- 2 restrições em 7 dias
    elsif base and new.status = 'em_analise' and exists (
         select 1 from public.events e where e.chip_id = new.id and e.to_status in ('restricao', 'em_analise')
            and e.created_at > now() - interval '7 days') then
      base := false; -- restrição e depois análise, ou 2 análises, em 7 dias
    end if;
    new.was_strong := base;
  end if;
  return new;
end $f$;

select count(*) filter (where was_strong) as chips_marcados_forte from public.chips;

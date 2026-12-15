-- 64: Chip Forte continua forte ao voltar (15/12/2026).
-- Antes, quando um Chip Forte que tinha caído era reconectado no ChipFlow (ou voltava para a Leona),
-- o banco zerava was_strong, e no ChipFlow ele recomeça como "aquecendo": a etiqueta 💎 Chip Forte sumia.
-- Agora was_strong só zera quando o chip vai para Reposição (perdido). Ao cair, vale o que ele era
-- naquele momento OU o que já tinha. Pode rodar de novo.
create or replace function public.chips_strong_flag() returns trigger language plpgsql as $f$
declare desde timestamptz;
begin
  if new.status is distinct from old.status then
    if new.status = 'perdido' then
      new.was_strong := false;
    elsif new.status in ('desconectado', 'restricao', 'em_analise')
          and old.status not in ('desconectado', 'restricao', 'em_analise') then
      desde := case when old.status_changed_at is not null and old.created_at is not null
                         and old.status_changed_at - old.created_at > interval '1 minute'
                    then old.status_changed_at
                    else coalesce(old.activated_at::timestamptz, old.created_at, old.status_changed_at) end;
      new.was_strong := coalesce(old.was_strong, false) or coalesce(
        (old.status = 'ativo' and coalesce(old.platform, '') <> 'Chip Flow' and old.stage = 'pronto')
        or (old.status = 'ativo' and coalesce(old.platform, '') <> 'Chip Flow' and desde is not null and now() - desde >= interval '15 days')
        or (old.status = 'estoque' and old.platform = 'Chip Flow' and old.stage = 'pronto'), false);
    else
      -- voltou (ChipFlow / Leona) ou mudou entre Desconectado, Restrição e Em Análise: mantém
      new.was_strong := coalesce(old.was_strong, false);
    end if;
  end if;
  return new;
end $f$;

select count(*) filter (where was_strong) as chips_marcados_forte from public.chips;

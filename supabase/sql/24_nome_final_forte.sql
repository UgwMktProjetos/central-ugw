-- RODADO em 03/12/2026: os 28 chips do Leona ficaram "TIM N - 4 últimos" (os que já tinham o final não mudaram).
-- 1) Nome com o final do telefone: chip no Leona chamado "TIM 148" vira "TIM 148 - 8744" (4 últimos dígitos do número).
--    O que vier depois continua: "TIM 45 ovos" → "TIM 45 - 6053 - ovos". Se o nome já tem esses 4 dígitos, não mexe.
--    Vale quando o chip entra no Leona (status ativo) ou quando o nome / número muda estando no Leona.
-- 2) Chip Forte do ChipFlow (stage 'pronto') que foi para o Leona continua Chip Forte: conta para "veio de Chips Fortes"
--    quando cair (was_strong). No app, a etiqueta 💎 Chip Forte aparece no Leona para esses chips.

create or replace function public.chips_nome_final() returns trigger language plpgsql as $$
declare
  fim  text := right(regexp_replace(coalesce(new.number, ''), '\D', '', 'g'), 4);
  base text;
  resto text;
begin
  if new.status = 'ativo' and length(fim) = 4 and coalesce(new.nickname, '') !~ fim
     and new.nickname ~ '^\s*[A-Za-zÀ-ú]+\s*\d+' then
    base  := substring(new.nickname from '^\s*([A-Za-zÀ-ú]+\s*\d+)');
    resto := btrim(regexp_replace(substring(new.nickname from '^\s*[A-Za-zÀ-ú]+\s*\d+(.*)$'), '^\s*-\s*', ''));
    new.nickname := base || ' - ' || fim || case when resto <> '' then ' - ' || resto else '' end;
  end if;
  return new;
end $$;

drop trigger if exists chips_nome_final on public.chips;
create trigger chips_nome_final before insert or update of nickname, number, status on public.chips
  for each row execute function public.chips_nome_final();

-- Chip Forte: mesma função de 10_era_forte_analise.sql, contando também o chip do Leona que veio forte do ChipFlow (stage 'pronto')
create or replace function public.chips_strong_flag() returns trigger language plpgsql as $f$
declare desde timestamptz;
begin
  if new.status is distinct from old.status then
    if new.status in ('desconectado', 'restricao', 'em_analise') then
      if old.status in ('desconectado', 'restricao', 'em_analise') then
        new.was_strong := old.was_strong;
      else
        desde := case when old.status_changed_at is not null and old.created_at is not null
                           and old.status_changed_at - old.created_at > interval '1 minute'
                      then old.status_changed_at
                      else coalesce(old.activated_at::timestamptz, old.created_at, old.status_changed_at) end;
        new.was_strong :=
          (old.status = 'ativo' and coalesce(old.platform, '') <> 'Chip Flow' and old.stage = 'pronto')
          or (old.status = 'ativo' and coalesce(old.platform, '') <> 'Chip Flow' and desde is not null and now() - desde >= interval '15 days')
          or (old.status = 'estoque' and old.platform = 'Chip Flow' and old.stage = 'pronto');
      end if;
    else
      new.was_strong := false;
    end if;
  end if;
  return new;
end $f$;

-- chips que já estão no Leona: acerta o nome agora
update public.chips set nickname = nickname where status = 'ativo';
select nickname from public.chips where status = 'ativo' order by nickname;

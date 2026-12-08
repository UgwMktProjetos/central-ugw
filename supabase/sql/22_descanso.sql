-- RODADO em 02/12/2026 (antes de publicar o site, para a prévia usar os chips reais).
-- No mesmo dia: TIM 148/151/153 (caiu) e TIM 66 (chipflow), que voltaram nas 48 h anteriores, entraram em descanso pela hora em que voltaram.
-- Descanso: chip que voltou para a Leona fica um tempo sem disparar.
--   caiu     = reconectou vindo de Desconectados / Restrição / Em Análise / Reposição
--   chipflow = saiu do aquecimento no ChipFlow para a Leona
--   direto   = foi direto para a Leona (do estoque / reserva, ou entrou novo já na Leona) — também dá para marcar à mão no app
-- chips.descanso_ate = quando pode usar. O app mostra "Prontos para Usar" quando passa; "Usar" / "Liberar Já" zera.
-- Saiu da Leona (caiu de novo etc.) → sai do descanso.
alter table public.chips add column if not exists descanso_ate    timestamptz;
alter table public.chips add column if not exists descanso_desde  timestamptz;
alter table public.chips add column if not exists descanso_origem text check (descanso_origem in ('caiu', 'chipflow', 'direto'));

alter table public.settings add column if not exists descanso_horas_caiu     numeric not null default 120;
alter table public.settings add column if not exists descanso_horas_chipflow numeric not null default 120;
alter table public.settings add column if not exists descanso_horas_direto   numeric not null default 120;

create or replace function public.chips_descanso() returns trigger language plpgsql as $$
declare
  origem text;
  horas  numeric;
begin
  if tg_op = 'INSERT' then
    if new.status = 'ativo' and new.descanso_ate is null then origem := 'direto'; end if;
  elsif new.status is distinct from old.status and new.descanso_ate is not distinct from old.descanso_ate then
    if new.status = 'ativo' then
      origem := case
        when old.status in ('desconectado', 'restricao', 'em_analise', 'perdido') then 'caiu'
        when old.status = 'estoque' and old.platform = 'Chip Flow' then 'chipflow'
        when old.status in ('estoque', 'reserva') then 'direto'
      end;
    else
      new.descanso_ate := null; new.descanso_desde := null; new.descanso_origem := null;
    end if;
  end if;
  if origem is not null then
    select case origem when 'caiu' then descanso_horas_caiu when 'chipflow' then descanso_horas_chipflow else descanso_horas_direto end
      into horas from public.settings where id = 1;
    horas := coalesce(horas, 24);
    if horas > 0 then
      new.descanso_origem := origem;
      new.descanso_desde  := now();
      new.descanso_ate    := now() + make_interval(secs => horas * 3600);
    end if;
  end if;
  return new;
end $$;

drop trigger if exists chips_descanso on public.chips;
create trigger chips_descanso before insert or update on public.chips
  for each row execute function public.chips_descanso();

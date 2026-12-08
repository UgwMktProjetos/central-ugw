-- Celular F + preenchimento pela faixa do número do chip (TIM 01 → 1, "TIM 08 - 8705" → 8)
-- 1–35 F · 36–74 A · 75–115 B · 116–165 C · 166–205 D · 206–246 E
alter table public.chips drop constraint if exists chips_celular_check;
alter table public.chips add constraint chips_celular_check check (celular is null or celular in ('A','B','C','D','E','F'));

update public.chips c set celular = f.cel
from (
  select id, case
    when n between 1 and 35 then 'F'
    when n between 36 and 74 then 'A'
    when n between 75 and 115 then 'B'
    when n between 116 and 165 then 'C'
    when n between 166 and 205 then 'D'
    when n between 206 and 246 then 'E' end as cel
  from (select id, substring(nickname from '\d+')::int as n from public.chips where nickname ~ '\d') x
) f
where f.id = c.id and f.cel is not null and c.celular is distinct from f.cel;

-- chip novo (ou que ganhou nome) sem celular: preenche pela faixa automaticamente
create or replace function public.chips_celular_faixa() returns trigger language plpgsql as $$
declare n int;
begin
  if new.celular is null and new.nickname ~ '\d' then
    n := substring(new.nickname from '\d+')::int;
    new.celular := case
      when n between 1 and 35 then 'F'
      when n between 36 and 74 then 'A'
      when n between 75 and 115 then 'B'
      when n between 116 and 165 then 'C'
      when n between 166 and 205 then 'D'
      when n between 206 and 246 then 'E' end;
  end if;
  return new;
end $$;

drop trigger if exists chips_celular_faixa on public.chips;
create trigger chips_celular_faixa before insert or update of nickname on public.chips
  for each row execute function public.chips_celular_faixa();

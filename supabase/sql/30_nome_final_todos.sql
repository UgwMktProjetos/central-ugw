-- 30: nome com o final do telefone em TODOS os chips (não só no Leona).
-- RODADO em 04/12/2026: 203 chips renomeados.
-- "TIM 01" com número terminando em 0509 vira "TIM 01 - 0509"; o que vier depois continua ("TIM 45 ovos" → "TIM 45 - 6053 - ovos").
-- Se o nome já tem esses 4 dígitos, não mexe. Vale ao cadastrar e sempre que o nome ou o número mudar.
create or replace function public.chips_nome_final() returns trigger language plpgsql as $$
declare
  fim  text := right(regexp_replace(coalesce(new.number, ''), '\D', '', 'g'), 4);
  base text;
  resto text;
begin
  if length(fim) = 4 and coalesce(new.nickname, '') !~ fim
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

-- acerta os nomes que já existem
update public.chips set nickname = nickname
 where length(right(regexp_replace(coalesce(number, ''), '\D', '', 'g'), 4)) = 4
   and nickname !~ right(regexp_replace(coalesce(number, ''), '\D', '', 'g'), 4);

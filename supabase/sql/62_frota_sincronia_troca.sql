-- 62: Frota — a Conta WB mudou, o chip muda de perfil (11/12/2026).
-- Antes, se a Conta WB de um chip mudava para algo que não aponta para o perfil em que ele estava, o chip
-- continuava lá e o perfil não ficava livre. Ex.: TIM 09 mudou para "WB" e continuou no Trabalho do A02;
-- o TIM 08 (WB MALETA) ficou sem perfil.
-- Agora:
--   • "WB" sozinho (ou "WhatsApp Business") = perfil principal;
--   • chip sem Conta WB num aparelho com um perfil só = esse perfil;
--   • se a Conta WB não aponta mais para o perfil atual, o chip sai dele, e os chips que esperavam aquele
--     perfil entram no lugar.
-- Refaz a conta de todos os chips. Pode rodar de novo.

create or replace function public.frota_perfil_do_chip(cel text, conta text) returns uuid
language plpgsql stable security definer set search_path = public as $f$
declare
  ap uuid;
  t  text := lower(trim(coalesce(conta, '')));
  n  text := ltrim(regexp_replace(coalesce(conta, ''), '\D', '', 'g'), '0');
  r  uuid;
begin
  select id into ap from aparelhos where codigo = cel;
  if ap is null then return null; end if;
  if t = '' then
    -- aparelho com um perfil só: o chip sem Conta WB é desse perfil
    if (select count(*) from aparelho_perfis where aparelho_id = ap and app <> 'comum') = 1 then
      select id into r from aparelho_perfis where aparelho_id = ap and app <> 'comum';
    end if;
    return r;
  end if;
  if n <> '' and length(n) <= 3 then
    select id into r from aparelho_perfis
     where aparelho_id = ap and app <> 'comum' and ltrim(regexp_replace(nome, '\D', '', 'g'), '0') = n
     order by ordem limit 1;
    if r is null and not exists (select 1 from aparelho_perfis where aparelho_id = ap and nome ~ '\d') then
      select id into r from aparelho_perfis
       where aparelho_id = ap and app <> 'comum'
       order by ordem, nome offset (n::int - 1) limit 1;
    end if;
    return r;
  end if;
  if t ~ 'maleta|trabalho' then
    select id into r from aparelho_perfis where aparelho_id = ap and app <> 'comum' and tipo = 'trabalho' order by ordem limit 1;
  elsif t ~ 'propriet|dono|principal|business' or t ~ '^w\.?\s*b\.?$' then
    select id into r from aparelho_perfis where aparelho_id = ap and app <> 'comum' and tipo = 'principal' order by ordem limit 1;
  end if;
  return r;
end $f$;

create or replace function public.frota_sincroniza_chip(cid uuid) returns void
language plpgsql security definer set search_path = public as $f$
declare
  c      record;
  alvo   uuid;
  outro  record;
  livres uuid[];
  w      record;
begin
  select * into c from chips where id = cid;
  if not found then return; end if;
  alvo := case when c.status = 'perdido' then null else frota_perfil_do_chip(c.celular, c.wa_account) end;

  -- sai dos perfis do mesmo aparelho que a Conta WB não aponta mais (perfis de outro aparelho: o 52 já tira)
  with x as (
    update aparelho_perfis p set chip_id = null
     where p.chip_id = cid and p.id is distinct from alvo
       and (c.status = 'perdido' or alvo is not null
            or (c.wa_account is not null and trim(c.wa_account) <> ''))
    returning p.id)
  select array_agg(id) into livres from x;

  if alvo is not null and not exists (select 1 from aparelho_perfis where id = alvo and chip_id = cid) then
    select x.id, x.status, x.celular, x.wa_account into outro
      from aparelho_perfis p join chips x on x.id = p.chip_id
     where p.id = alvo;
    -- o perfil tem outro chip que continua apontando para ele: só troca se este estiver mais em uso
    if not (outro.id is not null and outro.status <> 'perdido'
            and frota_perfil_do_chip(outro.celular, outro.wa_account) is not distinct from alvo
            and frota_peso_chip(c.status) <= frota_peso_chip(outro.status)) then
      update aparelho_perfis set chip_id = null where chip_id = cid and id <> alvo;
      update aparelho_perfis set chip_id = cid where id = alvo;
    end if;
  end if;

  -- perfis que ficaram livres: entra o chip que esperava por eles (o mais em uso)
  if livres is not null then
    for w in select x.id from chips x
              where x.id <> cid and x.status <> 'perdido'
                and frota_perfil_do_chip(x.celular, x.wa_account) = any (livres)
                and not exists (select 1 from aparelho_perfis p where p.chip_id = x.id)
              order by frota_peso_chip(x.status) desc, x.updated_at desc
    loop
      perform frota_sincroniza_chip(w.id);
    end loop;
  end if;
end $f$;
revoke all on function public.frota_sincroniza_chip(uuid) from public, anon;

-- refaz: os mais em uso primeiro, depois de novo para quem ficou sem perfil
do $$
declare r record; i int;
begin
  for i in 1..2 loop
    for r in select c.id from chips c join aparelhos a on a.codigo = c.celular
              where c.status <> 'perdido'
              order by frota_peso_chip(c.status) desc, c.updated_at desc
    loop
      perform frota_sincroniza_chip(r.id);
    end loop;
  end loop;
end $$;

-- conferência
select c.celular, c.wa_account as conta_wb, split_part(c.nickname, ' - ', 1) as chip, c.status,
       coalesce(p.nome, 'sem perfil') as perfil_na_frota
  from chips c
  left join aparelho_perfis p on p.chip_id = c.id
 where c.status <> 'perdido' and c.celular in (select codigo from aparelhos)
 order by c.celular, c.wa_account;

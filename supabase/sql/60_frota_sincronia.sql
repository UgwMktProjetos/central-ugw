-- 59: Frota de Aparelhos sincronizada com a tabela de chips (11/12/2026).
-- Antes, a Frota só ligava os chips aos perfis uma vez (no script 52). Chip marcado depois na tabela
-- (Celular + Conta WB) não aparecia no perfil. Agora vale nos dois sentidos, sempre:
--   • Tabela → Frota: ao mudar o Celular, a Conta WB ou a situação de um chip, ele entra no perfil certo.
--   • Frota → Tabela: ao ligar um chip a um perfil na Frota, o Celular e a Conta WB do chip se acertam.
-- Como a Conta WB vira perfil:
--   • com número ("WB 2", "WB03"): o perfil com o mesmo número no nome (WB2, WB02); se os nomes do aparelho
--     não têm número (Principal, Trabalho), o perfil na mesma posição (WB 1 = 1º, WB 2 = 2º);
--   • "maleta" ou "trabalho": o perfil de trabalho;
--   • "proprietário", "dono", "principal" ou "business": o perfil principal.
-- Se o perfil já tem outro chip do mesmo aparelho, quem está ativo fica; o outro aparece em
-- "Chips sem perfil" na Frota. Também acerta todos os chips de agora. Pode rodar de novo.

-- ------------------------------------------------------------------ Conta WB → perfil
create or replace function public.frota_perfil_do_chip(cel text, conta text) returns uuid
language plpgsql stable security definer set search_path = public as $f$
declare
  ap uuid;
  t  text := lower(coalesce(conta, ''));
  n  text := ltrim(regexp_replace(coalesce(conta, ''), '\D', '', 'g'), '0');
  r  uuid;
begin
  select id into ap from aparelhos where codigo = cel;
  if ap is null or t = '' then return null; end if;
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
  elsif t ~ 'propriet|dono|principal|business' then
    select id into r from aparelho_perfis where aparelho_id = ap and app <> 'comum' and tipo = 'principal' order by ordem limit 1;
  end if;
  return r;
end $f$;

-- ------------------------------------------------------------------ coloca um chip no perfil da Conta WB
create or replace function public.frota_sincroniza_chip(cid uuid) returns void
language plpgsql security definer set search_path = public as $f$
declare
  c     record;
  alvo  uuid;
  outro record;
begin
  select * into c from chips where id = cid;
  if not found or c.status = 'perdido' then return; end if;
  alvo := frota_perfil_do_chip(c.celular, c.wa_account);
  if alvo is null then return; end if;
  if exists (select 1 from aparelho_perfis where id = alvo and chip_id = cid) then return; end if;
  select x.id, x.status, x.celular into outro
    from aparelho_perfis p join chips x on x.id = p.chip_id
   where p.id = alvo;
  -- o perfil já tem outro chip que continua neste aparelho: só troca se este estiver ativo e o outro não
  if outro.id is not null and outro.status <> 'perdido'
     and outro.celular is not distinct from c.celular
     and not (c.status = 'ativo' and outro.status <> 'ativo') then
    return;
  end if;
  update aparelho_perfis set chip_id = null where chip_id = cid and id <> alvo;
  update aparelho_perfis set chip_id = cid where id = alvo;
end $f$;
revoke all on function public.frota_sincroniza_chip(uuid) from public, anon;

create or replace function public.chips_frota_sync() returns trigger
language plpgsql security definer set search_path = public as $f$
begin
  if pg_trigger_depth() > 3 then return new; end if;
  if tg_op = 'INSERT' or new.celular is distinct from old.celular or new.wa_account is distinct from old.wa_account
     or new.status is distinct from old.status then
    perform frota_sincroniza_chip(new.id);
  end if;
  return new;
exception when others then
  return new; -- nunca impede salvar o chip
end $f$;
drop trigger if exists chips_frota_sync on public.chips;
create trigger chips_frota_sync after insert or update of celular, wa_account, status on public.chips
  for each row execute function public.chips_frota_sync();

-- ------------------------------------------------------------------ Frota → tabela (Celular e Conta WB)
create or replace function public.aparelho_perfis_celular() returns trigger
language plpgsql security definer set search_path = public as $f$
declare cod text; c record;
begin
  if new.chip_id is null then return new; end if;
  if tg_op = 'UPDATE' and new.chip_id is not distinct from old.chip_id and new.aparelho_id is not distinct from old.aparelho_id
     and new.nome is not distinct from old.nome then
    return new;
  end if;
  select codigo into cod from aparelhos where id = new.aparelho_id;
  select celular, wa_account into c from chips where id = new.chip_id;
  update chips set
    celular    = cod,
    -- a Conta WB só muda se a atual não leva a este perfil
    wa_account = case when frota_perfil_do_chip(cod, c.wa_account) is not distinct from new.id then wa_account else new.nome end
   where id = new.chip_id
     and (celular is distinct from cod or frota_perfil_do_chip(cod, c.wa_account) is distinct from new.id);
  return new;
exception when others then
  return new; -- nunca impede salvar o perfil
end $f$;
drop trigger if exists aparelho_perfis_celular on public.aparelho_perfis;
create trigger aparelho_perfis_celular after insert or update on public.aparelho_perfis
  for each row execute function public.aparelho_perfis_celular();

-- ------------------------------------------------------------------ acerta os chips de agora
-- ativos primeiro (ficam com o perfil se dois chips apontam para o mesmo)
do $$
declare r record;
begin
  for r in select c.id from chips c join aparelhos a on a.codigo = c.celular
            where c.status <> 'perdido' and coalesce(c.wa_account, '') <> ''
            order by (c.status = 'ativo') desc, c.updated_at desc
  loop
    perform frota_sincroniza_chip(r.id);
  end loop;
end $$;

-- conferência: chips com Celular da Frota e o perfil em que ficaram
select c.celular, c.wa_account as conta_wb, split_part(c.nickname, ' - ', 1) as chip, c.status,
       coalesce(p.nome, 'sem perfil') as perfil_na_frota
  from chips c
  left join aparelho_perfis p on p.chip_id = c.id
 where c.status <> 'perdido' and c.celular in (select codigo from aparelhos)
 order by c.celular, c.wa_account;

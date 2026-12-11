-- 61: Frota — quando dois chips apontam para o mesmo perfil, fica o que está mais em uso (11/12/2026).
-- Ordem: ativo > estoque e demais > desconectado, restrição, em análise. Empate: fica quem já estava.
-- Ex.: no A02, o TIM 09 (WB 2, estoque) fica no perfil de trabalho e o TIM 08 (WB Maleta, desconectado)
-- vai para "Chips sem perfil". Refaz a conta de todos os chips de agora. Pode rodar de novo.

create or replace function public.frota_peso_chip(st text) returns int
language sql immutable as $$
  select case when st = 'ativo' then 3 when st in ('desconectado', 'restricao', 'em_analise', 'banido') then 1 else 2 end
$$;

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
  select x.id, x.status, x.celular, x.wa_account into outro
    from aparelho_perfis p join chips x on x.id = p.chip_id
   where p.id = alvo;
  -- o perfil já tem outro chip que continua apontando para ele: só troca se este estiver mais em uso
  if outro.id is not null and outro.status <> 'perdido'
     and frota_perfil_do_chip(outro.celular, outro.wa_account) is not distinct from alvo
     and frota_peso_chip(c.status) <= frota_peso_chip(outro.status) then
    return;
  end if;
  update aparelho_perfis set chip_id = null where chip_id = cid and id <> alvo;
  update aparelho_perfis set chip_id = cid where id = alvo;
end $f$;
revoke all on function public.frota_sincroniza_chip(uuid) from public, anon;

-- refaz: os mais em uso primeiro
do $$
declare r record;
begin
  for r in select c.id from chips c join aparelhos a on a.codigo = c.celular
            where c.status <> 'perdido' and coalesce(c.wa_account, '') <> ''
            order by frota_peso_chip(c.status) desc, c.updated_at desc
  loop
    perform frota_sincroniza_chip(r.id);
  end loop;
end $$;

-- conferência
select c.celular, c.wa_account as conta_wb, split_part(c.nickname, ' - ', 1) as chip, c.status,
       coalesce(p.nome, 'sem perfil') as perfil_na_frota
  from chips c
  left join aparelho_perfis p on p.chip_id = c.id
 where c.status <> 'perdido' and c.celular in (select codigo from aparelhos)
 order by c.celular, c.wa_account;

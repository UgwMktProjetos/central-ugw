-- 68: Motorola One Action tem só 1 perfil de WhatsApp (17/12/2026).
-- Limite vira 1 e saem os perfis vazios (sem chip) além do primeiro. Pode rodar de novo.
update public.aparelhos set limite_perfis = 1, observacoes = '1 perfil de WhatsApp (root impossível).' where codigo = 'ONE';

delete from public.aparelho_perfis p
 using public.aparelhos a
 where a.id = p.aparelho_id and a.codigo = 'ONE' and p.chip_id is null
   and p.id <> (select x.id from public.aparelho_perfis x where x.aparelho_id = a.id order by (x.chip_id is null), x.ordem, x.nome limit 1);

select string_agg(p.nome || coalesce(' = ' || c.nickname, ' (vazio)'), ', ' order by p.ordem) as perfis_one
  from public.aparelho_perfis p join public.aparelhos a on a.id = p.aparelho_id
  left join public.chips c on c.id = p.chip_id
 where a.codigo = 'ONE';

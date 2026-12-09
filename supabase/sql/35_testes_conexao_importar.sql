-- 35: importa os testes de conexão já feitos (08 e 09/12/2026).
-- Hora da conexão = hora em que o ChipFlow viu o chip conectar (evento to_stock). A queda, o motivo,
-- a restrição e a ficha do chip são preenchidos pelo gatilho testes_conexao_ficha (34_testes_conexao.sql).
-- Só importa uma vez (não duplica se rodar de novo).

do $$
declare
  lote uuid := gen_random_uuid();
  c29  uuid;
begin
  if exists (select 1 from public.testes_conexao where observacoes like '[importado]%') then
    raise notice 'já importado'; return;
  end if;

  -- 2) Lote de 10 chips, 08/12/2026 17:35–18:07 (rede anotada como provável)
  insert into public.testes_conexao (chip_id, conectado_em, rede_conexao, rede_uso, lote_id, lote_qtd, intervalo_min, dados_incertos, observacoes)
  select c.id, e.em,
         case when c.nickname ~ '^TIM (05|16|13|15|22) ' then '4g' else 'wifi' end,
         case when c.nickname ~ '^TIM (05|16|13|15|22) ' then '4g' else 'wifi' end,
         lote, 10, 4, true,
         '[importado] Lote de 10 chips em 08/12 entre 17:35 e 18:07. Rede provável: ' ||
         case when c.nickname ~ '^TIM (05|16|13|15|22) ' then '4G.' else 'já no Wi-Fi.' end
    from public.chips c
    join lateral (select min(created_at) em from public.events
                   where chip_id = c.id and type = 'to_stock'
                     and created_at between '2026-12-08 17:30-03' and '2026-12-08 18:15-03') e on e.em is not null
   where c.nickname ~ '^TIM (05|16|13|15|22|28|29|30|33|35) - ';

  -- 3) TIM 29 - 8090: reconectou de manhã e caiu; trocou aparelho e versão do app, caiu de novo e pegou restrição
  select id into c29 from public.chips where nickname = 'TIM 29 - 8090';
  if c29 is not null then
    insert into public.testes_conexao (chip_id, conectado_em, trocou_aparelho, observacoes)
    select c29, min(created_at), false, '[importado] Reconexão da manhã depois de cair na noite anterior (lote de 08/12).'
      from public.events where chip_id = c29 and type = 'to_stock' and created_at between '2026-12-09 09:30-03' and '2026-12-09 09:50-03'
    having min(created_at) is not null;
    insert into public.testes_conexao (chip_id, conectado_em, trocou_aparelho, observacoes)
    select c29, min(created_at), true, '[importado] Trocou o aparelho e a versão do app; caiu de novo e depois pegou restrição.'
      from public.events where chip_id = c29 and type = 'to_stock' and created_at between '2026-12-09 09:50-03' and '2026-12-09 10:20-03'
    having min(created_at) is not null;
  end if;

  -- 1) TIM 51 - 8833, 09/12/2026: iPhone XR, WhatsApp Business oficial, 4G, código de pareamento (QR não carregou)
  insert into public.testes_conexao (chip_id, conectado_em, aparelho_modelo, versao_app, rede_conexao, metodo, problema_conexao, observacoes)
  select c.id, coalesce(e.em, '2026-12-09 14:44-03'), 'iPhone XR', 'WhatsApp Business oficial', '4g', 'codigo', 'qr_nao_carregou',
         '[importado] Caiu 1 vez antes, parado desde 06/12. Resultado em acompanhamento. Anotado como 14:44; '
         || coalesce('o ChipFlow registrou a conexão às ' || to_char(e.em at time zone 'America/Sao_Paulo', 'HH24:MI') || '.', 'sem registro do ChipFlow.')
    from public.chips c
    left join lateral (select max(created_at) em from public.events
                        where chip_id = c.id and type = 'to_stock' and created_at::date = '2026-12-09') e on true
   where c.nickname = 'TIM 51 - 8833';

  -- TIM 33: o ChipFlow não registrou a conexão das ~18:05 (só a queda às 18:11 e a reconexão às 18:14)
  update public.testes_conexao t set conectado_em = '2026-12-08 18:05-03', caiu_em = e.created_at,
    observacoes = observacoes || ' Hora da conexão estimada (~6 min antes da queda): o ChipFlow só registrou a queda às 18:11 e a reconexão às 18:14.'
   from public.events e
  where t.etiqueta like 'TIM 33 %' and t.lote_id = lote and e.chip_id = t.chip_id and e.type = 'disconnected'
    and e.created_at between '2026-12-08 18:05-03' and '2026-12-08 18:13-03' and t.caiu_em is null;
end $$;

select etiqueta, to_char(conectado_em at time zone 'America/Sao_Paulo', 'DD/MM HH24:MI') conectou, rede_conexao rede,
       minutos_ate_cair, motivo_queda, pegou_restricao, quedas_antes
  from public.testes_conexao order by conectado_em;

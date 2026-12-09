-- 36: Testes de Conexão — tempo de descanso antes da conexão.
-- Descanso = tempo desde a última conexão (Leona ou ChipFlow) em que o chip ficou sem conexão nenhuma
-- mas com o WhatsApp em pé: situação Desconectado / Estoque fora do ChipFlow / Reserva.
-- Não conta o tempo em Restrição ou Em Análise (vai para bloqueado_min).
-- Leona conectado sem anúncio também seria descanso, mas o histórico não registra quando o chip
-- começa a disparar, então esse tempo não entra aqui.
-- Calculado pelo gatilho a partir do histórico (events.from_status / to_status).

alter table public.testes_conexao add column if not exists descanso_min  int;
alter table public.testes_conexao add column if not exists bloqueado_min int;

create or replace function public.testes_conexao_ficha() returns trigger
language plpgsql security definer set search_path = public as $f$
declare
  c   record;
  ini timestamptz;
  fim timestamptz;
  q   int;
  u   timestamptz;
begin
  new.updated_at := now();
  if tg_op = 'INSERT' and new.criado_por is not null and new.criado_por_nome is null then
    select name into new.criado_por_nome from team_members where user_id = new.criado_por;
  end if;
  if new.chip_id is null then return new; end if;
  if tg_op = 'UPDATE' then
    if new.conectado_em is not distinct from old.conectado_em and new.chip_id is not distinct from old.chip_id then
      if new.descanso_min is not null then return new; end if; -- nada mudou (sem descanso calculado: calcula)
    else
      -- editou a hora ou o chip: refaz a foto do histórico (a queda / motivo anotados continuam)
      new.dias_aquecimento := null; new.quedas_antes := null; new.ultima_queda_em := null;
      new.teve_analise := null; new.teve_restricao := null; new.teve_perdido := null;
      new.descanso_min := null; new.bloqueado_min := null;
      if new.chip_id is distinct from old.chip_id then
        new.etiqueta := null; new.numero := null; new.conta_chipflow := null; new.celular := null; new.plataforma := null;
      end if;
    end if;
  end if;
  select * into c from chips where id = new.chip_id;
  if not found then return new; end if;

  ini := new.conectado_em - interval '2 minutes';
  new.etiqueta         := coalesce(new.etiqueta, nullif(c.nickname, ''));
  new.numero           := coalesce(new.numero, c.number);
  new.conta_chipflow   := coalesce(new.conta_chipflow, c.chipflow_account);
  new.celular          := coalesce(new.celular, c.celular);
  new.plataforma       := coalesce(new.plataforma, c.platform);
  new.dias_aquecimento := coalesce(new.dias_aquecimento, case when c.warmup_started_at is not null then greatest(0, (new.conectado_em at time zone 'America/Sao_Paulo')::date - c.warmup_started_at) end);

  select count(*), max(created_at) into q, u from events
   where chip_id = c.id and type = 'disconnected' and created_at < ini;
  new.quedas_antes    := coalesce(new.quedas_antes, q);
  new.ultima_queda_em := coalesce(new.ultima_queda_em, u);
  new.teve_analise    := coalesce(new.teve_analise, exists (select 1 from events where chip_id = c.id and type = 'analysis_submitted' and created_at < ini));
  new.teve_restricao  := coalesce(new.teve_restricao, exists (select 1 from events where chip_id = c.id and type = 'restricted' and created_at < ini));
  new.teve_perdido    := coalesce(new.teve_perdido, c.lost_at is not null and c.lost_at < new.conectado_em);

  -- descanso e bloqueio desde a última conexão (cada mudança de situação vale até a seguinte)
  if new.descanso_min is null then
    -- a situação de cada trecho vem do "de onde saiu" do evento seguinte (mais confiável que o "para onde foi",
    -- ex.: o Cadastro diz Leona mas o chip estava no ChipFlow); o último trecho usa o "para onde foi"
    with st as (
      select coalesce(lead(from_status) over w, to_status) s,
             coalesce(lead(platform) over w, platform) p,
             created_at a,
             lead(created_at, 1, new.conectado_em) over w b
        from events where chip_id = c.id and to_status is not null and created_at < ini
      window w as (order by created_at, id)
    ), desde as (
      select coalesce(max(a), '-infinity'::timestamptz) a0 from st where s = 'ativo' or (s = 'estoque' and p = 'Chip Flow')
    )
    select floor(coalesce(sum(extract(epoch from (b - a))) filter (where s in ('desconectado', 'reserva', 'recuperado') or (s = 'estoque' and p is distinct from 'Chip Flow')), 0) / 60)::int,
           floor(coalesce(sum(extract(epoch from (b - a))) filter (where s in ('restricao', 'em_analise')), 0) / 60)::int
      into new.descanso_min, new.bloqueado_min
      from st, desde where st.a >= desde.a0;
  end if;

  if new.total_chipflow_momento is null and new.conectado_em > now() - interval '2 hours' then
    select jsonb_object_agg(conta, n) into new.total_chipflow_momento
      from (select coalesce(nullif(chipflow_account, ''), 'sem conta') conta, count(*) n
              from chips where platform = 'Chip Flow' and status = 'estoque' group by 1) t;
  end if;

  select min(created_at) into fim from events
   where chip_id = c.id and type in ('to_stock', 'reconnected') and created_at > new.conectado_em + interval '2 minutes';
  if new.caiu_em is null then
    select min(created_at) into new.caiu_em from events
     where chip_id = c.id and type = 'disconnected' and created_at >= ini and created_at < coalesce(fim, 'infinity');
  end if;
  if not new.pegou_restricao then
    new.pegou_restricao := exists (select 1 from events where chip_id = c.id and type = 'restricted' and created_at >= ini and created_at < coalesce(fim, 'infinity'));
  end if;
  if not new.pediu_analise then
    new.pediu_analise := exists (select 1 from events where chip_id = c.id and type = 'analysis_submitted' and created_at >= ini and created_at < coalesce(fim, 'infinity'));
  end if;
  if new.motivo_queda is null and new.caiu_em is not null then
    select body->'data'->>'reason' into new.motivo_queda from chipflow_events
     where event in ('chip.disconnected', 'chip.banned') and body->'data'->>'name' = c.nickname
       and received_at between new.caiu_em - interval '10 minutes' and new.caiu_em + interval '10 minutes'
     order by received_at limit 1;
  end if;
  return new;
exception when others then
  return new; -- nunca impede salvar o teste
end $f$;

-- calcula o descanso dos testes que já existem
update public.testes_conexao set descanso_min = null, bloqueado_min = null;

select etiqueta, to_char(conectado_em at time zone 'America/Sao_Paulo', 'DD/MM HH24:MI') conectou, conta_chipflow, descanso_min, bloqueado_min
  from public.testes_conexao order by conectado_em;

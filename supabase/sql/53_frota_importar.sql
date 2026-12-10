-- 53: Frota de Aparelhos — atualização pelo Claude com o cabo ligado (depois do 52).
-- O Claude lê os celulares por adb e manda um JSON para a função frota_importar, com a chave da frota.
-- A chave fica guardada no banco (tabela frota_chave, que ninguém lê direto) e aparece só para os sócios,
-- na aba Frota de Aparelhos → Atualizar pelo Claude (função frota_chave). "Gerar Nova Chave" invalida a anterior.
--
-- Chamada (POST): <URL do Supabase>/rest/v1/rpc/frota_importar
--   cabeçalhos: apikey: <anon key>   ·   Content-Type: application/json
--   corpo: {"chave": "...", "dados": { ... }}
-- Formato de "dados":
--   {"aparelhos": [{
--      "codigo": "G30A",                       -- obrigatório; cria o aparelho se não existir
--      "modelo": "Moto G30 nº1", "ram": "4 GB", "root": "sim|nao|possivel|impossivel", "root_motivo": "...",
--      "limite_perfis": 20, "situacao": "ok|atencao|travado|defeito|fora", "onde_fica": "...", "observacoes": "...",
--      "perfis": [{
--         "nome": "WB01",                        -- obrigatório; cria o perfil se não existir
--         "tipo": "principal|usuario|trabalho|dual|privado|clone", "app": "business|comum",
--         "chip": "UGW 32",                      -- etiqueta do chip ou número (ou só o final, 4+ dígitos); "" tira o chip
--         "registrado": true, "leona": true, "ultimo_acesso": "2026-12-10T15:00:00-03:00", "observacoes": "..."
--      }],
--      "remover_perfis_ausentes": false         -- true: apaga os perfis do aparelho que não vieram na lista
--   }],
--   "quem": "Claude no Mac"}
-- Campos que não vierem ficam como estão. Devolve o resumo (criados, atualizados e chips não encontrados).

create table if not exists public.frota_chave (
  id     int primary key default 1 check (id = 1),
  chave  text not null default encode(gen_random_bytes(18), 'hex'),
  gerada_em timestamptz not null default now()
);
alter table public.frota_chave enable row level security; -- sem política: só as funções abaixo leem
revoke all on public.frota_chave from anon, authenticated;
insert into public.frota_chave (id) values (1) on conflict (id) do nothing;

-- sócio vê a chave (e pode gerar outra)
create or replace function public.frota_chave(nova boolean default false) returns text
language plpgsql security definer set search_path = public as $f$
declare k text;
begin
  if not is_member() then raise exception 'forbidden'; end if;
  if nova then
    update frota_chave set chave = encode(gen_random_bytes(18), 'hex'), gerada_em = now() where id = 1;
  end if;
  select chave into k from frota_chave where id = 1;
  return k;
end $f$;
revoke all on function public.frota_chave(boolean) from public, anon;
grant execute on function public.frota_chave(boolean) to authenticated;

-- acha o chip pela etiqueta, pelo número inteiro ou pelo final do número
create or replace function public.frota_acha_chip(ref text) returns uuid
language plpgsql stable security definer set search_path = public as $f$
declare d text := regexp_replace(coalesce(ref, ''), '\D', '', 'g'); r uuid; n int;
begin
  if coalesce(trim(ref), '') = '' then return null; end if;
  select id into r from chips where lower(trim(nickname)) = lower(trim(ref)) and status <> 'perdido' order by updated_at desc limit 1;
  if r is not null then return r; end if;
  if length(d) >= 10 then
    select id into r from chips where regexp_replace(number, '\D', '', 'g') like '%' || right(d, 11) and status <> 'perdido' order by updated_at desc limit 1;
    if r is not null then return r; end if;
  end if;
  if length(d) >= 4 then
    select count(*), min(id::text)::uuid into n, r from chips where regexp_replace(number, '\D', '', 'g') like '%' || d and status <> 'perdido';
    if n = 1 then return r; end if; -- mais de um chip com o mesmo final: não adivinha
  end if;
  return null;
end $f$;
revoke all on function public.frota_acha_chip(text) from public, anon, authenticated;

create or replace function public.frota_importar(chave text, dados jsonb) returns jsonb
language plpgsql security definer set search_path = public as $f$
declare
  a        jsonb;
  p        jsonb;
  ap_id    uuid;
  pf_id    uuid;
  chip     uuid;
  quem     text := coalesce(nullif(dados->>'quem', ''), 'Claude (cabo)');
  nomes    text[];
  res      jsonb := jsonb_build_object('aparelhos_novos', 0, 'aparelhos_atualizados', 0, 'perfis_novos', 0, 'perfis_atualizados', 0, 'perfis_removidos', 0, 'chips_nao_achados', '[]'::jsonb);
  k        int;
begin
  if chave is null or not exists (select 1 from frota_chave f where f.id = 1 and f.chave = frota_importar.chave) then
    raise exception 'chave da frota inválida';
  end if;
  for a in select * from jsonb_array_elements(coalesce(dados->'aparelhos', '[]'::jsonb)) loop
    if coalesce(a->>'codigo', '') = '' then continue; end if;
    select id into ap_id from aparelhos where codigo = a->>'codigo';
    if ap_id is null then
      insert into aparelhos (codigo, modelo) values (a->>'codigo', coalesce(nullif(a->>'modelo', ''), a->>'codigo')) returning id into ap_id;
      res := jsonb_set(res, '{aparelhos_novos}', to_jsonb((res->>'aparelhos_novos')::int + 1));
    else
      res := jsonb_set(res, '{aparelhos_atualizados}', to_jsonb((res->>'aparelhos_atualizados')::int + 1));
    end if;
    update aparelhos set
      modelo        = case when a ? 'modelo' and coalesce(a->>'modelo', '') <> '' then a->>'modelo' else modelo end,
      ram           = case when a ? 'ram' then nullif(a->>'ram', '') else ram end,
      root          = case when a ? 'root' then nullif(a->>'root', '') else root end,
      root_motivo   = case when a ? 'root_motivo' then nullif(a->>'root_motivo', '') else root_motivo end,
      limite_perfis = case when a ? 'limite_perfis' then nullif(a->>'limite_perfis', '')::int else limite_perfis end,
      situacao      = case when a ? 'situacao' and coalesce(a->>'situacao', '') <> '' then a->>'situacao' else situacao end,
      onde_fica     = case when a ? 'onde_fica' then nullif(a->>'onde_fica', '') else onde_fica end,
      observacoes   = case when a ? 'observacoes' then nullif(a->>'observacoes', '') else observacoes end,
      ultima_leitura = now(),
      atualizado_por = quem
    where id = ap_id;

    nomes := '{}';
    k := 0;
    for p in select * from jsonb_array_elements(coalesce(a->'perfis', '[]'::jsonb)) loop
      if coalesce(p->>'nome', '') = '' then continue; end if;
      k := k + 1;
      nomes := nomes || (p->>'nome');
      select id into pf_id from aparelho_perfis where aparelho_id = ap_id and nome = p->>'nome';
      if pf_id is null then
        insert into aparelho_perfis (aparelho_id, nome, ordem) values (ap_id, p->>'nome', k) returning id into pf_id;
        res := jsonb_set(res, '{perfis_novos}', to_jsonb((res->>'perfis_novos')::int + 1));
      else
        res := jsonb_set(res, '{perfis_atualizados}', to_jsonb((res->>'perfis_atualizados')::int + 1));
      end if;
      chip := null;
      if p ? 'chip' and coalesce(p->>'chip', '') <> '' then
        chip := frota_acha_chip(p->>'chip');
        if chip is null then
          res := jsonb_set(res, '{chips_nao_achados}', (res->'chips_nao_achados') || to_jsonb((a->>'codigo') || ' / ' || (p->>'nome') || ': ' || (p->>'chip')));
        else
          update aparelho_perfis set chip_id = null where chip_id = chip and id <> pf_id; -- o chip mudou de perfil
        end if;
      end if;
      update aparelho_perfis set
        tipo          = case when p ? 'tipo' and coalesce(p->>'tipo', '') <> '' then p->>'tipo' else tipo end,
        app           = case when p ? 'app' and coalesce(p->>'app', '') <> '' then p->>'app' else app end,
        chip_id       = case when not p ? 'chip' then chip_id when coalesce(p->>'chip', '') = '' then null when chip is null then chip_id else chip end,
        registrado    = case when p ? 'registrado' then coalesce((p->>'registrado')::boolean, false) else registrado end,
        leona         = case when p ? 'leona' then coalesce((p->>'leona')::boolean, false) else leona end,
        ultimo_acesso = case when p ? 'ultimo_acesso' then nullif(p->>'ultimo_acesso', '')::timestamptz else ultimo_acesso end,
        observacoes   = case when p ? 'observacoes' then nullif(p->>'observacoes', '') else observacoes end,
        atualizado_por = quem
      where id = pf_id;
    end loop;

    if coalesce((a->>'remover_perfis_ausentes')::boolean, false) and a ? 'perfis' then
      with x as (delete from aparelho_perfis where aparelho_id = ap_id and not (nome = any (nomes)) returning 1)
      select count(*) into k from x;
      res := jsonb_set(res, '{perfis_removidos}', to_jsonb((res->>'perfis_removidos')::int + k));
    end if;
  end loop;
  return res;
end $f$;
revoke all on function public.frota_importar(text, jsonb) from public;
grant execute on function public.frota_importar(text, jsonb) to anon, authenticated;

select 'ok' as frota_importar;

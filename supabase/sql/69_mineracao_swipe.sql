-- Mineração (aba nova da Central): Swipe UGW + ofertas do Minerador.
-- Antes moravam em páginas do claude.ai; agora ficam aqui para o time todo ver e editar.

-- 1) Swipe: cada oferta é um documento (o mesmo formato que o Swipe já usava).
--    path = 'offers/<id>' para as ofertas e 'cfg/main' para a configuração.
create table if not exists public.swipe_docs (
  path text primary key,
  data jsonb not null,
  updated_at timestamptz not null default now(),
  updated_by uuid default auth.uid()
);
alter table public.swipe_docs enable row level security;
drop policy if exists swipe_docs_all on public.swipe_docs;
create policy swipe_docs_all on public.swipe_docs for all using (public.is_member()) with check (public.is_member());
grant select, insert, update, delete on public.swipe_docs to authenticated;
grant all on public.swipe_docs to service_role;
alter table public.swipe_docs replica identity full;
do $$ begin
  alter publication supabase_realtime add table public.swipe_docs;
exception when duplicate_object then null; end $$;

-- 2) Prints e vídeos do Swipe (privado: só quem está logado na Central vê)
insert into storage.buckets (id, name, public) values ('swipe', 'swipe', false)
on conflict (id) do nothing;
drop policy if exists swipe_arquivos_ler on storage.objects;
create policy swipe_arquivos_ler on storage.objects for select using (bucket_id = 'swipe' and public.is_member());
drop policy if exists swipe_arquivos_gravar on storage.objects;
create policy swipe_arquivos_gravar on storage.objects for insert with check (bucket_id = 'swipe' and public.is_member());
drop policy if exists swipe_arquivos_apagar on storage.objects;
create policy swipe_arquivos_apagar on storage.objects for delete using (bucket_id = 'swipe' and public.is_member());

-- 3) Minerador: uma linha por oferta em cada dia de coleta (mesmas colunas do historico_coletas.csv)
create table if not exists public.mineracao_ofertas (
  chave text primary key,                 -- data_coleta|id_anuncio_principal (ou oferta)
  data_coleta date not null,
  status text, oferta text, nicho text, tipo text, subtipo text, preco text, criterio text,
  pontuacao int, classificacao text, pagina text, page_id text, link_biblioteca text,
  id_anuncio_principal text, inicio_mais_antigo_ativo text, dias_no_ar int,
  anuncios_ativos_pagina text, anuncios_ativos_oferta text, duplicacoes_max text,
  busca_usada text, posicao_na_busca text, funil text, destino text, falta text,
  swipe_id text,                          -- oferta do Swipe criada a partir desta linha
  criado_em timestamptz not null default now()
);
alter table public.mineracao_ofertas enable row level security;
drop policy if exists mineracao_ofertas_all on public.mineracao_ofertas;
create policy mineracao_ofertas_all on public.mineracao_ofertas for all using (public.is_member()) with check (public.is_member());
grant select, insert, update, delete on public.mineracao_ofertas to authenticated;
grant all on public.mineracao_ofertas to service_role;
do $$ begin
  alter publication supabase_realtime add table public.mineracao_ofertas;
exception when duplicate_object then null; end $$;

-- 4) A rotina das 11h (no PC, sem login) manda o CSV por aqui (Copiloto/mineracao/enviar-central.js).
--    O segredo fica só no PC (central.json); o banco guarda o sha256 dele em mineracao_config.
alter table public.mineracao_ofertas add column if not exists resumo text;  -- mini resumo da oferta
create table if not exists public.mineracao_config (id int primary key default 1 check (id = 1), segredo_sha256 text);
alter table public.mineracao_config enable row level security;  -- sem políticas: ninguém lê pela API
insert into public.mineracao_config (id, segredo_sha256) values (1, null) on conflict (id) do nothing;
-- (o sha256 é gravado à parte, fora do repositório)
--    Só acrescenta/atualiza; nunca apaga. Não mexe em swipe_id.
create or replace function public.mineracao_importar(p_segredo text, p_linhas jsonb)
returns int language plpgsql security definer set search_path = public as $$
declare n int := 0; r jsonb; k text;
begin
  if p_segredo is null or not exists (select 1 from mineracao_config where id = 1 and segredo_sha256 = encode(extensions.digest(trim(p_segredo), 'sha256'), 'hex')) then
    raise exception 'segredo inválido';
  end if;
  for r in select * from jsonb_array_elements(p_linhas) loop
    if coalesce(r->>'data_coleta', '') = '' or coalesce(r->>'oferta', '') = '' then continue; end if;
    k := (r->>'data_coleta') || '|' || coalesce(nullif(r->>'id_anuncio_principal', ''), r->>'oferta');
    insert into mineracao_ofertas as m (chave, data_coleta, status, oferta, nicho, tipo, subtipo, preco, criterio, pontuacao,
      classificacao, pagina, page_id, link_biblioteca, id_anuncio_principal, inicio_mais_antigo_ativo, dias_no_ar,
      anuncios_ativos_pagina, anuncios_ativos_oferta, duplicacoes_max, busca_usada, posicao_na_busca, funil, destino, falta, resumo)
    values (k, (r->>'data_coleta')::date, r->>'status', r->>'oferta', r->>'nicho', r->>'tipo', r->>'subtipo', r->>'preco',
      r->>'criterio', nullif(regexp_replace(coalesce(r->>'pontuacao', ''), '\D', '', 'g'), '')::int, r->>'classificacao',
      r->>'pagina', r->>'page_id', r->>'link_biblioteca', r->>'id_anuncio_principal', r->>'inicio_mais_antigo_ativo',
      nullif(regexp_replace(coalesce(r->>'dias_no_ar', ''), '\D', '', 'g'), '')::int, r->>'anuncios_ativos_pagina',
      r->>'anuncios_ativos_oferta', r->>'duplicacoes_max', r->>'busca_usada', r->>'posicao_na_busca', r->>'funil',
      r->>'destino', r->>'falta', nullif(trim(coalesce(r->>'resumo', '')), ''))
    on conflict (chave) do update set status = excluded.status, oferta = excluded.oferta, nicho = excluded.nicho,
      tipo = excluded.tipo, subtipo = excluded.subtipo, preco = excluded.preco, criterio = excluded.criterio,
      pontuacao = excluded.pontuacao, classificacao = excluded.classificacao, pagina = excluded.pagina,
      page_id = excluded.page_id, link_biblioteca = excluded.link_biblioteca,
      inicio_mais_antigo_ativo = excluded.inicio_mais_antigo_ativo, dias_no_ar = excluded.dias_no_ar,
      anuncios_ativos_pagina = excluded.anuncios_ativos_pagina, anuncios_ativos_oferta = excluded.anuncios_ativos_oferta,
      duplicacoes_max = excluded.duplicacoes_max, busca_usada = excluded.busca_usada,
      posicao_na_busca = excluded.posicao_na_busca, funil = excluded.funil, destino = excluded.destino, falta = excluded.falta,
      resumo = coalesce(excluded.resumo, m.resumo);
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function public.mineracao_importar(text, jsonb) from public;
grant execute on function public.mineracao_importar(text, jsonb) to anon, authenticated;


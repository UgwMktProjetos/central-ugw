-- 50: Vendas da Leona (função "leona-vendas", supabase/painel/leona-vendas.ts).
-- Copia o histórico de vendas das duas contas da Leona, com o anúncio de onde a venda veio (source_id = ID do anúncio na Meta).
-- Regra da casa: vendas sempre pela Leona, nunca pelo pixel. Não guarda nome nem telefone do cliente.
create table if not exists public.leona_vendas (
  id                text primary key,            -- 'L1-<id>' (Leona 1, Operação Vinícius) ou 'L2-<id>' (Leona 2, Operação UGW)
  leona             text not null,               -- 'Leona 1' | 'Leona 2'
  venda_id          bigint not null,
  vendido_em        timestamptz not null,
  dia               date not null,               -- dia da venda no horário que a Leona mandou (Brasília)
  valor             numeric(14,2) not null default 0,
  moeda             text not null default 'BRL',
  origem            text not null default '',    -- approved_sale | ai_receipt | manual | outro
  conta             boolean not null default true, -- entra no ROI (approved_sale, ai_receipt e manual, a mesma regra do Copiloto)
  anuncio_id        text,                        -- ID do anúncio na Meta (vazio = venda sem anúncio ligado)
  conexao_id        bigint,
  instancia_numero  text,                        -- número do chip que vendeu
  instancia_nome    text,
  produto           text,
  atualizado_em     timestamptz not null default now()
);
create index if not exists leona_vendas_dia on public.leona_vendas (dia);
create index if not exists leona_vendas_anuncio on public.leona_vendas (anuncio_id);

alter table public.leona_vendas enable row level security;
drop policy if exists fin_le on public.leona_vendas;
create policy fin_le on public.leona_vendas for select using (public.is_finance());
grant select on public.leona_vendas to authenticated;
grant all on public.leona_vendas to service_role;

select 'ok' as tabela_de_vendas_da_leona;

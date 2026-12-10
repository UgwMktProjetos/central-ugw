-- 46: registro do robô "queda-pausa-meta" (supabase/painel/queda-pausa-meta.ts).
-- Antes vivia fora do repositório como "32_quedas_pausas.sql" (rodado em 09/12/2026). Pode rodar de novo sem medo:
-- a tabela não é recriada; só entra a permissão de LEITURA para o time ver a tela "Quedas e Pausas".
--
-- O robô: número caiu na Leona das 19h às 09h → pausa as campanhas na Meta e avisa no Telegram.
-- Cada chamada vira uma linha: o que chegou (payload), o que o robô decidiu (resultado) e o que pausou (detalhe).
create table if not exists public.quedas_pausas (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  numero text,
  resultado text,          -- pausou | pausou_com_falhas | nenhuma_campanha | fora_da_janela | leona_diz_conectado | repetido | evento_nao_e_queda | sem_numero_no_webhook | erro
  teste boolean not null default false,
  payload jsonb,
  detalhe jsonb
);
create index if not exists quedas_pausas_created_at on public.quedas_pausas (created_at desc);
alter table public.quedas_pausas enable row level security;
grant all on public.quedas_pausas to service_role;   -- sem isso a função não grava

-- NOVO: o time (membros da Central) pode LER. Só o robô escreve.
drop policy if exists quedas_pausas_ler on public.quedas_pausas;
create policy quedas_pausas_ler on public.quedas_pausas for select using (public.is_member());
grant select on public.quedas_pausas to authenticated;

select count(*) as quedas_pausas from public.quedas_pausas;

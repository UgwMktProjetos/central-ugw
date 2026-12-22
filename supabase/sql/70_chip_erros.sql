-- Erros dos Chips: caderno de cada erro que um chip deu (código que não chega, erro de segurança, caiu rápido...).
-- Aba "Erros dos Chips" na Contingência (src/views/ChipErrosView.jsx). Todo o time vê e anota.

create table if not exists public.chip_erros (
  id              uuid primary key default gen_random_uuid(),
  chip_id         uuid references public.chips(id) on delete set null,
  etiqueta        text,                 -- apelido do chip na hora (ex.: TIM 05 - 3211)
  celular         text,                 -- celular físico (A, F, G30A...)
  onde            text not null default 'whatsapp' check (onde in ('whatsapp', 'chipflow', 'leona', 'outro')),
  app             text,                 -- Watusi, WhatsApp oficial clonado, WhatsApp oficial...
  erro            text not null,        -- tipo do erro (ex.: Código Não Chega)
  detalhe         text,
  resolvido       boolean not null default false,
  created_at      timestamptz not null default now(),
  criado_por      uuid default auth.uid(),
  criado_por_nome text
);
create index if not exists chip_erros_created_idx on public.chip_erros (created_at desc);
create index if not exists chip_erros_chip_idx on public.chip_erros (chip_id);

alter table public.chip_erros enable row level security;
drop policy if exists chip_erros_all on public.chip_erros;
create policy chip_erros_all on public.chip_erros for all using (public.is_member()) with check (public.is_member());
grant select, insert, update, delete on public.chip_erros to authenticated;
grant all on public.chip_erros to service_role;
alter publication supabase_realtime add table public.chip_erros;

select count(*) as chip_erros from public.chip_erros;

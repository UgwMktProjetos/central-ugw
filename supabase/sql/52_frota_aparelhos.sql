-- 52: Frota de Aparelhos (Contingência → Frota de Aparelhos).
-- Cada celular físico (aparelhos) e cada perfil de WhatsApp dentro dele (aparelho_perfis), ligado ao chip
-- que a Central já controla. O número de cada perfil vem do chip (chips.number): nada de telefone aqui.
--
-- • aparelhos.codigo é o mesmo valor do campo Celular dos chips (G5s, e13, A32…).
-- • Ao ligar um perfil a um chip, o Celular do chip passa a ser o código do aparelho (gatilho).
-- • O campo Celular dos chips deixa de ter lista fixa: aceita as letras A–F e qualquer código cadastrado
--   na Frota (gatilho chips_celular_valido no lugar do check antigo).
-- • ultimo_acesso = última vez que o WhatsApp daquele perfil foi aberto no celular. O WhatsApp desconecta
--   os aparelhos ligados (Leona) depois de 14 dias sem o celular abrir: a tela avisa antes.
-- Lista inicial: os 14 aparelhos das notas da frota (Mac, 10/12/2026), com os 51 perfis citados, sem chip
-- (as notas não dizem qual chip está em cada perfil: isso se liga na tela ou pelo Claude com o cabo).
-- Pode rodar de novo: não apaga nem sobrescreve o que já foi editado.

create table if not exists public.aparelhos (
  id              uuid primary key default gen_random_uuid(),
  codigo          text not null unique,          -- igual ao campo Celular dos chips
  modelo          text not null,
  ram             text,
  root            text check (root in ('sim', 'nao', 'possivel', 'impossivel')),
  root_motivo     text,
  limite_perfis   int,
  situacao        text not null default 'ok' check (situacao in ('ok', 'atencao', 'travado', 'defeito', 'fora')),
  onde_fica       text,                          -- ex.: escritório, casa do Vinícius
  observacoes     text,
  ordem           int not null default 100,
  ultima_leitura  timestamptz,                   -- última leitura pelo cabo (Claude)
  atualizado_por  text,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

create table if not exists public.aparelho_perfis (
  id              uuid primary key default gen_random_uuid(),
  aparelho_id     uuid not null references public.aparelhos(id) on delete cascade,
  nome            text not null,                 -- WB01, Principal, Trabalho…
  tipo            text not null default 'usuario' check (tipo in ('principal', 'usuario', 'trabalho', 'dual', 'privado', 'clone')),
  app             text not null default 'business' check (app in ('business', 'comum')),
  chip_id         uuid references public.chips(id) on delete set null,
  registrado      boolean not null default false, -- WhatsApp registrado com número
  leona           boolean not null default false, -- ligado à Leona
  ultimo_acesso   timestamptz,                   -- última vez que o WhatsApp do perfil foi aberto no celular
  observacoes     text,
  ordem           int not null default 100,
  atualizado_por  text,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (aparelho_id, nome)
);
create index if not exists aparelho_perfis_chip_idx on public.aparelho_perfis (chip_id);

-- um chip só pode estar em um perfil
create unique index if not exists aparelho_perfis_chip_unico on public.aparelho_perfis (chip_id) where chip_id is not null;

alter table public.aparelhos enable row level security;
alter table public.aparelho_perfis enable row level security;
drop policy if exists aparelhos_all on public.aparelhos;
create policy aparelhos_all on public.aparelhos for all using (public.is_member()) with check (public.is_member());
drop policy if exists aparelho_perfis_all on public.aparelho_perfis;
create policy aparelho_perfis_all on public.aparelho_perfis for all using (public.is_member()) with check (public.is_member());
grant select, insert, update, delete on public.aparelhos, public.aparelho_perfis to authenticated;
grant all on public.aparelhos, public.aparelho_perfis to service_role;
do $$ begin
  alter publication supabase_realtime add table public.aparelhos;
exception when duplicate_object then null; end $$;
do $$ begin
  alter publication supabase_realtime add table public.aparelho_perfis;
exception when duplicate_object then null; end $$;

-- ------------------------------------------------------------------ updated_at
create or replace function public.frota_touch() returns trigger
language plpgsql as $f$
begin
  new.updated_at := now();
  return new;
end $f$;
drop trigger if exists aparelhos_touch on public.aparelhos;
create trigger aparelhos_touch before update on public.aparelhos for each row execute function public.frota_touch();
drop trigger if exists aparelho_perfis_touch on public.aparelho_perfis;
create trigger aparelho_perfis_touch before update on public.aparelho_perfis for each row execute function public.frota_touch();

-- ------------------------------------------------------------------ perfil ligado a um chip → Celular do chip
create or replace function public.aparelho_perfis_celular() returns trigger
language plpgsql security definer set search_path = public as $f$
begin
  if new.chip_id is not null and (tg_op = 'INSERT' or new.chip_id is distinct from old.chip_id or new.aparelho_id is distinct from old.aparelho_id) then
    update chips set celular = (select codigo from aparelhos where id = new.aparelho_id)
     where id = new.chip_id and celular is distinct from (select codigo from aparelhos where id = new.aparelho_id);
  end if;
  return new;
exception when others then
  return new; -- nunca impede salvar o perfil
end $f$;
drop trigger if exists aparelho_perfis_celular on public.aparelho_perfis;
create trigger aparelho_perfis_celular after insert or update on public.aparelho_perfis
  for each row execute function public.aparelho_perfis_celular();

-- código do aparelho mudou → acompanha nos chips
create or replace function public.aparelhos_codigo() returns trigger
language plpgsql security definer set search_path = public as $f$
begin
  if new.codigo is distinct from old.codigo then
    update chips set celular = new.codigo where celular = old.codigo;
  end if;
  return new;
end $f$;
drop trigger if exists aparelhos_codigo on public.aparelhos;
create trigger aparelhos_codigo after update of codigo on public.aparelhos
  for each row execute function public.aparelhos_codigo();

-- ------------------------------------------------------------------ Celular dos chips: letras A–F ou aparelho da Frota
alter table public.chips drop constraint if exists chips_celular_check;
create or replace function public.chips_celular_valido() returns trigger
language plpgsql security definer set search_path = public as $f$
begin
  if new.celular is null or new.celular = '' or new.celular in ('A', 'B', 'C', 'D', 'E', 'F')
     or exists (select 1 from aparelhos where codigo = new.celular) then
    return new;
  end if;
  if tg_op = 'UPDATE' and new.celular is not distinct from old.celular then return new; end if;
  raise exception 'Celular "%" não está cadastrado na Frota de Aparelhos', new.celular;
end $f$;
drop trigger if exists chips_celular_valido on public.chips;
create trigger chips_celular_valido before insert or update of celular on public.chips
  for each row execute function public.chips_celular_valido();

-- Celular do chip trocado à mão para outro aparelho → sai do perfil antigo
create or replace function public.chips_celular_perfil() returns trigger
language plpgsql security definer set search_path = public as $f$
begin
  if new.celular is distinct from old.celular then
    update aparelho_perfis p set chip_id = null
     where p.chip_id = new.id
       and not exists (select 1 from aparelhos a where a.id = p.aparelho_id and a.codigo = new.celular);
  end if;
  return new;
exception when others then
  return new;
end $f$;
drop trigger if exists chips_celular_perfil on public.chips;
create trigger chips_celular_perfil after update of celular on public.chips
  for each row execute function public.chips_celular_perfil();

-- ------------------------------------------------------------------ lista inicial (14 aparelhos)
insert into public.aparelhos (codigo, modelo, ram, root, root_motivo, limite_perfis, situacao, observacoes, ordem) values
  ('G30A', 'Moto G30 nº1',        '3,8 GB', 'sim',        'Magisk v31.1 (09/12/2026)', 20, 'ok', '20 perfis só Business (WB01 a WB20). Nunca abrir os 20 juntos. A nota diz que estão ligados à Leona e também que falta registrar os números: conferir.', 1),
  ('G30B', 'Moto G30 nº2',        '3,7 GB', 'nao',        'desbloqueio exige USB', 4, 'defeito', 'Porta USB só carrega: usar ADB por Wi-Fi. Conserto do flex ~R$ 30–60. Com root daria 20 perfis.', 2),
  ('G5s',  'Moto G5s',            '1,8 GB', 'sim',        'TWRP + Magisk 29', 20, 'atencao', 'Perfis WB1 a WB5; lento a partir de ~10, só ~5 rodam bem. Backup e download de mídia travados nos WB2 a WB5; no WB1 só o backup.', 3),
  ('e13',  'Moto e13',            '1,8 GB', 'nao',        'Unisoc sem desbloqueio oficial', 4, 'atencao', 'Android 13 Go, RAM apertada. Dono + WB2 a WB4. Falta registrar os números por SMS (08/12).', 4),
  ('G7P',  'Moto G7 Play',        '1,8 GB', 'possivel',   'possível, não feito', 4, 'travado', 'Preso num boot ruim, sem entrar no fastboot. Backup do boot original no Mac (~/Downloads/g7-root). Perfis WB1 a WB4.', 5),
  ('e20',  'Moto e20',            '1,8 GB', 'nao',        'Unisoc + Android Go', 1, 'ok', 'Dá 2 misturando o WhatsApp comum + Business.', 6),
  ('ONE',  'Motorola One Action', '3,65 GB', 'impossivel', 'Motorola recusa o desbloqueio (Android One)', 4, 'ok', 'Android 11. Teto de 4 perfis; hoje 1 (dono "VETOR"). ~8 misturando comum + Business.', 7),
  ('RN8',  'Redmi Note 8',        '3,6 GB', 'possivel',   'Mi Unlock (espera de 7 dias)', 4, 'ok', 'Perfis WB1 a WB4, só Business. Sem root daria 8–12 com Apps Duplos; com root 15–18.', 8),
  ('A30',  'Galaxy A30',          '3,7 GB', 'nao',        'não compensa: perde a Pasta Segura', 2, 'ok', 'Principal + perfil de trabalho. Pasta Segura abandonada (Knox bloqueia o cabo).', 9),
  ('A32',  'Galaxy A32',          '3,7 GB', 'nao',        'não compensa (Knox)', 2, 'ok', 'Principal + perfil de trabalho. O Dual Messenger não clona o Business.', 10),
  ('A02',  'Galaxy A02',          '1,9 GB', 'nao',        'não compensa', 2, 'ok', 'Principal + perfil de trabalho; 2 é o teto confortável.', 11),
  ('A10',  'Galaxy A10',          '1,8 GB', 'nao',        'não compensa', 3, 'atencao', 'Principal (comum + Business) + perfil de trabalho (Business). Lento com os 3.', 12),
  ('A05s', 'Galaxy A05s',         '3,6 GB', 'nao',        'Knox', 3, 'ok', 'Hoje 1. Cabem 3: app + Dual Messenger + Espaço Privado.', 13),
  ('J2C',  'Galaxy J2 Core',      '0,9 GB', 'nao',        'Android Go: não adianta', 1, 'ok', 'Teto de 1 WhatsApp. O mais fraco da frota.', 14)
on conflict (codigo) do nothing;

-- perfis iniciais (sem chip): só entram se o aparelho ainda não tem nenhum perfil
insert into public.aparelho_perfis (aparelho_id, nome, tipo, app, leona, ordem)
select a.id, p.nome, p.tipo, p.app, p.leona, p.ordem
  from (values
    ('G30B', 'Dono', 'principal', 'business', false, 1),
    ('G5s', 'WB1', 'principal', 'business', false, 1), ('G5s', 'WB2', 'usuario', 'business', false, 2), ('G5s', 'WB3', 'usuario', 'business', false, 3),
    ('G5s', 'WB4', 'usuario', 'business', false, 4), ('G5s', 'WB5', 'usuario', 'business', false, 5),
    ('e13', 'Dono', 'principal', 'business', false, 1), ('e13', 'WB2', 'usuario', 'business', false, 2), ('e13', 'WB3', 'usuario', 'business', false, 3), ('e13', 'WB4', 'usuario', 'business', false, 4),
    ('G7P', 'WB1', 'principal', 'business', false, 1), ('G7P', 'WB2', 'usuario', 'business', false, 2), ('G7P', 'WB3', 'usuario', 'business', false, 3), ('G7P', 'WB4', 'usuario', 'business', false, 4),
    ('e20', 'Principal', 'principal', 'business', false, 1),
    ('ONE', 'Dono', 'principal', 'business', false, 1),
    ('RN8', 'WB1', 'principal', 'business', false, 1), ('RN8', 'WB2', 'usuario', 'business', false, 2), ('RN8', 'WB3', 'usuario', 'business', false, 3), ('RN8', 'WB4', 'usuario', 'business', false, 4),
    ('A30', 'Principal', 'principal', 'business', false, 1), ('A30', 'Trabalho', 'trabalho', 'business', false, 2),
    ('A32', 'Principal', 'principal', 'business', false, 1), ('A32', 'Trabalho', 'trabalho', 'business', false, 2),
    ('A02', 'Principal', 'principal', 'business', false, 1), ('A02', 'Trabalho', 'trabalho', 'business', false, 2),
    ('A10', 'Comum', 'principal', 'comum', false, 1), ('A10', 'Business', 'principal', 'business', false, 2), ('A10', 'Trabalho', 'trabalho', 'business', false, 3),
    ('A05s', 'Principal', 'principal', 'business', false, 1),
    ('J2C', 'Principal', 'principal', 'business', false, 1)
  ) as p(codigo, nome, tipo, app, leona, ordem)
  join public.aparelhos a on a.codigo = p.codigo
 where not exists (select 1 from public.aparelho_perfis x where x.aparelho_id = a.id);

-- G30 nº1: WB01 a WB20
insert into public.aparelho_perfis (aparelho_id, nome, tipo, app, leona, ordem)
select a.id, 'WB' || lpad(n::text, 2, '0'), case when n = 1 then 'principal' else 'usuario' end, 'business', false, n
  from public.aparelhos a, generate_series(1, 20) n
 where a.codigo = 'G30A' and not exists (select 1 from public.aparelho_perfis x where x.aparelho_id = a.id);

-- chips que já estavam marcados num aparelho com WhatsApp Business (wa_account = "WB 3", "WB03"…):
-- liga ao perfil de mesmo número, se o perfil estiver livre
update public.aparelho_perfis p set chip_id = c.id
  from public.chips c, public.aparelhos a
 where a.id = p.aparelho_id and c.celular = a.codigo and p.chip_id is null
   and ltrim(regexp_replace(coalesce(c.wa_account, ''), '\D', '', 'g'), '0') = ltrim(regexp_replace(p.nome, '\D', '', 'g'), '0')
   and ltrim(regexp_replace(p.nome, '\D', '', 'g'), '0') <> ''
   and p.nome ~ '^WB'
   and c.status <> 'perdido'
   and not exists (select 1 from public.aparelho_perfis o where o.chip_id = c.id);

select a.codigo, a.modelo, count(p.id) as perfis, count(p.chip_id) as com_chip
  from public.aparelhos a left join public.aparelho_perfis p on p.aparelho_id = a.id
 group by a.id order by a.ordem;

-- Aba "Pode excluir do Leona": ao subir para análise, o número entra na lista para apagar a conexão na Leona.
-- Sai da lista ao tocar em "Já excluí do Leona" (app) ou quando o número volta para Ativos.
alter table chips add column if not exists leona_delete_pending boolean not null default false;
create or replace function public.chips_leona_flag() returns trigger language plpgsql as $f$ begin if new.status is distinct from old.status then if new.status = $s$em_analise$s$ and coalesce(new.platform, $s$$s$) <> $s$Chip Flow$s$ then new.leona_delete_pending := true; elsif new.status = $s$ativo$s$ then new.leona_delete_pending := false; end if; end if; return new; end $f$;
drop trigger if exists chips_leona_flag on chips;
create trigger chips_leona_flag before update on chips for each row execute function public.chips_leona_flag();
select count(*) as coluna_ok from information_schema.columns where table_name = $s$chips$s$ and column_name = $s$leona_delete_pending$s$;

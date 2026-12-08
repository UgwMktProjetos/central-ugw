-- LEONA e CHIPFLOW são excludentes: chip em LEONA (status ativo) nunca carrega nada do Chip Flow.
-- (CHIPFLOW = status estoque + platform 'Chip Flow'; como o status é um só, um chip nunca está nos dois.)
-- Se alguém/algo marcar um chip do Chip Flow como ativo, ele vira Leona e perde a conta do Chip Flow.
create or replace function public.chips_leona_chipflow_exclusivos() returns trigger language plpgsql as $$
begin
  if new.status = 'ativo' then
    if new.platform = 'Chip Flow' or new.platform is null then new.platform := 'Leona'; end if;
    new.chipflow_account := null;
  end if;
  return new;
end $$;

drop trigger if exists chips_leona_chipflow_exclusivos on public.chips;
create trigger chips_leona_chipflow_exclusivos before insert or update on public.chips
  for each row execute function public.chips_leona_chipflow_exclusivos();

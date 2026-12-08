-- Aba "Restrição": chip desconectado que NÃO caiu, só tomou restrição (fica um tempo sem poder conectar).
-- Entra pelo botão "Restrição" em Desconectados; sai sozinho quando reconecta (Leona → Ativos, Chip Flow → Aquecimento).
alter table public.chips drop constraint if exists chips_status_check;
alter table public.chips add constraint chips_status_check
  check (status in ('ativo','desconectado','em_analise','restricao','estoque','perdido','banido','recuperado','reserva'));

-- histórico: evento "restricted" ao entrar em Restrição
do $d$
declare s text;
begin
  s := pg_get_functiondef('public.chips_after'::regproc);
  if position('restricted' in s) = 0 then
    s := regexp_replace(s, $a$when 'reserva'(\s+)then 'to_reserve'$a$, $b$when 'restricao'    then 'restricted'
      when 'reserva'\1then 'to_reserve'$b$);
    execute s;
  end if;
end $d$;

select pg_get_functiondef('public.chips_after'::regproc) like '%restricted%' as evento_ok,
       (select pg_get_constraintdef(oid) from pg_constraint where conname = 'chips_status_check') like '%restricao%' as status_ok;

-- RODADO em 04/12/2026.
-- 28: post-its pessoais ganham o dia e o período (manhã, tarde ou noite) em que ficam colados no quadro.
-- A cor (coluna cor) indica a categoria: azul = Aprendizados, rosa = Erros a Evitar, amarelo = Lembretes,
-- laranja = Ideias, verde = Números e Resultados, lilás = Referências.
alter table public.notas_pessoais add column if not exists dia date;
alter table public.notas_pessoais add column if not exists periodo text;
update public.notas_pessoais set dia = (created_at at time zone 'America/Sao_Paulo')::date where dia is null;
update public.notas_pessoais set periodo = case
  when extract(hour from created_at at time zone 'America/Sao_Paulo') < 12 then 'manha'
  when extract(hour from created_at at time zone 'America/Sao_Paulo') < 18 then 'tarde'
  else 'noite' end
where periodo is null;
alter table public.notas_pessoais alter column dia set default (now() at time zone 'America/Sao_Paulo')::date;
alter table public.notas_pessoais alter column dia set not null;
alter table public.notas_pessoais drop constraint if exists notas_pessoais_periodo_chk;
alter table public.notas_pessoais add constraint notas_pessoais_periodo_chk check (periodo in ('manha', 'tarde', 'noite'));
select count(*) as notas_pessoais from public.notas_pessoais;

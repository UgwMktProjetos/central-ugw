-- 44: tarefa da Agenda com mais de um responsável.
-- responsaveis / responsaveis_nomes = lista completa; responsavel / responsavel_nome continuam com o 1º (compatibilidade).
alter table public.agenda_itens add column if not exists responsaveis uuid[];
alter table public.agenda_itens add column if not exists responsaveis_nomes text[];

update public.agenda_itens
set responsaveis = array[responsavel], responsaveis_nomes = array[coalesce(responsavel_nome, '')]
where responsavel is not null and responsaveis is null;

select count(*) filter (where responsaveis is not null) as com_lista, count(*) filter (where tipo = 'tarefa') as tarefas from public.agenda_itens;

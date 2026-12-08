-- Agenda: "Review do Dia" (29).
-- RODADO em 04/12/2026.
-- Um post-it de caderno por pessoa por dia, para comentar o que deu errado e o que foi proposto e não terminou.
--   tipo 'review' → texto = o que deu errado; pendente = o que ficou pendente e por quê (autor = quem fez o review)
alter table public.agenda_itens drop constraint if exists agenda_itens_tipo_check;
alter table public.agenda_itens add constraint agenda_itens_tipo_check check (tipo in ('nota', 'tarefa', 'feito', 'review'));
alter table public.agenda_itens add column if not exists pendente text;

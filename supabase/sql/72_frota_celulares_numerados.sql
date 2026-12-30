-- 72: celulares que faltavam na Frota (lista do Vinícius, 30/12/2026).
-- O campo Celular dos chips só aceita letras A–F ou um código cadastrado na Frota; estes aparelhos só
-- apareciam nas características dos chips ("CEL 21" etc.). Agora entram na Frota e no seletor.
-- Modelo e quantos WhatsApps de cada um ainda vão ser conferidos com ele: ficam como "a confirmar".
-- Pode rodar de novo: não mexe em aparelho que já existe.
insert into public.aparelhos (codigo, modelo, situacao, observacoes, ordem) values
  ('CEL 01',    'Galaxy J4 (CEL 01)',  'ok', 'Quantos WhatsApps: a confirmar.', 20),
  ('CEL 02',    'Moto E6 (CEL 02)',    'ok', 'Quantos WhatsApps: a confirmar.', 21),
  ('CEL 08',    'CEL 08',              'ok', 'Modelo e quantos WhatsApps: a confirmar.', 22),
  ('CEL 10',    'CEL 10',              'ok', 'Modelo e quantos WhatsApps: a confirmar.', 23),
  ('CEL 13',    'CEL 13',              'ok', 'Modelo e quantos WhatsApps: a confirmar.', 24),
  ('CEL 14',    'Moto E7 (CEL 14)',    'ok', 'Quantos WhatsApps: a confirmar.', 25),
  ('CEL 21',    'CEL 21',              'ok', 'Modelo e quantos WhatsApps: a confirmar.', 26),
  ('CEL 22',    'Galaxy J8 (CEL 22)',  'ok', 'Quantos WhatsApps: a confirmar.', 27),
  ('CEL 23',    'CEL 23',              'ok', 'Modelo e quantos WhatsApps: a confirmar.', 28),
  ('CEL 26',    'CEL 26',              'ok', 'Modelo e quantos WhatsApps: a confirmar.', 29),
  ('CEL 29',    'CEL 29',              'ok', 'Modelo e quantos WhatsApps: a confirmar.', 30),
  ('CEL 34',    'CEL 34',              'ok', 'Modelo e quantos WhatsApps: a confirmar.', 31),
  ('CEL 101',   'CEL 101',             'ok', 'Modelo e quantos WhatsApps: a confirmar.', 32),
  ('ANSELMO',   'Celular Anselmo',     'ok', 'Modelo e quantos WhatsApps: a confirmar.', 33),
  ('SEM NOME',  'Celular Sem Nome',    'ok', 'Modelo e quantos WhatsApps: a confirmar.', 34),
  ('SEM NOME 2','Celular Sem Nome 2',  'ok', 'Modelo e quantos WhatsApps: a confirmar.', 35)
on conflict (codigo) do nothing;

select codigo, modelo, limite_perfis, situacao from public.aparelhos order by ordem, modelo;

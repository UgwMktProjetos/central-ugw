-- 55: Saúde das Rotinas (parte 2: catálogo e vigia).
-- Rodar depois do 54 e depois de publicar a função "rotinas-vigia" (supabase/painel/rotinas-vigia.ts, Verify JWT DESLIGADO).
-- A vigia roda a cada 5 minutos: se uma rotina deu erro ou não rodou no horário esperado, avisa no grupo do Telegram
-- (o mesmo dos outros avisos). Avisa uma vez quando o problema começa, lembra a cada 24 h se continuar, e avisa quando volta ao normal.
--
-- Abaixo, o catálogo das rotinas que já conhecemos: nome, máquina e quando deveriam rodar. Dá para mudar tudo pela tela
-- (Saúde das Rotinas → clicar na rotina). Rotina nova que mandar registro aparece sozinha; aí é só pôr o horário na tela.
-- Uma rotina só é cobrada depois do primeiro registro: até lá aparece como "Aguardando o Primeiro Registro".
-- Pode rodar de novo: só preenche o que ainda está vazio, sem apagar o que foi mudado na tela.

insert into public.rotinas (chave, nome, descricao, onde, maquina, a_cada_min, horarios, tolerancia_min) values
  -- no Supabase da Central (registram sozinhas)
  ('check-connections',   'Monitor de Conexão',              'Confere os números da Leona e do Chip Flow e manda os avisos de queda.', 'Supabase', 'Supabase', 3,    null,             12),
  ('conta-simples-sync',  'Extrato da Conta Simples',        'Puxa o extrato do banco para o Financeiro.',                              'Supabase', 'Supabase', null, array['00:10'],   30),
  ('review-lembrete',     'Lembrete do Review do Dia',       'Avisa no Telegram quem ainda não fez o Review do Dia.',                    'Supabase', 'Supabase', null, array['18:00'],   20),
  ('registrar-trocas',    'Registro de Trocas de Instância', 'Anota quando um chip troca de instância.',                                  'Supabase', 'Supabase', 1,    null,             10),
  ('rotinas-conferir',    'Conferência das Rotinas',         'Lê o resultado das funções e dos jobs do Supabase para esta tela.',        'Supabase', 'Supabase', 1,    null,             10),
  ('rotinas-vigia',       'Vigia das Rotinas',               'Avisa no Telegram quando uma rotina dá erro ou atrasa.',                   'Supabase', 'Supabase', 5,    null,             15),
  ('meta-gasto',          'Gasto da Meta',                   'Busca o gasto de todas as Contas Dólar e grava para o Faturamento.',      'Supabase', 'Supabase', 30,   null,             30),
  ('leona-vendas',        'Vendas da Leona',                 'Puxa as vendas das duas Leonas para o ROI por Campanha e Chip.',          'Supabase', 'Supabase', 30,   null,             30),
  ('kiwify-pix',          'Pix da Kiwify',                   'Busca os Pix novos da Kiwify e avisa de Pix alto.',                        'Supabase', 'Supabase', 5,    null,             15),
  ('queda-pausa-meta',    'Robô de Quedas',                  'Pausa as campanhas do número que caiu (19h às 9h). Só avisa se der erro.', 'Supabase', 'Supabase', null, null,             15),
  -- no PC principal (precisam do trecho de registro no fim de cada rotina)
  ('pc-vinicius-ligado',  'PC-Vinicius Ligado',              'Sinal de vida do PC principal (Agendador de Tarefas do Windows).',        'PC',       'PC-Vinicius', 15, null,           20),
  ('servidor-copiloto',   'Servidor Local do Copiloto',      'Push no iPhone e vigia de Pix alto na Kiwify (porta 8787).',               'PC',       'PC-Vinicius', 15, null,           20),
  ('cambio-do-dia',       'Câmbio do Dia',                   'Rotina do Claude que pega o câmbio do dia.',                               'PC',       'PC-Vinicius', null, array['07:40'], 30),
  ('aumento-30',          'Aumento de 30% nas Campanhas',    'Rotina do Claude: +30% nas campanhas marcadas "Pode aumentar".',          'PC',       'PC-Vinicius', null, array['08:00'], 30),
  ('tirar-teste-do-nome', 'Tirar TESTE do Nome',             'Rotina do Claude que tira "TESTE" do nome das campanhas.',                 'PC',       'PC-Vinicius', null, array['10:30'], 30)
on conflict (chave) do update set
  nome           = case when public.rotinas.nome is null or public.rotinas.nome = public.rotinas.chave then excluded.nome else public.rotinas.nome end,
  descricao      = coalesce(public.rotinas.descricao, excluded.descricao),
  onde           = coalesce(public.rotinas.onde, excluded.onde),
  maquina        = coalesce(public.rotinas.maquina, excluded.maquina),
  a_cada_min     = coalesce(public.rotinas.a_cada_min, excluded.a_cada_min),
  horarios       = coalesce(public.rotinas.horarios, excluded.horarios);

-- vigia a cada 5 minutos
select cron.unschedule('rotinas-vigia') where exists (select 1 from cron.job where jobname = 'rotinas-vigia');
select cron.schedule('rotinas-vigia', '*/5 * * * *', $$ select public.call_function('rotinas-vigia'); $$);

-- confira: os jobs que existem hoje no pg_cron (cada um vira uma linha na tela depois que rodar)
select jobname, schedule from cron.job order by jobname;

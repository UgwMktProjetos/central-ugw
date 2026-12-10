-- Mais 3 Gmails da empresa (já rodado em 10/12/2026)
insert into public.email_caixas (endereco, dominio, faixa_de, faixa_ate) values
  ('renata.ferreira8299@gmail.com', 'gmail.com',  91, 100),
  ('will.armstar5260@gmail.com',    'gmail.com', 101, 110),
  ('pedroalmeida4820@gmail.com',    'gmail.com', 111, 120)
on conflict (endereco) do update set faixa_de = excluded.faixa_de, faixa_ate = excluded.faixa_ate, arquivado = false;

-- caixa duplicada criada no domínio antigo: mensagens vão para a do Gmail
update public.email_mensagens set caixa_id = (select id from public.email_caixas where endereco = 'pedroalmeida4820@gmail.com'),
  para = 'pedroalmeida4820@gmail.com'
where para like 'pedroalmeida4820@%';
delete from public.email_caixas where endereco = 'pedroalmeida4820@mailugw.online';

-- 42: E-mails passam a ser os Gmails da empresa (09/12/2026).
-- O @mailugw.online não recebe o código do WhatsApp; vira só a ENTRADA: cada Gmail encaminha para "<mesmo nome>@mailugw.online"
-- e a função email-entrada põe a mensagem na caixa do Gmail. Antes: 52 caixas @mailugw.online (35 com chip) e 36 mensagens — apagadas.
alter table public.email_caixas add column if not exists faixa_de int, add column if not exists faixa_ate int;

insert into public.email_dominios (dominio) values ('gmail.com') on conflict (dominio) do nothing;
update public.email_dominios set ativo = false where dominio = 'mailugw.online'; -- não aparece para cadastrar, mas segue recebendo

-- ugwmkt@gmail.com já encaminhava para ugwmkt@mailugw.online: a caixa passa a ser a do Gmail
update public.email_caixas set endereco = 'ugwmkt@gmail.com', dominio = 'gmail.com' where endereco = 'ugwmkt@mailugw.online';

delete from public.email_mensagens where para like '%@mailugw.online';
delete from public.email_caixas where dominio = 'mailugw.online';

insert into public.email_caixas (endereco, dominio, faixa_de, faixa_ate) values
  ('leandro.moura1560@gmail.com',     'gmail.com',  1, 10),
  ('gabriel.fernandes9715@gmail.com', 'gmail.com', 11, 20),
  ('caiomarques7632@gmail.com',       'gmail.com', 21, 30),
  ('viniciuscosta6781@gmail.com',     'gmail.com', 31, 40),
  ('bribeiro1622@gmail.com',          'gmail.com', 41, 50),
  ('ricardo.fernandes4221@gmail.com', 'gmail.com', 51, 60),
  ('fernandaaraujo6488@gmail.com',    'gmail.com', 61, 70),
  ('carolinaalves3151@gmail.com',     'gmail.com', 71, 80),
  ('carlavieira19912@gmail.com',      'gmail.com', 81, 90)
on conflict (endereco) do update set faixa_de = excluded.faixa_de, faixa_ate = excluded.faixa_ate, arquivado = false;

select concat('caixas: ', (select string_agg(endereco || coalesce(' ' || faixa_de || '-' || faixa_ate, ''), ', ' order by faixa_de nulls first) from public.email_caixas),
  ' ### mailugw restantes: ', (select count(*) from public.email_caixas where dominio = 'mailugw.online'), '/', (select count(*) from public.email_mensagens where para like '%@mailugw.online'),
  ' ### dominios: ', (select string_agg(dominio || '(' || ativo || ')', ', ') from public.email_dominios));

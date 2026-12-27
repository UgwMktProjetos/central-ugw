# Bar do condomínio: como colocar no ar

O app fica em `public/bar/` e é publicado junto com a Central, no endereço da Central + `/bar/`.
Sem configuração ele abre em **demonstração** (dados só no aparelho). Para funcionar de verdade:

1. **Crie um projeto novo** em https://supabase.com só para o bar. Não use o projeto da Central.
2. **SQL Editor** → cole `01_bar.sql` inteiro → *Run*.
3. **Authentication → Users → Add user**: crie o e-mail e a senha da equipe do bar (marque *Auto Confirm User*).
4. **SQL Editor** → autorize esse usuário, trocando o e-mail:
   ```sql
   insert into public.bar_equipe select id from auth.users where email = 'EMAIL_DO_BAR';
   ```
5. **Project Settings → API**: copie a URL e a chave pública (*anon* / *publishable*) para `public/bar/config.js`. Nunca a `service_role`.
6. Publique (envio para a branch `main`).
7. Abra `/bar/#equipe` e entre. Praia, piscina e condomínio começam fechados: abra no topo da tela o que o bar atende.
8. Em **Ajustes**, copie o *link para o QR code* e gere o QR do cartaz com ele. O link já leva o código do condomínio.

## No dia a dia
- Deixe a tela da equipe **aberta** no tablet ou celular do balcão e toque em **Ligar som dos pedidos**. O alarme repete até alguém aceitar. Com o app fechado não chega aviso.
- O app não tem preço nem pagamento: o morador acerta direto com o bar. A aba **Por apartamento** mostra tudo o que cada um pediu no dia.
- O morador digita o próprio nome e apartamento; o app não confere com o cadastro do condomínio.

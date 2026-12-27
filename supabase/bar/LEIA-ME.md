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
7. Abra `/bar/#equipe`, entre, monte o cardápio e copie o código em **Ajustes**. Praia e piscina começam fechadas: abra no topo da tela.
8. No bar, coloque um cartaz com o QR code de `/bar/` e o código do condomínio.

## No dia a dia
- Deixe a tela da equipe **aberta** no tablet ou celular do balcão e toque em **Ligar som dos pedidos**. O alarme repete até alguém aceitar. Com o app fechado não chega aviso.
- O pagamento é feito na entrega. O app só registra a forma escolhida.
- O morador digita o próprio nome e apartamento; o app não confere com o cadastro do condomínio.

# Ativar o Gasto da Meta automático e o ROI por Campanha e Chip

São 2 funções novas no Supabase da Central. As duas só **leem** a Meta e a Leona: nunca mudam campanha nem venda.

- **meta-gasto**: a cada 30 min lê o gasto de todas as contas de anúncio (por conta, campanha, anúncio e dia) e às 00h05 fecha o dia. Soma as Contas Dólar e preenche o **Gasto US$** do Faturamento.
- **leona-vendas**: a cada 30 min copia as vendas das duas Leonas, com o anúncio de onde cada venda veio. Não guarda nome nem telefone do cliente.

Os segredos que elas usam já existem (são os do robô de quedas): `META_TOKEN`, `LEONA_TOKEN_VINICIUS` e `LEONA_TOKEN_UGW`.
Confira em **Edge Functions → Secrets** que os três estão lá. `META_CONTAS` é opcional (vazio = todas as contas do token).

## Passo a passo (no painel do Supabase, projeto Monitor Contingência)

1. **SQL Editor**: cole e rode `supabase/sql/48_meta_gasto.sql`. Depois cole e rode `supabase/sql/50_leona_vendas.sql`.
2. **Edge Functions → Deploy a new function → Via Editor**. Nome: `meta-gasto`. Apague o exemplo, cole todo o `supabase/painel/meta-gasto.ts` e clique em **Deploy**.
   Depois, em **Details** da função, deixe **Verify JWT** desligado e salve.
3. Repita o passo 2 com o nome `leona-vendas` e o arquivo `supabase/painel/leona-vendas.ts`.
4. **Teste** no SQL Editor (carrega os últimos 10 dias da Meta e 7 dias da Leona):
   ```sql
   select public.call_function('meta-gasto?dias=10');
   select public.call_function('leona-vendas?dias=7');
   ```
   Espere uns 30 segundos e confira:
   ```sql
   select dia, count(*) anuncios, sum(gasto) gasto from public.meta_gasto group by dia order by dia desc;
   select dia, leona, count(*) vendas from public.leona_vendas group by dia, leona order by dia desc;
   ```
   Se vier vazio, veja a resposta da função: `select status_code, content from net._http_response order by created desc limit 4;`
5. **SQL Editor**: rode `supabase/sql/49_meta_gasto_cron.sql` e `supabase/sql/51_leona_vendas_cron.sql` (ligam a leitura a cada 30 min e o fechamento do dia).
6. Na Central: **Faturamento → ROI por Campanha e Chip**. Em **Contas de Anúncio** (no fim da tela) confira quais contas somam no Gasto US$ do Faturamento (começam ligadas todas as contas em dólar).

## Como fica o Faturamento

- Dia sem gasto digitado: a Meta preenche sozinha (etiqueta **Meta** embaixo do valor) e a cotação do dólar também.
- Dia que alguém digitou: fica o que foi digitado. Embaixo aparece **Meta: US$ X · Usar** quando o valor da Meta é diferente; um toque troca.
- Apagar o gasto de um dia devolve ele para a Meta.

## Carregar meses antigos (opcional)

```sql
select public.call_function('meta-gasto?ini=2026-11-01&fim=2026-11-30');
select public.call_function('leona-vendas?ini=2026-11-01&fim=2026-11-10');
select public.call_function('leona-vendas?ini=2026-11-11&fim=2026-11-20');
select public.call_function('leona-vendas?ini=2026-11-21&fim=2026-11-30');
```
A Meta aceita até 31 dias por chamada e a Leona até 10. Dias já digitados no Faturamento não mudam.

# Como ligar o Copiloto de Anúncios na Central

A área **Anúncios** já aparece no menu (para quem vê o Financeiro) com **dados de exemplo**.
Para ela mostrar os números de verdade, faça estes 3 passos uma única vez. Leva uns 10 minutos.

Nesta primeira fase a Central **só lê** a Meta e a Leona. Ela não pausa, não ativa e não muda
orçamento de nada.

## 1. Criar as tabelas

1. Abra o Supabase do projeto, menu **SQL Editor**.
2. Cole o conteúdo inteiro de `supabase/sql/57_copiloto.sql` e clique em **Run**. Depois faça o mesmo com `supabase/sql/58_copiloto_permissoes.sql`.

O Copiloto não roda sozinho: os dados só são lidos quando alguém clica em **Atualizar Agora** na área Anúncios.

## 2. Publicar a função que faz a leitura

1. No Supabase, menu **Edge Functions › Deploy a new function › Via Editor**.
2. Nome: `copiloto-sync`. Apague o exemplo, cole todo o `supabase/painel/copiloto-sync.ts` e clique em **Deploy**.
3. Em **Details** da função, deixe **Verify JWT** desligado e salve (igual às outras funções da Central).

**Não precisa de chave nova.** A função usa os mesmos segredos do Gasto da Meta e do robô de quedas,
que já estão em **Edge Functions › Secrets**: `META_TOKEN`, `LEONA_TOKEN_VINICIUS` (Leona 1,
operação Vini) e `LEONA_TOKEN_UGW` (Leona 2, operação UGW). Só confira que os três estão lá.

## 3. Conferir

1. Abra a Central, menu **Anúncios**, e clique em **Atualizar Agora**. A primeira leitura busca
   30 dias e pode levar um ou dois minutos.
2. O aviso azul de "Dados de exemplo" some e aparece "Atualizado há instantes".
3. Em **Anúncios › Regras**, confira as metas por produto e quais contas de anúncio entram na leitura.

Se aparecer uma faixa vermelha ou amarela no topo, ela diz o que faltou (por exemplo, uma chave
errada ou uma conta sem permissão).

## Operação Vini e Operação UGW

No topo de cada tela dá para escolher **Todas as Operações**, **Operação Vini** ou **Operação UGW**.
A separação é pela Leona: campanha que vende na Leona 1 é do Vini, e a que vende na Leona 2 é da UGW.
Campanha que ainda não vendeu fica na operação que mais vende naquela conta de anúncio.

## O que tem em cada aba

- **Visão Geral**: gasto, faturamento, lucro e ROAS do período, e a lista do que pede ação
  (Pausar, Ficar de Olho, Escalar).
- **Diário**: o resultado de hoje de cada campanha e se já dá para aumentar o orçamento.
- **Testes**: as campanhas com "teste" no nome e o veredito de cada criativo.
- **Facebook**: campanhas, conjuntos e anúncios como no Gerenciador, com o faturamento da Leona.
- **Regras**: as metas e os limites que o motor usa. Mudou ali, muda para todo mundo.

## O que ficou para a fase 2

Pausar, ativar e mudar orçamento direto pela Central, e os avisos no WhatsApp. 

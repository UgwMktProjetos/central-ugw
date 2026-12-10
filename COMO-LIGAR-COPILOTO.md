# Como ligar o Copiloto de Anúncios na Central

A área **Anúncios** já aparece no menu (para quem vê o Financeiro) com **dados de exemplo**.
Para ela mostrar os números de verdade, faça estes 4 passos uma única vez. Leva uns 15 minutos.

Nesta primeira fase a Central **só lê** a Meta e a Leona. Ela não pausa, não ativa e não muda
orçamento de nada.

## 1. Criar as tabelas

1. Abra o Supabase do projeto, menu **SQL Editor**.
2. Cole o conteúdo inteiro de `supabase/sql/43_copiloto.sql` e clique em **Run**.

O fim desse arquivo já agenda a leitura a cada 15 minutos. Ela só começa a funcionar depois do passo 3.

## 2. Pegar as 3 chaves

| Nome do segredo | O que é | Onde pegar |
| --- | --- | --- |
| `META_ACCESS_TOKEN` | Chave de leitura das contas de anúncio | Meta Business, **Configurações do Negócio › Usuários › Usuários do Sistema**. Crie (ou use) um usuário do sistema, dê a ele acesso às contas de anúncio (CONTA DÓLAR 2 a 7 e as do México) e gere um token com a permissão **ads_read**. Escolha "nunca expira". |
| `LEONA_TOKEN_VENDAS` | Chave da Leona onde caem as vendas do Brasil | Na Leona, a mesma chave de API (MCP) que você já usa na conta principal. |
| `LEONA_TOKEN_MX` | Chave da Leona do México (a "Leona2") | Na Leona do México, a chave de API (MCP) dessa conta. |

Só a permissão `ads_read` é necessária agora. Não precisa de `ads_management` nesta fase.

## 3. Publicar a função que faz a leitura

1. No Supabase, menu **Edge Functions › Deploy a new function › Via Editor**.
2. Nome: `copiloto-sync`. Cole o conteúdo de `supabase/painel/copiloto-sync.ts`.
3. Em **Settings** da função, deixe **Verify JWT desligado** (igual às outras funções da Central).
4. Em **Edge Functions › Secrets**, cadastre os 3 segredos do passo 2, com esses nomes exatos.
5. Clique em **Deploy**.

## 4. Conferir

1. Abra a Central, menu **Anúncios**, e clique em **Atualizar Agora**. A primeira leitura busca
   30 dias e pode levar um ou dois minutos.
2. O aviso azul de "Dados de exemplo" some e aparece "Atualizado há instantes".
3. Em **Anúncios › Regras**, confira as metas por produto e quais contas de anúncio entram na leitura.

Se aparecer uma faixa vermelha ou amarela no topo, ela diz o que faltou (por exemplo, uma chave
errada ou uma conta sem permissão).

## O que tem em cada aba

- **Visão Geral**: gasto, faturamento, lucro e ROAS do período, e a lista do que pede ação
  (Pausar, Ficar de Olho, Escalar).
- **Diário**: o resultado de hoje de cada campanha e se já dá para aumentar o orçamento.
- **Testes**: as campanhas com "teste" no nome e o veredito de cada criativo.
- **Facebook**: campanhas, conjuntos e anúncios como no Gerenciador, com o faturamento da Leona.
- **Regras**: as metas e os limites que o motor usa. Mudou ali, muda para todo mundo.

## O que ficou para a fase 2

Pausar, ativar e mudar orçamento direto pela Central, e os avisos no WhatsApp. Para isso o token
da Meta vai precisar também da permissão `ads_management`.

# Monitor 24h no Google Apps Script

Roda de graça na conta Google, sem servidor. A cada 3 minutos ele lê as conexões da Leona e do Chip Flow e, quando um número passa de **conectado → desconectado**, manda um alerta no grupo do WhatsApp:

```
🟡 *CHIP DESCONECTADO*
📱 +55 (47) 9781-4799 — TIM 116 - 4799
🔌 Leona
🎯 ADUBO - KIWIFY - 2241 - TICKET 25 - oficial
🕒 23/11 14:32

Verifique se é só reconectar o QR ou se foi banido.
```

A linha 🎯 é o fluxo de boas-vindas da conexão, que funciona como "oferta".

## Passo a passo

1. Acesse https://script.google.com → **Novo projeto** → dê o nome *Monitor Contingência*.
2. Apague o conteúdo de `Código.gs` e cole todo o arquivo **`Monitor.gs`**.
3. Preencha o bloco `CONFIG` no topo:
   - **Leona → token**: na Leona, vá em **Configurações → Ferramentas MCP → Nova credencial**, escolha o tipo de **token** (o usado para "Cursor e n8n", não OAuth), copie o token e cole no lugar de `COLE_AQUI_O_TOKEN_DA_LEONA`. O endereço (`https://apiaws.leonasolutions.io/mcp`) já vem preenchido.
   - **Chip Flow**: fica desligado (`ativo: false`) até você ter a API dele.
   - **TELEGRAM (recomendado: chega na hora, grátis, no grupo)**:
     1. No Telegram, abra o **@BotFather** → `/newbot` → dê um nome e um usuário terminado em `bot`. Ele responde com o **token** (algo como `123456789:AAH...`).
     2. Cole o token em `TELEGRAM.botToken` e salve (Ctrl+S).
     3. Crie um grupo com os sócios (ou use um existente), **adicione o bot** e mande `/start` no grupo.
     4. Rode **`descobrirGrupoTelegram`**: ele acha o grupo sozinho, guarda e manda uma mensagem de confirmação lá.
     Com o Telegram ligado, o bloco WHATSAPP é ignorado.
   - **WHATSAPP** (só se desligar o Telegram): escolha um dos caminhos.
     - **Grátis (`callmebot`)**: o alerta chega no WhatsApp **privado** de cada sócio, não no grupo. Cada sócio salva o contato **+34 644 45 70 57** (CallMeBot), manda para ele pelo WhatsApp a mensagem `I allow callmebot to send me messages` e recebe de volta uma *apikey* (se não chegar em 2 minutos, tente de novo no dia seguinte). Coloque o telefone e a apikey de cada sócio em `destinatarios`. O número pode mudar com o tempo; confira em https://www.callmebot.com/blog/free-api-whatsapp-messages/. A versão grátis é para uso pessoal e só manda mensagem para o próprio número de quem ativou.
     - **No grupo (`uazapi`, `evolution` ou `zapi`)**: precisa de um desses serviços (pago) com um número que **não é de contingência** e que está no grupo. O `grupo` é o ID que termina em `@g.us`.
4. Salve (💾). No seletor de funções, escolha **`testarConfiguracao`** → **Executar**. Na primeira vez o Google pede autorização: *Revisar permissões → sua conta → Avançado → Acessar (não seguro) → Permitir*. Esse aviso é normal para scripts próprios.
   - O log mostra quantas conexões ele leu de cada plataforma, e deve chegar uma mensagem de teste no grupo.
5. Escolha **`instalar`** → **Executar**. Pronto: o monitor roda sozinho 24h, mesmo com o computador desligado.

Outras funções úteis: `verEstado` (lista o que o monitor sabe de cada número), `desinstalar` (para o monitor) e `resetarEstado` (zera a memória).

## Como ele decide

| Situação | Alerta? |
|---|---|
| Número estava **conectado** e agora não está | ✅ 🟡 uma vez só, até reconectar |
| Continua desconectado nas checagens seguintes | ❌ sem repetir |
| Reconectou | ❌ (ligue `AVISAR_RECONEXAO: true` para receber 🟢) |
| Caiu de novo depois de reconectar | ✅ |
| Número conectado sumiu da lista da plataforma | ✅ 🟠 (`AVISAR_SE_SUMIR`) |
| Conexão desativada ou marcada para exclusão | ❌ ignorada |
| Número novo ou que nunca esteve conectado | ❌ só registra |
| API da plataforma fora do ar 5 checagens seguidas | ⚠️ um aviso, e ✅ outro quando voltar |
| Primeira execução (`instalar`) | ❌ só grava o estado atual |

Se houver alarmes falsos por oscilação rápida (cai e volta em segundos), use `CONFIRMACOES: 2`: ele só alerta se continuar desconectado na checagem seguinte (cerca de 3 minutos a mais).

## Limites do Apps Script (conta Google grátis)
- O Google só oferece gatilhos de 1, 5, 10, 15 ou 30 minutos. Para 3 minutos, o script usa um gatilho de 1 minuto e pula as execuções intermediárias (que duram menos de 1 segundo).
- A cota é de 90 minutos de execução por dia. Cada checagem real leva poucos segundos, ou seja, cerca de 480 checagens/dia. Isso fica bem abaixo da cota, mesmo com centenas de conexões.
- O Google às vezes atrasa um gatilho em 1–2 minutos. Para alerta de queda isso é aceitável.

## Ligando ao app Central de Contingência (opcional)
Preencha `SUPABASE.url` e `SUPABASE.serviceRoleKey` para que o script também mova o chip para **Desconectados** no app (o histórico registra como "Sistema").

Nesse caso, em **Ajustes do app**, deixe **desligados** o monitor da Leona/Chip Flow e o "Grupo do WhatsApp", senão chegam dois alertas. O push nos celulares continua vindo do app.

> 🔒 A `serviceRoleKey` dá acesso total ao banco. Ela fica só dentro do seu projeto Apps Script, que é privado. Não compartilhe o script com quem não é sócio.

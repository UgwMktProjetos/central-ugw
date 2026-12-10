# Central de Contingência

PWA (instalável no celular e no computador) para 2–5 sócios gerenciarem os chips de WhatsApp usados na **Leona** e no **Chip Flow**.

React + Tailwind (Vite) no front · Supabase (banco, login por link mágico, tempo real, Edge Functions, cron) no back.

---

> **Copiloto de Anúncios:** a área Anúncios (gasto da Meta + vendas da Leona, com recomendações) é ligada pelo passo a passo em [COMO-LIGAR-COPILOTO.md](COMO-LIGAR-COPILOTO.md).

## 1. Testar agora (modo demonstração)

Sem configurar nada, o app abre em **modo demo**: dados de exemplo salvos só no navegador.

```powershell
npm install
```
```powershell
npm run dev
```

Abra http://localhost:5180 e entre como um dos sócios de exemplo. Para ver o "tempo real", abra duas abas e entre como sócios diferentes.
Na ficha de um chip ativo há o botão **🧪 Simular queda (monitor)**, que testa o alerta com som.

---

## 2. Colocar em produção

### 2.1 Supabase
1. Crie um projeto em https://supabase.com (plano grátis serve).
2. **SQL Editor** → cole e rode `supabase/sql/01_schema.sql`.
3. **Authentication → URL Configuration**: em *Site URL* e *Redirect URLs*, coloque o endereço onde o app vai ficar (ex.: `https://contingencia.vercel.app` e `http://localhost:5180`).
4. **Authentication → Providers → Email**: deixe ligado (é o link mágico). Para e-mails confiáveis, configure um SMTP próprio (Resend, por exemplo) em *Authentication → SMTP*.

### 2.2 Front-end
1. Copie `.env.example` para `.env.local` e preencha `VITE_SUPABASE_URL` e `VITE_SUPABASE_ANON_KEY` (*Project Settings → API*).
2. Gere as chaves de push:
   ```powershell
   npx web-push generate-vapid-keys
   ```
   Coloque a **Public Key** em `VITE_VAPID_PUBLIC_KEY`.
3. Publique (Vercel, Netlify ou Cloudflare Pages): comando `npm run build`, pasta `dist`, e as mesmas variáveis `VITE_*` no painel da hospedagem. Precisa ser **HTTPS** (essas hospedagens já são).

### 2.3 Primeiro acesso e convites
- O **primeiro e-mail** que entrar vira o *dono* da equipe automaticamente.
- Em **Ajustes → Sócios** há o **link de convite**. Quem abrir o link e entrar com o e-mail vira sócio. "Gerar novo link" invalida o anterior.
- Quem entrar sem convite vê uma tela pedindo o link e não acessa nenhum dado (protegido por RLS no banco).

### 2.4 Edge Functions (alertas, monitor, resumo diário)
Instale a CLI do Supabase e faça login:
```powershell
npx supabase login
```
```powershell
npx supabase link --project-ref SEU_PROJECT_REF
```
Defina os segredos (troque os valores; os opcionais podem ficar de fora):
```powershell
npx supabase secrets set CRON_SECRET=uma-senha-longa-qualquer WEBHOOK_SECRET=outra-senha-longa VAPID_PUBLIC_KEY=... VAPID_PRIVATE_KEY=... VAPID_SUBJECT=mailto:voce@seudominio.com
```
Opcionais, conforme os canais que quiser usar:

| Segredo | Para quê |
|---|---|
| `TELEGRAM_BOT_TOKEN` | Alerta no grupo do Telegram (crie o bot no @BotFather e adicione ao grupo) |
| `RESEND_API_KEY`, `ALERT_EMAIL_FROM` | Alerta por e-mail (https://resend.com) |
| `WHATSAPP_ALERT_URL`, `WHATSAPP_ALERT_TOKEN` | Mensagem em grupo de WhatsApp via uma API (Evolution, Z-API etc.) **com um número que não é de contingência**. O corpo enviado é `{ group, number, text }`; ajuste `sendWhatsAppGroup` em `supabase/functions/_shared/common.ts` se a sua API usar outro formato |
| `LEONA_TOKEN_VINICIUS`, `LEONA_TOKEN_UGW` | Token MCP de cada conta da Leona (Operação Vinícius / Operação UGW). A aba Ativos espelha os números conectados |
| `CHIPFLOW_API_URL`, `CHIPFLOW_API_TOKEN` | Monitor de conexão do Chip Flow |

Publique as funções:
```powershell
npx supabase functions deploy notify check-connections daily-summary connection-webhook
```

Por fim, no **SQL Editor**, abra `supabase/sql/02_cron_e_alertas.sql`, troque `SEU_PROJECT_REF` e o `CRON_SECRET` (o mesmo valor do passo acima) e rode. Isso cria:
- o **alerta imediato**: toda desconexão ou banimento (manual ou detectado) dispara push + Telegram/e-mail/WhatsApp;
- o **monitor** (roda a cada minuto, mas só consulta as APIs no intervalo definido em Ajustes);
- o **resumo diário** (envia na hora definida em Ajustes, fuso de São Paulo).

### 2.5 Integração com Leona / Chip Flow
Há dois caminhos (pode usar os dois):

**a) Webhook (recomendado, é instantâneo).** Se a plataforma permitir cadastrar um webhook de conexão/desconexão, use:
```
https://SEU_PROJECT_REF.supabase.co/functions/v1/connection-webhook?platform=leona&secret=SEU_WEBHOOK_SECRET
https://SEU_PROJECT_REF.supabase.co/functions/v1/connection-webhook?platform=chipflow&secret=SEU_WEBHOOK_SECRET
```

**b) Consulta periódica (polling).** Preencha `LEONA_API_URL`/`CHIPFLOW_API_URL` com o endpoint que **lista as conexões** e ligue o monitor em *Ajustes*.

> ⚠️ Eu não tive acesso à documentação oficial da API dessas plataformas. O leitor em `supabase/functions/_shared/platforms.ts` aceita os formatos mais comuns (campos `number`/`phone`, `status`/`state`/`connected`, lista em `data`/`connections`…). Se a resposta da sua API for diferente, ajuste só a função `normalizeConn` nesse arquivo.
>
> O chip é casado pelo campo **"Conta / conexão vinculada"** (ID da conexão na plataforma) e, se ele estiver vazio, pelos últimos dígitos do número. Preencha esse campo nas fichas para evitar erros.

**c) Google Apps Script (grátis, sem servidor).** Monitor 24h que checa a cada 3 minutos e avisa no grupo do WhatsApp. Pode rodar sozinho, sem o Supabase. Veja [`apps-script/LEIA-ME.md`](apps-script/LEIA-ME.md).

Sem API nenhuma, tudo funciona marcando **Desconectou** manualmente — o alerta para os sócios dispara do mesmo jeito.

---

## 3. Instalar no celular / computador
- **Android (Chrome):** abra o site → menu ⋮ → *Instalar app*.
- **iPhone (Safari):** botão Compartilhar → *Adicionar à Tela de Início*. Abra pelo ícone; só assim o iOS libera notificações push (iOS 16.4+).
- **Computador (Chrome/Edge):** ícone de instalar na barra de endereço.

Depois, em cada aparelho: **Ajustes → 🔔 Ativar notificações** e use **Testar som + alerta**.
O som de sirene toca com o app aberto; com o app fechado, toca o som padrão de notificação do aparelho (o navegador não permite som personalizado no push).

---

## 4. Como o app funciona

| Status | Ações de um toque |
|---|---|
| 🟢 Ativos | Desconectou · Banido |
| 🟡 Desconectados | Reconectado · Banido |
| 🔴 Banidos | **Subi para análise** (abre os modelos de apelação para copiar) · Descartar |
| 🔵 Em análise | Aprovado → Recuperados · Negado → Perdidos · Reenviei (zera o contador de atraso) |
| Recuperados | Voltar p/ Ativos · Para Reserva |
| ⚪ Perdidos | Reaproveitar na Reserva |
| 🟣 Reserva / Aquecimento | Colocar em uso · Recarreguei |

- **Banido** sempre pede o motivo (volume, denúncias, chip novo, conteúdo, desconhecido) + observação. Se o chip estava em uso, abre a **substituição rápida**: sugere o reserva mais maduro (prontos primeiro, depois a mesma plataforma) e cria um **checklist de troca** que fica no Painel até ser concluído.
- **Histórico**: todo evento é gravado pelo próprio banco (trigger), com o sócio e a hora — inclusive mudanças feitas pelo monitor (aparecem como "Sistema"). Filtros por chip, plataforma, sócio, status, oferta, período, busca por número e exportação CSV (abre direto no Excel).
- **Quadro Kanban**: arraste os cartões entre colunas no computador; no celular, deslize para os lados.
- **Ajustes**: dias para destacar análise, dias de aquecimento, estoque mínimo, antecedência do aviso de recarga, validade da recarga, intervalo do monitor, hora do resumo, canais de alerta e modelos de apelação.

## 5. Estrutura
```
src/
  App.jsx                 login, convite, navegação (barra lateral / barra inferior)
  lib/store.jsx           estado global, tempo real, alertas ao vivo
  lib/backendSupabase.js  acesso ao Supabase
  lib/backendDemo.js      modo demonstração (localStorage)
  lib/chipRules.js        espelho em JS dos triggers do banco
  components/             ficha, cartão, fluxos (banimento, análise, troca)
  views/                  Painel, Chips, Quadro, Histórico, Ajustes
public/sw.js              service worker (offline + push)
supabase/sql/             schema, RLS, triggers, cron
supabase/functions/       notify, check-connections, connection-webhook, daily-summary
```

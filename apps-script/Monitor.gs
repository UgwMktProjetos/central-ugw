/**
 * =====================================================================
 *  CENTRAL DE CONTINGÊNCIA — Monitor 24h (Google Apps Script)
 * =====================================================================
 *  A cada 3 minutos consulta as conexões da Leona e do Chip Flow.
 *  Quando um número passa de CONECTADO para DESCONECTADO, manda um
 *  alerta no WhatsApp (no privado de cada sócio, via CallMeBot, ou num grupo).
 *
 *  Como instalar: veja apps-script/LEIA-ME.md
 *  Depois de preencher o CONFIG: rode  testarConfiguracao  e depois  instalar
 * =====================================================================
 */

const CONFIG = {
  // ---------------------------------------------------------------- plataformas
  // url: endpoint que LISTA as conexões (o script adiciona ?page=N&limit=100)
  // token: chave de API da plataforma
  PLATAFORMAS: [
    {
      nome: 'Operação Vinícius',   // Leona 1
      ativo: true,
      tipo: 'mcp',                 // a Leona é lida pelo "Servidor MCP" (Configurações → Ferramentas MCP)
      url: 'https://apiaws.leonasolutions.io/mcp',
      token: 'COLE_AQUI_O_TOKEN_DA_LEONA',   // ← único campo que você precisa preencher
    },
    {
      nome: 'Operação UGW',        // Leona 2
      ativo: true,
      tipo: 'mcp',
      url: 'https://apiaws.leonasolutions.io/mcp',
      token: 'COLE_AQUI_O_TOKEN_DA_LEONA_2',   // ← cole aqui o token da conta UGW
    },
    {
      nome: 'Chip Flow',
      ativo: false,              // ← ainda sem API. Quando tiver, troque para true e preencha url/token
      url: 'COLE_AQUI_A_URL_DA_API_DE_CONEXOES_DO_CHIP_FLOW',
      token: 'COLE_AQUI_O_TOKEN_DO_CHIP_FLOW',
      header: 'Authorization',
      prefixo: 'Bearer ',
    },
  ],

  // ---------------------------------------------------------------- envio no grupo
  // provedor: 'callmebot' (grátis, no privado de cada sócio) | 'uazapi' | 'evolution' | 'zapi' | 'generico' (no grupo)
  WHATSAPP: {
    provedor: 'callmebot',
    // callmebot: um item por sócio. Cada um pega a sua apikey (veja LEIA-ME.md)
    destinatarios: [
      { telefone: '+5511999999999', apikey: 'APIKEY_DO_SOCIO_1' },
      // { telefone: '+5547999999999', apikey: 'APIKEY_DO_SOCIO_2' },
    ],
    url: 'https://SEU-SUBDOMINIO.uazapi.com',  // uazapi/evolution: endereço do servidor | generico: URL completa
    token: 'TOKEN_DA_INSTANCIA',                // uazapi: token da instância | evolution: apikey | zapi: token
    instancia: '',                              // evolution: nome da instância | zapi: ID da instância
    clientToken: '',                            // zapi: Client-Token (segurança da conta)
    grupo: '120363000000000000@g.us',           // ID do grupo de alertas (termina em @g.us)
  },

  // ---------------------------------------------------------------- alerta no Telegram (instantâneo, grátis, no grupo)
  // Ligado = os alertas vão para o Telegram (o bloco WHATSAPP acima é ignorado)
  TELEGRAM: {
    ativo: true,
    botToken: 'COLE_AQUI_O_TOKEN_DO_BOT',   // ← token que o @BotFather te deu
    chatId: '',                             // deixe vazio: rode descobrirGrupoTelegram que ele acha o grupo sozinho
  },

  // ---------------------------------------------------------------- comportamento
  INTERVALO_MIN: 3,              // checar a cada X minutos
  CONFIRMACOES: 1,               // quantas checagens seguidas desconectado antes de alertar (2 = evita alarme por oscilação, atrasa ~3 min)
  AVISAR_RECONEXAO: false,       // true = também avisa quando o número volta a conectar
  AVISAR_SE_SUMIR: true,         // true = avisa se um número conectado sumir da lista (conexão apagada)
  AVISAR_ERRO_APOS: 5,           // avisa no grupo se a API falhar X vezes seguidas (0 = nunca)
  FUSO: 'America/Sao_Paulo',

  // ---------------------------------------------------------------- opcional: app Central de Contingência
  // Preenchido = também move o chip para "Desconectados" no app (Supabase).
  // Se usar isto, DESLIGUE "Grupo do WhatsApp" em Ajustes do app para não receber o alerta em dobro.
  SUPABASE: { url: '', serviceRoleKey: '' },
}

// =====================================================================
//  INSTALAÇÃO
// =====================================================================

/** Cria o gatilho que roda o monitor sozinho, 24h. Rode uma vez. */
function instalar() {
  desinstalar()
  // O Apps Script só aceita gatilhos de 1, 5, 10, 15 ou 30 minutos.
  // Para 3 minutos: gatilho de 1 min + o script pula as execuções fora do intervalo.
  const minutos = [1, 5, 10, 15, 30].indexOf(CONFIG.INTERVALO_MIN) >= 0 ? CONFIG.INTERVALO_MIN : 1
  ScriptApp.newTrigger('verificar').timeBased().everyMinutes(minutos).create()
  // primeira leitura: grava o estado atual SEM alertar
  verificar(true)
  Logger.log('✅ Monitor instalado (gatilho de ' + minutos + ' min, checagem a cada ' + CONFIG.INTERVALO_MIN + ' min).')
}

/** Remove o gatilho (para o monitor). */
function desinstalar() {
  ScriptApp.getProjectTriggers()
    .filter(function (t) { return t.getHandlerFunction() === 'verificar' })
    .forEach(function (t) { ScriptApp.deleteTrigger(t) })
}

/** Lê as plataformas e manda uma mensagem de teste no grupo. Não altera o estado. */
function testarConfiguracao() {
  CONFIG.PLATAFORMAS.filter(function (p) { return p.ativo }).forEach(function (p) {
    try {
      const lista = buscarConexoes_(p)
      const on = lista.filter(function (c) { return c.conectado }).length
      Logger.log('✅ ' + p.nome + ': ' + lista.length + ' conexões (' + on + ' conectadas)')
      lista.slice(0, 5).forEach(function (c) { Logger.log('   ' + c.numero + ' · ' + c.nome + ' · ' + c.statusBruto) })
    } catch (e) {
      Logger.log('❌ ' + p.nome + ': ' + e.message)
    }
  })
  try {
    enviarWhatsApp_('🧪 Teste do monitor da Central de Contingência — se você recebeu isto, o alerta está funcionando.')
    Logger.log('📨 Mensagem de teste enviada (' + (CONFIG.TELEGRAM && CONFIG.TELEGRAM.ativo ? 'Telegram' : 'WhatsApp') + ').')
  } catch (e) {
    Logger.log('❌ Alerta: ' + e.message)
  }
}

/** Mostra no log o estado guardado de cada número. */
function verEstado() {
  const estado = lerEstado_()
  Object.keys(estado).forEach(function (k) {
    const s = estado[k]
    Logger.log(k + ' → ' + (s.conectado ? 'conectado' : 'DESCONECTADO') + (s.alertado ? ' (alertado)' : '') + ' · ' + s.nome)
  })
}

/** Apaga a memória (próxima checagem só grava, sem alertar). Mantém o grupo do Telegram. */
function resetarEstado() {
  const props = PropertiesService.getScriptProperties()
  Object.keys(props.getProperties()).forEach(function (k) { if (k !== 'telegram_chat_id') props.deleteProperty(k) })
  Logger.log('Estado apagado.')
}

/**
 * Acha o grupo do Telegram onde o bot foi adicionado e guarda o ID sozinho.
 * Antes: adicione o bot ao grupo e mande /start no grupo.
 */
function descobrirGrupoTelegram() {
  const t = CONFIG.TELEGRAM
  if (!t.botToken || t.botToken.indexOf('COLE_AQUI') === 0) { Logger.log('❌ Cole primeiro o token do bot em TELEGRAM.botToken'); return }
  const eu = JSON.parse(UrlFetchApp.fetch('https://api.telegram.org/bot' + t.botToken + '/getMe', { muteHttpExceptions: true }).getContentText() || '{}')
  if (eu.ok) Logger.log('🤖 Este token é do bot @' + eu.result.username + ' — é esse que precisa estar no grupo.')
  const r = UrlFetchApp.fetch('https://api.telegram.org/bot' + t.botToken + '/getUpdates', { muteHttpExceptions: true })
  const j = JSON.parse(r.getContentText() || '{}')
  if (!j.ok) { Logger.log('❌ Telegram: ' + (j.description || 'HTTP ' + r.getResponseCode()) + ' (confira o token do bot)'); return }
  const chats = {}
  j.result.forEach(function (u) {
    const m = u.message || u.edited_message || u.channel_post || u.my_chat_member
    if (m && m.chat) chats[m.chat.id] = m.chat
  })
  const grupos = Object.keys(chats).map(function (k) { return chats[k] })
    .filter(function (c) { return c.type === 'group' || c.type === 'supergroup' })
  if (!grupos.length) {
    Logger.log('⚠️ Nenhum grupo encontrado ainda. Adicione o bot ao grupo, mande /start no grupo e rode de novo.')
    Logger.log('   O bot recebeu ' + j.result.length + ' atualização(ões); conversas vistas: ' +
      (Object.keys(chats).map(function (k) { return chats[k].type + (chats[k].title ? ' "' + chats[k].title + '"' : '') }).join(', ') || 'nenhuma'))
    return
  }
  const g = grupos[grupos.length - 1]
  PropertiesService.getScriptProperties().setProperty('telegram_chat_id', String(g.id))
  Logger.log('✅ Grupo encontrado e salvo: "' + g.title + '" — não precisa copiar nada.')
  if (grupos.length > 1) Logger.log('   (outros grupos vistos: ' + grupos.slice(0, -1).map(function (x) { return x.title }).join(', ') + ')')
  enviarTelegram_('✅ *Monitor da Central de Contingência conectado a este grupo.*\nOs alertas de queda vão chegar aqui.')
}

// =====================================================================
//  MONITOR
// =====================================================================

/** Chamado pelo gatilho. silencioso = só grava o estado, sem alertas. */
function verificar(silencioso) {
  silencioso = silencioso === true
  const props = PropertiesService.getScriptProperties()

  // respeita o intervalo (o gatilho pode rodar a cada 1 min)
  const ultima = Number(props.getProperty('ultima_execucao') || 0)
  if (!silencioso && Date.now() - ultima < CONFIG.INTERVALO_MIN * 60000 - 20000) return

  const lock = LockService.getScriptLock()
  if (!lock.tryLock(5000)) return
  try {
    props.setProperty('ultima_execucao', String(Date.now()))
    const estado = lerEstado_()
    const primeiraVez = Object.keys(estado).length === 0
    const alertas = []

    // conta com token ainda não colado fica de fora (sem aviso de erro)
    const prontas = CONFIG.PLATAFORMAS.filter(function (p) { return p.ativo && p.token && p.token.indexOf('COLE_AQUI') !== 0 })
    // estado de nomes antigos (ex.: 'Leona' antes de virar 'Operação Vinícius'): descarta sem alertar
    const nomes = CONFIG.PLATAFORMAS.map(function (p) { return p.nome + '|' })
    Object.keys(estado).forEach(function (k) { if (!nomes.some(function (n) { return k.indexOf(n) === 0 })) delete estado[k] })

    prontas.forEach(function (p) {
      let lista
      try {
        lista = buscarConexoes_(p)
        registrarSucesso_(p.nome)
      } catch (e) {
        registrarFalha_(p.nome, e, silencioso)
        return // sem dados desta plataforma: não mexe no estado dela
      }

      const vistos = {}
      lista.forEach(function (c) {
        const chave = p.nome + '|' + (c.numero || c.id)
        vistos[chave] = true
        // conexão desativada / marcada para exclusão: foi de propósito, esquece sem alertar
        if (!c.ativa) { delete estado[chave]; return }
        const antes = estado[chave]
        const agora = estado[chave] = {
          conectado: c.conectado, nome: c.nome, numero: c.numero, oferta: c.oferta, plataforma: p.nome,
          seguidas: c.conectado ? 0 : ((antes && antes.seguidas) || 0) + 1,
          alertado: c.conectado ? false : !!(antes && antes.alertado),
          desde: (antes && antes.conectado === c.conectado) ? antes.desde : Date.now(),
          eraConectado: c.conectado ? true : !!(antes && (antes.conectado || antes.eraConectado)),
        }
        if (!antes) return // número novo: só registra

        // CONECTADO → DESCONECTADO (respeitando CONFIRMACOES)
        if (!c.conectado && agora.eraConectado && !agora.alertado && agora.seguidas >= CONFIG.CONFIRMACOES) {
          agora.alertado = true
          alertas.push({ tipo: 'queda', c: agora, status: c.statusBruto })
        }
        // DESCONECTADO → CONECTADO
        if (c.conectado && antes && antes.alertado && CONFIG.AVISAR_RECONEXAO) {
          alertas.push({ tipo: 'volta', c: agora })
        }
      })

      // números que sumiram da lista desta plataforma
      Object.keys(estado).forEach(function (chave) {
        if (chave.indexOf(p.nome + '|') !== 0 || vistos[chave]) return
        const s = estado[chave]
        if (s.conectado && CONFIG.AVISAR_SE_SUMIR) alertas.push({ tipo: 'sumiu', c: s })
        delete estado[chave]
      })
    })

    gravarEstado_(estado)
    if (silencioso || primeiraVez) return

    alertas.forEach(function (a) {
      try { enviarWhatsApp_(montarMensagem_(a)) } catch (e) { console.error('Falha ao enviar alerta: ' + e.message) }
      if (a.tipo !== 'volta') { try { marcarNoApp_(a.c) } catch (e) { console.error('Supabase: ' + e.message) } }
    })
  } finally {
    lock.releaseLock()
  }
}

// =====================================================================
//  PLATAFORMAS
// =====================================================================

/** Busca todas as páginas e devolve [{id, numero, nome, conectado, statusBruto, oferta}] */
function buscarConexoes_(p) {
  if (!p.token || p.token.indexOf('COLE_AQUI') === 0) throw new Error('Token não configurado')
  if (p.tipo === 'mcp') return buscarConexoesMcp_(p)
  if (!p.url || p.url.indexOf('COLE_AQUI') === 0) throw new Error('URL da API não configurada')
  const todas = []
  for (let pagina = 1; pagina <= 20; pagina++) {
    const sep = p.url.indexOf('?') >= 0 ? '&' : '?'
    const headers = { Accept: 'application/json' }
    headers[p.header || 'Authorization'] = (p.prefixo == null ? 'Bearer ' : p.prefixo) + p.token
    const resp = UrlFetchApp.fetch(p.url + sep + 'page=' + pagina + '&limit=100', { headers: headers, muteHttpExceptions: true })
    const code = resp.getResponseCode()
    if (code >= 300) throw new Error('HTTP ' + code + ': ' + resp.getContentText().slice(0, 200))
    const body = JSON.parse(resp.getContentText())
    const lista = Array.isArray(body) ? body
      : body.connections || body.data || body.items || body.results || body.instances || []
    lista.forEach(function (c) { todas.push(normalizar_(c)) })
    const pag = body.pagination || body.meta || {}
    const temMais = pag.has_more === true || (pag.total_pages && pagina < pag.total_pages) ||
      (pag.last_page && pagina < pag.last_page)
    if (!temMais || !lista.length) break
  }
  return todas
}

/**
 * Leona via Servidor MCP (JSON-RPC sobre HTTP): chama a ferramenta "list_connections".
 * Resposta da ferramenta: { connections: [...], pagination: { has_more } }
 */
function buscarConexoesMcp_(p) {
  const sessao = { id: null, seq: 1 }
  mcpChamar_(p, sessao, 'initialize', {
    protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'monitor-contingencia', version: '1.0' },
  })
  mcpChamar_(p, sessao, 'notifications/initialized', null, true)

  const todas = []
  for (let pagina = 1; pagina <= 30; pagina++) {
    const r = mcpChamar_(p, sessao, 'tools/call', {
      name: 'list_connections', arguments: { page: pagina, limit: 100, skip_total_count: true },
    })
    if (r.isError) throw new Error('list_connections: ' + textoDoResultado_(r).slice(0, 200))
    const body = r.structuredContent || JSON.parse(textoDoResultado_(r))
    const lista = body.connections || body.data || []
    lista.forEach(function (c) { todas.push(normalizar_(c)) })
    if (!(body.pagination && body.pagination.has_more) || !lista.length) break
  }
  return todas
}

function textoDoResultado_(r) {
  return (r.content || []).filter(function (c) { return c.type === 'text' }).map(function (c) { return c.text }).join('')
}

/** Envia uma mensagem JSON-RPC ao servidor MCP. Aceita resposta em JSON ou em SSE (text/event-stream). */
function mcpChamar_(p, sessao, metodo, params, notificacao) {
  const msg = { jsonrpc: '2.0', method: metodo }
  if (params) msg.params = params
  if (!notificacao) msg.id = sessao.seq++
  const headers = { Authorization: 'Bearer ' + p.token, Accept: 'application/json, text/event-stream' }
  if (sessao.id) headers['Mcp-Session-Id'] = sessao.id
  const resp = UrlFetchApp.fetch(p.url, {
    method: 'post', contentType: 'application/json', headers: headers, payload: JSON.stringify(msg), muteHttpExceptions: true,
  })
  const code = resp.getResponseCode()
  const h = resp.getHeaders()
  const sid = h['Mcp-Session-Id'] || h['mcp-session-id']
  if (sid) sessao.id = sid
  if (code === 401) throw new Error('Token da Leona inválido ou expirado (401)')
  if (code >= 300) throw new Error('HTTP ' + code + ': ' + resp.getContentText().slice(0, 200))
  if (notificacao) return null

  const texto = resp.getContentText()
  let json = null
  if (/^\s*[{[]/.test(texto)) {
    json = JSON.parse(texto)
  } else { // SSE: linhas "data: {...}"
    texto.split('\n').forEach(function (linha) {
      if (linha.indexOf('data:') !== 0) return
      try {
        const j = JSON.parse(linha.slice(5).trim())
        if (j.id === msg.id) json = j
      } catch (e) { /* linha parcial */ }
    })
  }
  if (!json) throw new Error('Resposta vazia do servidor MCP')
  if (json.error) throw new Error('MCP ' + json.error.code + ': ' + json.error.message)
  return json.result
}

/**
 * Converte uma conexão (qualquer formato comum) para o formato interno.
 * Formato da Leona: { id, name, phone_number, status: 'connected'|'disconnected'|'connecting'...,
 *                     active, scheduled_for_deletion, default_flows: { welcome_flow: { name } } }
 */
function normalizar_(c) {
  const numero = String(c.phone_number || c.number || c.phone || c.wid || c.jid || c.owner || '').replace(/\D/g, '')
  const statusBruto = String(c.status || c.state || c.connection_status || c.connectionStatus || '').toLowerCase()
  let conectado
  if (typeof c.connected === 'boolean') conectado = c.connected
  else if (typeof c.is_connected === 'boolean') conectado = c.is_connected
  else conectado = ['connected', 'open', 'online', 'conectado', 'ready', 'authenticated'].indexOf(statusBruto) >= 0
  const fluxo = c.default_flows && c.default_flows.welcome_flow
  return {
    id: String(c.id || c.instance || c.instance_id || c.name || numero),
    numero: numero,
    nome: c.name || c.instanceName || c.profileName || '',
    conectado: conectado,
    statusBruto: statusBruto || (conectado ? 'connected' : 'disconnected'),
    oferta: fluxo && fluxo.name ? fluxo.name : '',
    ativa: c.active !== false && c.scheduled_for_deletion !== true,
  }
}

// =====================================================================
//  ALERTAS
// =====================================================================

function montarMensagem_(a) {
  const c = a.c
  const hora = Utilities.formatDate(new Date(), CONFIG.FUSO, 'dd/MM HH:mm')
  const linhas = []
  if (a.tipo === 'queda') linhas.push('🟣 *CHIP DESCONECTADO NA LEONA*')
  if (a.tipo === 'sumiu') linhas.push('🔴 *CONEXÃO SUMIU DA PLATAFORMA*')
  if (a.tipo === 'volta') linhas.push('🟣 *CHIP RECONECTADO*')
  linhas.push('📱 ' + formatarNumero_(c.numero) + (c.nome ? ' — ' + c.nome : ''))
  linhas.push('🔌 ' + c.plataforma + (a.status && a.status !== 'disconnected' ? ' (status: ' + a.status + ')' : ''))
  if (c.oferta) linhas.push('🎯 ' + c.oferta)
  linhas.push('🕒 ' + hora)
  if (a.tipo === 'queda') linhas.push('', 'Verifique se é só reconectar o QR ou se foi banido.')
  return linhas.join('\n')
}

function formatarNumero_(n) {
  n = String(n || '')
  if (n.length === 13) return '+' + n.slice(0, 2) + ' (' + n.slice(2, 4) + ') ' + n.slice(4, 9) + '-' + n.slice(9)
  if (n.length === 12) return '+' + n.slice(0, 2) + ' (' + n.slice(2, 4) + ') ' + n.slice(4, 8) + '-' + n.slice(8)
  return n
}

function enviarWhatsApp_(texto) {
  if (CONFIG.TELEGRAM && CONFIG.TELEGRAM.ativo) return enviarTelegram_(texto)
  const w = CONFIG.WHATSAPP
  if (w.provedor === 'callmebot') {
    const ativos = (w.destinatarios || []).filter(function (d) { return d.apikey && d.apikey.indexOf('APIKEY_') !== 0 })
    if (!ativos.length) throw new Error('CallMeBot: nenhum destinatário com apikey configurada')
    const erros = []
    ativos.forEach(function (d) {
      const url = 'https://api.callmebot.com/whatsapp.php?phone=' + encodeURIComponent(d.telefone) +
        '&text=' + encodeURIComponent(texto) + '&apikey=' + encodeURIComponent(d.apikey)
      const r = UrlFetchApp.fetch(url, { muteHttpExceptions: true })
      // o CallMeBot costuma responder HTTP 200 mesmo com erro: o motivo vem no texto
      const corpo = r.getContentText().replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().split(d.apikey).join('***')
      console.log('CallMeBot ' + d.telefone + ': HTTP ' + r.getResponseCode() + ' · ' + corpo.slice(0, 300))
      if (r.getResponseCode() >= 300 || /invalid|error|not (registered|activated|allowed)|wrong|blocked|limit|incorrect|denied/i.test(corpo)) {
        erros.push(d.telefone + ': ' + (corpo.slice(0, 200) || 'HTTP ' + r.getResponseCode()))
      }
    })
    if (erros.length) throw new Error('CallMeBot: ' + erros.join('; '))
    return
  }
  const base = String(w.url || '').replace(/\/$/, '')
  let url, headers = { 'Content-Type': 'application/json' }, body
  switch (w.provedor) {
    case 'uazapi':
      url = base + '/send/text'
      headers.token = w.token
      body = { number: w.grupo, text: texto }
      break
    case 'evolution':
      url = base + '/message/sendText/' + encodeURIComponent(w.instancia)
      headers.apikey = w.token
      body = { number: w.grupo, text: texto }
      break
    case 'zapi':
      url = 'https://api.z-api.io/instances/' + w.instancia + '/token/' + w.token + '/send-text'
      if (w.clientToken) headers['Client-Token'] = w.clientToken
      body = { phone: w.grupo, message: texto }
      break
    default: // generico
      url = w.url
      if (w.token) headers.Authorization = 'Bearer ' + w.token
      body = { group: w.grupo, number: w.grupo, text: texto }
  }
  const resp = UrlFetchApp.fetch(url, { method: 'post', headers: headers, payload: JSON.stringify(body), muteHttpExceptions: true })
  if (resp.getResponseCode() >= 300) throw new Error('WhatsApp HTTP ' + resp.getResponseCode() + ': ' + resp.getContentText().slice(0, 200))
}

function enviarTelegram_(texto) {
  const t = CONFIG.TELEGRAM
  if (!t.botToken || t.botToken.indexOf('COLE_AQUI') === 0) throw new Error('Telegram: token do bot não configurado')
  const props = PropertiesService.getScriptProperties()
  let chat = t.chatId || props.getProperty('telegram_chat_id')
  if (!chat) throw new Error('Telegram: grupo ainda não identificado — rode descobrirGrupoTelegram')
  // *negrito* → <b>negrito</b> (HTML não quebra com _ ou - nos nomes das ofertas)
  const html = String(texto).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/\*([^*\n]+)\*/g, '<b>$1</b>')
  for (let tentativa = 0; tentativa < 2; tentativa++) {
    const r = UrlFetchApp.fetch('https://api.telegram.org/bot' + t.botToken + '/sendMessage', {
      method: 'post', contentType: 'application/json', muteHttpExceptions: true,
      payload: JSON.stringify({ chat_id: chat, text: html, parse_mode: 'HTML', disable_web_page_preview: true }),
    })
    const j = JSON.parse(r.getContentText() || '{}')
    if (j.ok) return
    // grupo virou "supergrupo": o Telegram informa o novo ID
    if (j.parameters && j.parameters.migrate_to_chat_id && !t.chatId) {
      chat = String(j.parameters.migrate_to_chat_id)
      props.setProperty('telegram_chat_id', chat)
      continue
    }
    throw new Error('Telegram: ' + (j.description || 'HTTP ' + r.getResponseCode()))
  }
}

/** Opcional: move o chip para "Desconectados" no app (o histórico registra como "Sistema"). */
function marcarNoApp_(c) {
  const s = CONFIG.SUPABASE
  if (!s.url || !s.serviceRoleKey || !c.numero) return
  const url = s.url.replace(/\/$/, '') + '/rest/v1/chips?status=eq.ativo&number=like.*' + c.numero.slice(-10)
  UrlFetchApp.fetch(url, {
    method: 'patch',
    headers: { apikey: s.serviceRoleKey, Authorization: 'Bearer ' + s.serviceRoleKey, 'Content-Type': 'application/json', Prefer: 'return=minimal' },
    payload: JSON.stringify({ status: 'desconectado' }),
    muteHttpExceptions: true,
  })
}

// =====================================================================
//  ESTADO E ERROS
// =====================================================================

// Uma propriedade por número ("n:Plataforma|5547..."): cada valor tem limite de ~9 KB,
// então um JSON único estouraria com muitas conexões.
const PREFIXO_ = 'n:'

function lerEstado_() {
  const todas = PropertiesService.getScriptProperties().getProperties()
  const estado = {}
  Object.keys(todas).forEach(function (k) {
    if (k.indexOf(PREFIXO_) === 0) estado[k.slice(PREFIXO_.length)] = JSON.parse(todas[k])
  })
  return estado
}

function gravarEstado_(estado) {
  const props = PropertiesService.getScriptProperties()
  const novos = {}
  Object.keys(estado).forEach(function (k) {
    const s = estado[k]
    novos[PREFIXO_ + k] = JSON.stringify({ conectado: s.conectado, nome: (s.nome || '').slice(0, 60), numero: s.numero,
      oferta: (s.oferta || '').slice(0, 80), plataforma: s.plataforma, seguidas: s.seguidas, alertado: s.alertado,
      desde: s.desde, eraConectado: s.eraConectado })
  })
  // remove números que saíram
  Object.keys(props.getProperties()).forEach(function (k) {
    if (k.indexOf(PREFIXO_) === 0 && !(k in novos)) props.deleteProperty(k)
  })
  props.setProperties(novos, false)
}

function registrarFalha_(plataforma, erro, silencioso) {
  const props = PropertiesService.getScriptProperties()
  const chave = 'falhas_' + plataforma
  const n = Number(props.getProperty(chave) || 0) + 1
  props.setProperty(chave, String(n))
  console.error(plataforma + ': ' + erro.message)
  if (!silencioso && CONFIG.AVISAR_ERRO_APOS > 0 && n === CONFIG.AVISAR_ERRO_APOS) {
    try {
      enviarWhatsApp_('⚠️ *Monitor sem acesso à ' + plataforma + '* há ' + n + ' checagens seguidas.\nErro: ' + erro.message.slice(0, 150) +
        '\nAs quedas dessa plataforma NÃO estão sendo detectadas até isso voltar.')
    } catch (e) { /* sem canal */ }
  }
}

function registrarSucesso_(plataforma) {
  const props = PropertiesService.getScriptProperties()
  const chave = 'falhas_' + plataforma
  const n = Number(props.getProperty(chave) || 0)
  if (n >= CONFIG.AVISAR_ERRO_APOS && CONFIG.AVISAR_ERRO_APOS > 0) {
    try { enviarWhatsApp_('✅ Monitor voltou a acessar a ' + plataforma + '.') } catch (e) { /* */ }
  }
  if (n) props.deleteProperty(chave)
}

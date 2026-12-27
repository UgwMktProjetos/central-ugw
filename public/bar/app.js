{
  const { api, ler, gravar, uuid, diaLocal } = window.Bar
  const $ = (s) => document.querySelector(s)
  const h = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
  const hora = (t) => new Date(t).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
  const minutos = (t) => Math.max(0, Math.floor((Date.now() - new Date(t)) / 6e4))
  const haQuanto = (m) => m < 1 ? 'agora' : m < 60 ? `há ${m} min` : `há ${Math.floor(m / 60)} h ${m % 60} min`
  const AREA = { praia: 'Praia', piscina: 'Piscina', condominio: 'Condomínio' }
  const STATUS = { novo: 'Recebido', preparo: 'Em preparo', caminho: 'A caminho', entregue: 'Entregue', cancelado: 'Cancelado' }
  const ANDA = { novo: ['preparo', 'Aceitar e preparar'], preparo: ['caminho', 'Saiu para entrega'], caminho: ['entregue', 'Entregue'] }
  const VOLTA = { preparo: 'novo', caminho: 'preparo' }
  const CENA = `<svg class="cena" viewBox="0 0 800 360" preserveAspectRatio="none" aria-hidden="true">
    <path d="M0 262q50-20 100 0t100 0 100 0 100 0 100 0 100 0 100 0 100 0V360H0z" fill="#07547d"/>
    <path d="M0 296q50-20 100 0t100 0 100 0 100 0 100 0 100 0 100 0 100 0V360H0z" fill="#054666"/>
    </svg><svg class="cena sol" viewBox="520 40 290 320" preserveAspectRatio="xMaxYMax meet" aria-hidden="true"><g transform="translate(672 78) rotate(10)"><path d="M-4 0h8v262h-8z" fill="#f4e3bd"/><path d="M0 0h4v262H0z" fill="#d9c08a"/>
    <path d="M-120 82C-116 20-62-14 0-14S116 20 120 82q-20-16-40 0-20-16-40 0-20-16-40 0-20-16-40 0-20-16-40 0-20-16-40 0z" fill="#ffc928"/>
    <path d="M-80 82C-76 30-40-8 0-14c-22 10-38 46-40 96q-20-16-40 0zM0 82V-14c22 10 38 46 40 96q-20-16-40 0zM80 82C78 30 50-2 0-14c62 0 116 34 120 96q-20-16-40 0z" fill="#e23d27"/><circle cy="-17" r="7" fill="#f4e3bd"/></g></svg>`

  let lado = location.hash === '#equipe' ? 'equipe' : 'morador'
  let dados = null, assinatura = '', vez = 0, timer = 0, ocupado = false
  let abaEq = 'pedidos', filtro = 'todas', dia = diaLocal(), doDia = null
  let area = ler('bar.area'), chave = ler('bar.chave') || uuid()
  gravar('bar.chave', chave)
  // o QR code do bar já traz o código (?c=...), então o morador não precisa digitar
  const doLink = new URLSearchParams(location.search).get('c')
  if (doLink) gravar('bar.codigo', doLink)
  const onde = (p) => `Torre ${h(p.torre)}, apto ${h(p.apto)}`

  // ───── avisos ─────
  let tToast = 0
  const avisa = (m) => { $('#toast').textContent = m; clearTimeout(tToast); tToast = setTimeout(() => { $('#toast').textContent = '' }, 4500) }
  let audio = null, ultimoToque = 0
  const ligaSom = () => { try { audio ||= new (window.AudioContext || window.webkitAudioContext)(); audio.resume() } catch {} }
  const toca = () => {
    if (audio?.state !== 'running') return
    ultimoToque = Date.now()
    ;[880, 1175, 880, 1175].forEach((f, i) => {
      const o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime + i * 0.2
      o.frequency.value = f; g.gain.setValueAtTime(0.35, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.18)
      o.connect(g).connect(audio.destination); o.start(t); o.stop(t + 0.19)
    })
  }
  // mantém a tela do balcão acesa
  const acende = () => { if (lado === 'equipe' && document.visibilityState === 'visible') navigator.wakeLock?.request('screen').catch(() => {}) }

  // ───── busca periódica ─────
  const logado = () => lado === 'equipe' ? api.temEquipe() : api.temMorador()
  async function atualiza(forca) {
    clearTimeout(timer)
    const minha = ++vez
    if (!logado()) return pinta()
    try {
      const novo = await (lado === 'equipe' ? api.painel() : api.inicio())
      if (minha !== vez) return
      $('#rede').hidden = true
      const ass = JSON.stringify(novo)
      if (lado === 'equipe') {
        const antes = dados && new Set(dados.pedidos.map((p) => p.id)), novos = novo.pedidos.filter((p) => p.status === 'novo')
        // toca quando chega pedido e repete a cada 15 s enquanto ninguém aceitar
        if (novos.some((p) => antes && !antes.has(p.id)) || (novos.length && Date.now() - ultimoToque > 15000)) toca()
        document.title = novos.length ? `(${novos.length}) Pedidos novos` : 'Bar: equipe'
      } else {
        document.title = novo.config.nome
        for (const p of novo.pedidos) {
          const v = dados?.pedidos.find((x) => x.id === p.id)
          if (v && v.status !== p.status) avisa(`Pedido ${p.numero}: ${STATUS[p.status].toLowerCase()}`)
        }
      }
      dados = novo
      if (lado === 'equipe' && abaEq === 'dia') buscaDia()
      if (forca || ass !== assinatura || lado === 'equipe') { assinatura = ass; pinta() }
    } catch (e) {
      if (minha !== vez) return
      if (e.codigo === 'BAR01' || e.codigo === 'BAR02') {
        lado === 'equipe' ? api.sairEquipe() : api.sairMorador()
        dados = null; pinta(); avisa(e.message)
        return
      }
      $('#rede').hidden = false
      if (!dados) $('#app').innerHTML = '<p class="espera">Não consegui abrir o bar. Tentando de novo…</p>'
    }
    timer = setTimeout(atualiza, lado === 'equipe' ? 4000 : 7000)
  }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { atualiza(); acende() } })
  addEventListener('storage', (e) => { if (e.key === 'bar.demo2') atualiza() })

  async function faz(f, ok) {
    if (ocupado) return false
    ocupado = true
    try { await f(); if (ok) avisa(ok); return true } catch (e) { avisa(e.message); return false } finally { ocupado = false; atualiza(true) }
  }

  // ───── telas ─────
  let ultimaTela = ''
  function pinta() {
    $('#faixa').hidden = !api.demo
    document.querySelectorAll('#faixa button').forEach((b) => b.setAttribute('aria-pressed', b.dataset.v === lado))
    const tela = !logado() ? 'entrar-' + lado : lado
    // a tela de entrada não se redesenha: apagaria o que a pessoa digitou
    if (!logado()) { if (tela !== ultimaTela) $('#app').innerHTML = lado === 'equipe' ? entradaEquipe() : entradaMorador() }
    else if (dados) {
      if (lado === 'equipe') {
        if (ultimaTela !== tela) $('#app').innerHTML = '<div id="eq-topo"></div><main id="eq" class="lado miolo"></main>'
        poe('#eq-topo', topoEquipe())
        // Ajustes tem campos abertos: só desenha ao entrar na aba
        if (abaEq !== 'ajustes' || !$('#f-ajustes')) poe('#eq', { pedidos: quadro, dia: porApto, ajustes }[abaEq]())
      } else {
        if (ultimaTela !== tela) $('#app').innerHTML = `<div id="topo"></div><div class="onde lado"><form id="f-pedir"><fieldset><legend>Onde você está?</legend><div class="areas" id="areas"></div></fieldset>
          <label>Como achar você<input id="ponto" required maxlength="60" autocomplete="off" placeholder="Ex.: guarda-sol 14, mesa 3" value="${h(ler('bar.ponto'))}"></label>
          <label>O que você quer?<textarea id="pedido" required minlength="2" maxlength="500" rows="3" placeholder="Ex.: 2 águas de coco e uma batata frita">${h(ler('bar.pedido'))}</textarea></label>
          <p class="erro" role="alert"></p><button class="p">Enviar pedido</button></form></div><main id="mo" class="lado miolo"></main>`
        poe('#topo', `<header class="topo lado">${CENA}<div class="quem"><span>${h(dados.eu.nome)} · ${onde(dados.eu)}</span><button data-a="sair">Sair</button></div><h1>${h(dados.config.nome)}</h1><p class="aviso">${h(dados.config.aviso)}</p></header>`)
        poe('#areas', Object.keys(AREA).map((a) => { const ab = dados.config[a + '_aberta']; return `<button type="button" data-a="area" data-v="${a}" aria-pressed="${area === a}" ${ab ? '' : 'disabled'}>${AREA[a]}${ab ? '' : '<small>Fechado agora</small>'}</button>` }).join(''))
        poe('#mo', `<h2 class="cat">Meus pedidos</h2>${meusPedidos()}`)
      }
    }
    if (logado() && !dados) return
    ultimaTela = tela
  }
  // só mexe na página se algo mudou, e devolve o foco ao mesmo botão
  function poe(sel, html) {
    const el = $(sel)
    if (el._h === html) return
    const f = el.contains(document.activeElement) ? document.activeElement : null
    const alvo = f && (f.id ? '#' + f.id : f.dataset.a ? `[data-a="${f.dataset.a}"]${f.dataset.v ? `[data-v="${CSS.escape(f.dataset.v)}"]` : ''}` : '')
    el._h = html; el.innerHTML = html
    if (alvo) el.querySelector(alvo)?.focus({ preventScroll: true })
  }
  const entradaMorador = () => { const falta = !api.demo && !ler('bar.codigo'); return `<div class="entrada">${CENA}<div><h1>Peça sem sair do lugar</h1><p>Preencha uma vez só. O bar usa esses dados para achar você.</p></div>
    <form class="cartao" id="f-entrar"><label>Seu nome<input id="c-nome" required minlength="2" maxlength="60" autocomplete="name"></label>
    <div class="par"><label>Torre<input id="c-torre" required maxlength="20" autocomplete="off"></label><label>Apartamento<input id="c-apto" required maxlength="10" autocomplete="off"></label></div>
    <label>Celular com DDD<input id="c-tel" type="tel" required maxlength="25" autocomplete="tel"></label>
    <label id="l-cod" ${falta ? '' : 'hidden'}>Código do condomínio <span class="dica">(está no cartaz do bar)</span><input id="c-cod" ${falta ? 'required' : ''} maxlength="20" autocomplete="off" autocapitalize="characters" value="${h(ler('bar.codigo'))}"></label>
    <p class="erro" role="alert"></p><button class="p">Continuar</button></form>${api.demo ? '' : '<button data-a="lado" data-v="equipe">Sou da equipe do bar</button>'}</div>` }
  const entradaEquipe = () => `<div class="entrada">${CENA}<h1>Equipe do bar</h1><form class="cartao" id="f-equipe">
    <label>E-mail<input id="e-mail" type="email" required autocomplete="username"></label><label>Senha<input id="e-senha" type="password" required autocomplete="current-password"></label>
    <p class="erro" role="alert"></p><button class="p">Entrar</button></form><button data-a="lado" data-v="morador">Sou morador</button></div>`

  function meusPedidos() {
    if (!dados.pedidos.length) return '<p class="vazio">Você ainda não fez nenhum pedido.</p>'
    const ord = ['novo', 'preparo', 'caminho', 'entregue']
    return `<div class="meus">${dados.pedidos.map((p) => { const n = ord.indexOf(p.status); return `<article class="ped"><header><h3>Pedido ${p.numero}</h3><span class="dica">${new Date(p.criado_em).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })}, ${hora(p.criado_em)}</span></header>
      ${p.status === 'cancelado' ? `<p class="erro">Cancelado${p.motivo ? `: ${h(p.motivo)}` : ''}</p>` : `<div class="passos">${ord.map((s, i) => `<span class="${i === n && n < 3 ? 'agora' : i <= n ? 'ok' : ''}">${STATUS[s]}</span>`).join('')}</div>`}
      <p class="texto">${h(p.pedido)}</p><p class="dica">${AREA[p.area]}, ${h(p.ponto)}</p>
      ${p.status === 'novo' ? `<button class="s" data-a="desistir" data-v="${p.id}">Cancelar pedido</button>` : ''}</article>` }).join('')}</div>`
  }

  const chaveia = (a, txt) => `<button class="chave" role="switch" data-a="abre" data-v="${a}" aria-checked="${dados.config[a]}"><i></i>${txt}</button>`
  function topoEquipe() {
    const c = dados.config, n = dados.pedidos.filter((p) => p.status === 'novo').length
    return `<header class="eq-topo lado"><div class="linha"><h1>${h(c.nome)}</h1><div class="chaves">${chaveia('praia_aberta', 'Praia ' + (c.praia_aberta ? 'aberta' : 'fechada'))}${chaveia('piscina_aberta', 'Piscina ' + (c.piscina_aberta ? 'aberta' : 'fechada'))}${chaveia('condominio_aberta', 'Condomínio ' + (c.condominio_aberta ? 'aberto' : 'fechado'))}
      <button class="chave" data-a="som">${audio?.state === 'running' ? 'Testar som' : 'Ligar som dos pedidos'}</button></div></div>
      <nav class="abas">${[['pedidos', 'Pedidos'], ['dia', 'Por apartamento'], ['ajustes', 'Ajustes']].map(([k, t]) => `<button data-a="abaeq" data-v="${k}" aria-pressed="${abaEq === k}">${t} ${k === 'pedidos' && n ? `<span class="bola">${n}</span>` : ''}</button>`).join('')}</nav></header>`
  }
  function quadro() {
    const ps = dados.pedidos.filter((p) => filtro === 'todas' || p.area === filtro)
    const conta = (a) => dados.pedidos.filter((p) => a === 'todas' || p.area === a).length
    return `<div class="filtro">${[['todas', 'Todos'], ...Object.entries(AREA)].map(([k, t]) => `<button class="s" data-a="filtro" data-v="${k}" aria-pressed="${filtro === k}">${t} (${conta(k)})</button>`).join('')}</div>
    <div class="quadro">${[['novo', 'Novos'], ['preparo', 'Em preparo'], ['caminho', 'A caminho']].map(([s, t]) => {
      const l = ps.filter((p) => p.status === s)
      return `<section class="${s}"><h2>${t} <span>${l.length}</span></h2><div>${l.map(cartao).join('') || '<p class="nada">Nenhum pedido aqui.</p>'}</div></section>`
    }).join('')}</div>`
  }
  function cartao(p) {
    const m = minutos(p.criado_em)
    return `<article class="ped"><header><h3>Pedido ${p.numero}</h3><span class="tempo ${m >= 20 ? 'tarde' : ''}">${haQuanto(m)}</span></header>
      <div class="local"><em class="${p.area}">${AREA[p.area]}</em> ${h(p.ponto)}</div><p class="texto">${h(p.pedido)}</p>
      <p><b>${onde(p)}</b><br>${h(p.nome)} · <a class="l" href="tel:${h(p.telefone.replace(/[^\d+]/g, ''))}">${h(p.telefone)}</a></p>
      <div class="acoes"><button class="p" data-a="anda" data-v="${p.id}">${ANDA[p.status][1]}</button>${VOLTA[p.status] ? `<button class="s" data-a="volta" data-v="${p.id}">Voltar</button>` : ''}<button class="s" data-a="cancela" data-v="${p.id}">Cancelar</button></div></article>`
  }
  function porApto() {
    const cab = `<div class="cab"><div><h2>Pedidos por apartamento</h2><p class="dica">Para conferir na hora de acertar com o morador.</p></div><label>Dia <input type="date" id="dia" value="${dia}" max="${diaLocal()}"></label></div>`
    if (!doDia) return cab + '<p class="vazio">Carregando…</p>'
    if (!doDia.length) return cab + '<p class="vazio">Nenhum pedido neste dia.</p>'
    const g = new Map()
    for (const p of [...doDia].reverse()) { const k = (p.torre + '|' + p.apto).toUpperCase(); g.set(k, [...(g.get(k) || []), p]) }
    return cab + `<div class="meus">${[...g].sort((a, b) => a[0].localeCompare(b[0], 'pt-BR', { numeric: true })).map(([, ps]) => `<article class="ped"><h3>${onde(ps[0])}</h3>${ps.map((p) => `<div class="${p.status === 'cancelado' ? 'off' : ''}"><p class="texto">${h(p.pedido)}</p><p class="dica">Pedido ${p.numero}, ${hora(p.criado_em)} · ${h(p.nome)} · ${AREA[p.area]} · ${STATUS[p.status]}${p.motivo ? ` (${h(p.motivo)})` : ''}</p></div>`).join('')}</article>`).join('')}</div>`
  }
  async function buscaDia() {
    const d = dia
    try { const r = await api.dia(d); if (d === dia) { doDia = r; if (abaEq === 'dia') pinta() } } catch (e) { avisa(e.message) }
  }
  const ajustes = () => { const c = dados.config; return `<form class="ajustes" id="f-ajustes"><label>Nome do bar<input id="a-nome" required maxlength="60" value="${h(c.nome)}"></label>
    <label>Código do condomínio<input id="a-cod" required minlength="4" maxlength="20" value="${h(c.codigo)}"><span class="dica">Coloque no cartaz do bar. Trocar o código não tira quem já entrou.</span></label>${api.demo ? '' : `<label>Link para o QR code do cartaz<input id="a-link" readonly value="${h(location.origin + location.pathname + '?c=' + encodeURIComponent(c.codigo))}"><span class="dica">Já leva o código junto: o morador não precisa digitar.</span></label>`}
    <label>Recado no topo do app<input id="a-aviso" maxlength="200" value="${h(c.aviso)}"></label>
    <button class="p">Salvar ajustes</button></form><p class="cat">${api.demo ? '<button class="s" data-a="reinicia">Recomeçar a demonstração</button>' : '<button class="s" data-a="sair">Sair deste aparelho</button>'}</p>` }

  // ───── janelas ─────
  const dlg = $('#dlg')
  const abre = (html) => { dlg.innerHTML = html; if (!dlg.open) dlg.showModal() }
  const pergunta = (titulo, texto, botao, corpo, acao) => {
    abre(`<form id="f-sim"><h2 id="dlg-t">${titulo}</h2>${texto ? `<p>${texto}</p>` : ''}${corpo}<div class="fim"><button type="button" class="s" data-a="fecha">Voltar</button><button class="p">${botao}</button></div></form>`)
    dlg._sim = acao
  }
  const pedidoDe = (id) => dados.pedidos.find((p) => p.id === id)

  const acoes = {
    lado: (v) => { if (v === lado) return; lado = v; dados = null; $('#toast').textContent = ''; ultimaTela = ''; assinatura = ''; document.title = 'Bar do condomínio'; try { history.replaceState(null, '', v === 'equipe' ? '#equipe' : location.pathname + location.search) } catch {} ; atualiza(true); acende() },
    area: (v) => { area = v; gravar('bar.area', v); pinta() },
    fecha: () => dlg.close(),
    desistir: (v) => pergunta('Cancelar este pedido?', 'O bar ainda não começou a preparar.', 'Cancelar pedido', '', () => faz(() => api.desistir(v), 'Pedido cancelado')),
    sair: () => pergunta('Sair do app?', lado === 'equipe' ? 'Este aparelho para de receber os pedidos.' : 'Você vai precisar preencher seus dados de novo. Seus pedidos anteriores não aparecem mais neste aparelho.', 'Sair', '', () => { lado === 'equipe' ? api.sairEquipe() : api.sairMorador(); dados = null; atualiza(true) }),
    som: () => { ligaSom(); setTimeout(() => { toca(); pinta() }, 120) },
    abaeq: (v) => { abaEq = v; if (v === 'dia') { doDia = null; buscaDia() } pinta(); scrollTo(0, 0) },
    filtro: (v) => { filtro = v; pinta() },
    abre: (v) => faz(() => api.salvarConfig({ [v]: !dados.config[v] })),
    anda: (v) => { const p = pedidoDe(v), [para] = ANDA[p.status]; faz(() => api.mudar(v, p.status, para), `Pedido ${p.numero}: ${STATUS[para].toLowerCase()}`) },
    volta: (v) => { const p = pedidoDe(v); faz(() => api.mudar(v, p.status, VOLTA[p.status])) },
    cancela: (v) => { const p = pedidoDe(v); pergunta(`Cancelar o pedido ${p.numero}?`, 'O morador vê o motivo no app.', 'Cancelar pedido', '<label>Motivo<input id="motivo" required maxlength="200" placeholder="Ex.: acabou o coco"></label>', () => { const m = $('#motivo').value; faz(() => api.mudar(v, p.status, 'cancelado', m), 'Pedido cancelado') }) },
    reinicia: () => { api.reiniciar(); abaEq = 'pedidos'; atualiza(true) },
  }
  document.addEventListener('click', (e) => {
    if (lado === 'equipe' && !audio) ligaSom() // o navegador só libera som depois de um toque
    const b = e.target.closest('[data-a]')
    if (b && !b.disabled) acoes[b.dataset.a](b.dataset.v)
  })
  document.addEventListener('input', (e) => {
    const { id, value } = e.target
    if (id === 'ponto' || id === 'pedido') gravar('bar.' + id, value)
  })
  document.addEventListener('change', (e) => { if (e.target.id === 'dia' && e.target.value) { dia = e.target.value; doDia = null; pinta(); buscaDia() } })

  const envios = {
    'f-sim': () => { const f = dlg._sim; f(); dlg.close() },
    'f-entrar': async () => {
      const codigo = $('#c-cod').value.trim(), torre = $('#c-torre').value.trim().replace(/^torre\s+/i, ''), apto = $('#c-apto').value.trim().replace(/^(apartamento|apto?)\.?\s*/i, '')
      if ($('#c-tel').value.replace(/\D/g, '').length < 10) throw new Error('Preencha o celular com DDD.')
      try { await api.cadastrar({ codigo, nome: $('#c-nome').value.trim(), torre, apto, telefone: $('#c-tel').value.trim() }) }
      catch (e) { if (e.codigo === 'BAR03') { gravar('bar.codigo', null); $('#l-cod').hidden = false; $('#c-cod').required = true } throw e }
      atualiza(true)
    },
    'f-equipe': async () => { await api.entrar($('#e-mail').value.trim(), $('#e-senha').value); atualiza(true); acende() },
    'f-pedir': async () => {
      if (!area || !dados.config[area + '_aberta']) throw new Error('Escolha onde você está.')
      const p = await api.pedir({ chave, area, ponto: $('#ponto').value.trim(), pedido: $('#pedido').value.trim() })
      chave = uuid(); gravar('bar.chave', chave); gravar('bar.pedido', null); $('#pedido').value = ''
      avisa(`Pedido ${p.numero} enviado para o bar`); await atualiza(true); $('#mo').scrollIntoView({ block: 'start' })
    },
    'f-ajustes': async () => { await api.salvarConfig({ nome: $('#a-nome').value.trim(), codigo: $('#a-cod').value.trim(), aviso: $('#a-aviso').value.trim() }); avisa('Ajustes salvos'); atualiza(true) },
  }
  document.addEventListener('submit', async (e) => {
    e.preventDefault()
    const f = e.target, er = f.querySelector('.erro'), b = f.querySelector('.p')
    if (b?.disabled) return
    if (er) er.textContent = ''
    if (b) b.disabled = true
    try { await envios[f.id](f) } catch (x) { er ? er.textContent = x.message : avisa(x.message) } finally { if (b) b.disabled = false }
  })
  atualiza(true); acende()
}

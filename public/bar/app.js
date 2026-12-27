{
  const { api, ler, gravar, uuid, diaLocal } = window.Bar
  const $ = (s) => document.querySelector(s)
  const h = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
  const reais = (c) => (c / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
  const hora = (t) => new Date(t).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
  const minutos = (t) => Math.max(0, Math.floor((Date.now() - new Date(t)) / 6e4))
  const haQuanto = (m) => m < 1 ? 'agora' : m < 60 ? `há ${m} min` : `há ${Math.floor(m / 60)} h ${m % 60} min`
  const AREA = { praia: 'Praia', piscina: 'Piscina' }
  const PAGA = { pix: 'Pix', cartao: 'Cartão', dinheiro: 'Dinheiro', conta: 'Conta da unidade' }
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
  let aba = 'cardapio', abaEq = 'pedidos', filtro = 'todas', dia = diaLocal(), doDia = null
  let area = ler('bar.area'), ponto = ler('bar.ponto') || '', carrinho = ler('bar.carrinho') || {}
  let chave = ler('bar.chave') || uuid(), obs = '', paga = ler('bar.paga') || 'pix'
  gravar('bar.chave', chave)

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
  addEventListener('storage', (e) => { if (e.key === 'bar.demo') atualiza() })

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
        if (abaEq !== 'ajustes' || !$('#f-ajustes')) poe('#eq', { pedidos: quadro, cardapio: cardapioEquipe, dia: fechamento, ajustes }[abaEq]())
      } else {
        if (ultimaTela !== tela) $('#app').innerHTML = `<div id="topo"></div><div class="onde lado"><form id="f-onde"><div class="areas" id="areas"></div>
          <label>Mesa, guarda-sol ou ponto de referência<input id="ponto" maxlength="60" autocomplete="off" placeholder="Ex.: guarda-sol 14" value="${h(ponto)}"></label></form></div><main id="mo" class="lado miolo"></main><div id="barra"></div>`
        poe('#topo', `<header class="topo lado">${CENA}<div class="quem"><span>${h(dados.eu.nome)} · ${h(dados.eu.unidade)}</span><button data-a="sair">Sair</button></div><h1>${h(dados.config.nome)}</h1><p class="aviso">${h(dados.config.aviso)}</p></header>`)
        poe('#areas', Object.keys(AREA).map((a) => { const ab = dados.config[a + '_aberta']; return `<button type="button" data-a="area" data-v="${a}" aria-pressed="${area === a}" ${ab ? '' : 'disabled'}>${AREA[a]}<small>${ab ? 'Atendendo agora' : 'Fechado agora'}</small></button>` }).join(''))
        const abertos = dados.pedidos.filter((p) => ANDA[p.status]).length
        poe('#mo', `<nav class="abas"><button data-a="aba" data-v="cardapio" aria-pressed="${aba === 'cardapio'}">Cardápio</button><button data-a="aba" data-v="pedidos" aria-pressed="${aba === 'pedidos'}">Meus pedidos ${abertos ? `<span class="bola">${abertos}</span>` : ''}</button></nav>` + (aba === 'cardapio' ? cardapio() : meusPedidos()))
        const n = linhas().reduce((s, l) => s + l.q, 0)
        poe('#barra', n ? `<div class="barra"><button class="p" data-a="carrinho"><span>Ver pedido (${n} ${n === 1 ? 'item' : 'itens'})</span><span>${reais(soma())}</span></button></div>` : '')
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
  const grupos = (itens) => { const g = new Map(); for (const i of itens) g.set(i.categoria, [...(g.get(i.categoria) || []), i]); return [...g] }
  const linhas = () => (dados?.itens || []).filter((i) => i.disponivel && carrinho[i.id] > 0).map((i) => ({ ...i, q: carrinho[i.id] }))
  const soma = () => linhas().reduce((s, l) => s + l.q * l.preco, 0)

  const retrato = () => JSON.stringify(linhas().map((l) => [l.id, l.q, l.preco]))

  const entradaMorador = () => `<div class="entrada">${CENA}<div><h1>Peça sem sair do lugar</h1><p>O bar leva até você na praia ou na piscina.</p></div>
    <form class="cartao" id="f-entrar"><label>Seu nome<input id="c-nome" required minlength="2" maxlength="60" autocomplete="name"></label>
    <label>Torre e apartamento<input id="c-uni" required maxlength="30" placeholder="Ex.: Torre B, 1204"></label>
    <label>Celular <span class="dica">(opcional, para o bar achar você)</span><input id="c-tel" type="tel" maxlength="20" autocomplete="tel"></label>
    <label>Código do condomínio <span class="dica">(está no cartaz do bar)</span><input id="c-cod" required maxlength="20" autocomplete="off" autocapitalize="characters"></label>
    <p class="erro" role="alert"></p><button class="p">Entrar</button></form>${api.demo ? '' : '<button data-a="lado" data-v="equipe">Sou da equipe do bar</button>'}</div>`
  const entradaEquipe = () => `<div class="entrada">${CENA}<h1>Equipe do bar</h1><form class="cartao" id="f-equipe">
    <label>E-mail<input id="e-mail" type="email" required autocomplete="username"></label><label>Senha<input id="e-senha" type="password" required autocomplete="current-password"></label>
    <p class="erro" role="alert"></p><button class="p">Entrar</button></form><button data-a="lado" data-v="morador">Sou morador</button></div>`

  function cardapio() {
    if (!dados.itens.length) return '<p class="vazio">O bar ainda está montando o cardápio.</p>'
    return grupos(dados.itens).map(([c, its]) => `<section class="cat"><h2>${h(c)}</h2><div class="lista">${its.map((i) => {
      const q = carrinho[i.id] || 0
      return `<div class="item ${i.disponivel ? '' : 'off'}"><div><b>${h(i.nome)}</b><span class="dica">${h(i.descricao)}</span><div class="preco">${reais(i.preco)}</div></div>${!i.disponivel ? '<b>Esgotado</b>'
        : `<div class="qtd">${q ? `<button data-a="menos" data-v="${h(i.id)}" aria-label="Tirar um ${h(i.nome)}">−</button><span>${q}</span>` : ''}<button data-a="mais" data-v="${h(i.id)}" aria-label="Pôr um ${h(i.nome)}">+</button></div>`}</div>`
    }).join('')}</div></section>`).join('')
  }
  const itensDe = (p) => `<ul>${p.itens.map((i) => `<li><b>${i.q}×</b><span>${h(i.nome)}</span></li>`).join('')}</ul>`
  function meusPedidos() {
    if (!dados.pedidos.length) return '<p class="vazio">Você ainda não fez nenhum pedido.</p>'
    const ord = ['novo', 'preparo', 'caminho', 'entregue']
    return `<div class="meus">${dados.pedidos.map((p) => { const n = ord.indexOf(p.status); return `<article class="ped"><header><h3>Pedido ${p.numero}</h3><span class="dica">${new Date(p.criado_em).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })}, ${hora(p.criado_em)}</span></header>
      ${p.status === 'cancelado' ? `<p class="erro">Cancelado${p.motivo ? `: ${h(p.motivo)}` : ''}</p>` : `<div class="passos">${ord.map((s, i) => `<span class="${i === n && n < 3 ? 'agora' : i <= n ? 'ok' : ''}">${STATUS[s]}</span>`).join('')}</div>`}
      ${itensDe(p)}<p class="dica">${AREA[p.area]}, ${h(p.ponto)} · ${PAGA[p.pagamento]}</p>${p.obs ? `<p class="dica">Observação: ${h(p.obs)}</p>` : ''}<b>${reais(p.total)}</b>
      ${p.status === 'novo' ? `<button class="s" data-a="desistir" data-v="${p.id}">Cancelar pedido</button>` : ''}</article>` }).join('')}</div>`
  }

  const chaveia = (a, txt) => `<button class="chave" role="switch" data-a="abre" data-v="${a}" aria-checked="${dados.config[a]}"><i></i>${txt}</button>`
  function topoEquipe() {
    const c = dados.config, n = dados.pedidos.filter((p) => p.status === 'novo').length
    return `<header class="eq-topo lado"><div class="linha"><h1>${h(c.nome)}</h1><div class="chaves">${chaveia('praia_aberta', 'Praia ' + (c.praia_aberta ? 'aberta' : 'fechada'))}${chaveia('piscina_aberta', 'Piscina ' + (c.piscina_aberta ? 'aberta' : 'fechada'))}
      <button class="chave" data-a="som">${audio?.state === 'running' ? 'Testar som' : 'Ligar som dos pedidos'}</button></div></div>
      <nav class="abas">${[['pedidos', 'Pedidos'], ['cardapio', 'Cardápio'], ['dia', 'Fechamento'], ['ajustes', 'Ajustes']].map(([k, t]) => `<button data-a="abaeq" data-v="${k}" aria-pressed="${abaEq === k}">${t} ${k === 'pedidos' && n ? `<span class="bola">${n}</span>` : ''}</button>`).join('')}</nav></header>`
  }
  function quadro() {
    const ps = dados.pedidos.filter((p) => filtro === 'todas' || p.area === filtro)
    const conta = (a) => dados.pedidos.filter((p) => a === 'todas' || p.area === a).length
    return `<div class="filtro">${[['todas', 'Praia e piscina'], ['praia', 'Só praia'], ['piscina', 'Só piscina']].map(([k, t]) => `<button class="s" data-a="filtro" data-v="${k}" aria-pressed="${filtro === k}">${t} (${conta(k)})</button>`).join('')}</div>
    <div class="quadro">${[['novo', 'Novos'], ['preparo', 'Em preparo'], ['caminho', 'A caminho']].map(([s, t]) => {
      const l = ps.filter((p) => p.status === s)
      return `<section class="${s}"><h2>${t} <span>${l.length}</span></h2><div>${l.map(cartao).join('') || '<p class="nada">Nenhum pedido aqui.</p>'}</div></section>`
    }).join('')}</div>`
  }
  function cartao(p) {
    const m = minutos(p.criado_em)
    return `<article class="ped"><header><h3>Pedido ${p.numero}</h3><span class="tempo ${m >= 20 ? 'tarde' : ''}">${haQuanto(m)}</span></header>
      <div class="local"><em class="${p.area}">${AREA[p.area]}</em> ${h(p.ponto)}</div>${itensDe(p)}${p.obs ? `<p class="obs">${h(p.obs)}</p>` : ''}
      <p>${h(p.nome)} · ${h(p.unidade)}${p.telefone ? ` · <a class="l" href="tel:${h(p.telefone.replace(/[^\d+]/g, ''))}">${h(p.telefone)}</a>` : ''}</p>
      <b>${reais(p.total)} · ${PAGA[p.pagamento]}</b>
      <div class="acoes"><button class="p" data-a="anda" data-v="${p.id}">${ANDA[p.status][1]}</button>${VOLTA[p.status] ? `<button class="s" data-a="volta" data-v="${p.id}">Voltar</button>` : ''}<button class="s" data-a="cancela" data-v="${p.id}">Cancelar</button></div></article>`
  }
  const cardapioEquipe = () => `<div class="cab"><p>Marque como esgotado quando acabar: some na hora para os moradores.</p><button class="p" data-a="item">Novo item</button></div>
    ${grupos(dados.itens).map(([c, its]) => `<section class="cat"><h2>${h(c)}</h2><div class="lista">${its.map((i) => `<div class="item"><div><b>${h(i.nome)}</b><span class="preco">${reais(i.preco)}</span>${i.disponivel ? '' : ' <span class="erro">Esgotado</span>'}</div><div class="acoes"><button class="s" data-a="acabou" data-v="${h(i.id)}">${i.disponivel ? 'Acabou' : 'Voltou'}</button><button class="s" data-a="item" data-v="${h(i.id)}" aria-label="Editar ${h(i.nome)}">Editar</button></div></div>`).join('')}</div></section>`).join('') || '<p class="vazio">Cardápio vazio. Toque em Novo item para começar.</p>'}`

  function fechamento() {
    const cab = `<div class="cab"><h2>Fechamento do dia</h2><label>Dia <input type="date" id="dia" value="${dia}" max="${diaLocal()}"></label></div>`
    if (!doDia) return cab + '<p class="vazio">Carregando…</p>'
    const ent = doDia.filter((p) => p.status === 'entregue'), total = ent.reduce((s, p) => s + p.total, 0)
    const junta = (f) => { const m = new Map(); for (const p of ent) for (const [k, v] of f(p)) m.set(k, (m.get(k) || 0) + v); return [...m].sort((a, b) => b[1] - a[1]) }
    const barras = (l, fmt) => l.map(([k, v]) => `<div class="bar"><span>${h(k)}</span><b>${fmt(v)}</b><i style="width:${Math.max(2, 100 * v / l[0][1])}%"></i></div>`).join('')
    return cab + (!doDia.length ? '<p class="vazio">Nenhum pedido neste dia.</p>' : `<div class="ganho"><div><strong>${reais(total)}</strong>em pedidos entregues</div><div><strong>${ent.length}</strong>${ent.length === 1 ? 'entregue' : 'entregues'}</div><div><strong>${doDia.filter((p) => p.status === 'cancelado').length}</strong>cancelados</div></div>
      ${ent.length ? `<div class="duas"><section><h3>Por área</h3>${barras(junta((p) => [[AREA[p.area], p.total]]), reais)}</section><section><h3>Por pagamento</h3>${barras(junta((p) => [[PAGA[p.pagamento], p.total]]), reais)}</section><section><h3>Mais pedidos</h3>${barras(junta((p) => p.itens.map((i) => [i.nome, i.q])).slice(0, 6), (v) => v)}</section></div>` : ''}
      <section class="cat"><h3>Todos os pedidos</h3>${doDia.map((p) => `<div class="hist"><b>${p.numero}</b><span>${h(p.nome)} · ${h(p.unidade)}<br><span class="dica">${hora(p.criado_em)} · ${AREA[p.area]} · ${PAGA[p.pagamento]} · ${STATUS[p.status]}${p.motivo ? ` (${h(p.motivo)})` : ''}</span></span><b>${reais(p.total)}</b></div>`).join('')}</section>`)
  }
  async function buscaDia() {
    const d = dia
    try { const r = await api.dia(d); if (d === dia) { doDia = r; if (abaEq === 'dia') pinta() } } catch (e) { avisa(e.message) }
  }
  const ajustes = () => { const c = dados.config; return `<form class="ajustes" id="f-ajustes"><label>Nome do bar<input id="a-nome" required maxlength="60" value="${h(c.nome)}"></label>
    <label>Código do condomínio<input id="a-cod" required minlength="4" maxlength="20" value="${h(c.codigo)}"><span class="dica">Coloque no cartaz do bar. Trocar o código não tira quem já entrou.</span></label>
    <label>Recado no topo do app<input id="a-aviso" maxlength="200" value="${h(c.aviso)}"></label>
    <label class="check"><input type="checkbox" id="a-conta" ${c.conta_unidade ? 'checked' : ''}>Aceitar “conta da unidade”</label><p class="dica">O morador digita o próprio apartamento e o app não confere. Confirme quem é na entrega antes de lançar na conta.</p>
    <button class="p">Salvar ajustes</button></form><p class="cat">${api.demo ? '<button class="s" data-a="reinicia">Recomeçar a demonstração</button>' : '<button class="s" data-a="sair">Sair deste aparelho</button>'}</p>` }

  // ───── janelas ─────
  const dlg = $('#dlg')
  const abre = (html) => { dlg.innerHTML = html; if (!dlg.open) dlg.showModal() }
  const pergunta = (titulo, texto, botao, corpo, acao) => {
    abre(`<form id="f-sim"><h2 id="dlg-t">${titulo}</h2>${texto ? `<p>${texto}</p>` : ''}${corpo}<div class="fim"><button type="button" class="s" data-a="fecha">Voltar</button><button class="p">${botao}</button></div></form>`)
    dlg._sim = acao
  }
  function abreCarrinho() {
    const l = linhas(), op = Object.keys(PAGA).filter((k) => k !== 'conta' || dados.config.conta_unidade)
    if (!l.length) return dlg.close()
    if (!op.includes(paga)) paga = 'pix'
    dlg._visto = retrato()
    abre(`<form id="f-pedir"><h2 id="dlg-t">Seu pedido</h2><p>${area && dados.config[area + '_aberta'] ? `Entregar na <b>${AREA[area].toLowerCase()}</b>, ${h(ponto)}` : ''}</p>
      <div>${l.map((i) => `<div class="item"><div><b>${h(i.nome)}</b><span>${reais(i.preco * i.q)}</span></div><div class="qtd"><button type="button" data-a="menos" data-v="${h(i.id)}" aria-label="Tirar um ${h(i.nome)}">−</button><span>${i.q}</span><button type="button" data-a="mais" data-v="${h(i.id)}" aria-label="Pôr um ${h(i.nome)}">+</button></div></div>`).join('')}</div>
      <label>Observação <span class="dica">(opcional)</span><textarea id="p-obs" rows="2" maxlength="300" placeholder="Ex.: sem gelo, troco para 100">${h(obs)}</textarea></label>
      <fieldset><legend>Pagar na entrega com</legend><div class="op">${op.map((k) => `<label><input type="radio" name="paga" value="${k}" ${paga === k ? 'checked' : ''}>${PAGA[k]}</label>`).join('')}</div></fieldset>
      <div class="soma"><span>Total</span><span>${reais(soma())}</span></div><p class="erro" role="alert"></p>
      <div class="fim"><button type="button" class="s" data-a="fecha">Voltar</button><button class="p">Enviar pedido</button></div></form>`)
  }
  function abreItem(i) {
    const cats = [...new Set(dados.itens.map((x) => x.categoria))]
    abre(`<form id="f-item" data-id="${h(i?.id || '')}"><h2 id="dlg-t">${i ? 'Editar item' : 'Novo item'}</h2><label>Nome<input id="i-nome" required maxlength="80" value="${h(i?.nome)}"></label>
      <label>Descrição <span class="dica">(opcional)</span><input id="i-desc" maxlength="200" value="${h(i?.descricao)}"></label>
      <label>Categoria<input id="i-cat" required maxlength="40" list="cats" value="${h(i?.categoria)}"><datalist id="cats">${cats.map((c) => `<option value="${h(c)}">`).join('')}</datalist></label>
      <label>Preço em reais<input id="i-preco" required inputmode="decimal" placeholder="12,50" value="${i ? (i.preco / 100).toFixed(2).replace('.', ',') : ''}"></label>
      <p class="erro" role="alert"></p><div class="fim"><button type="button" class="s" data-a="fecha">Voltar</button><button class="p">Salvar</button></div>${i ? '<button type="button" class="l" data-a="apaga">Apagar item do cardápio</button>' : ''}</form>`)
  }
  const mexe = (id, n) => {
    carrinho[id] = Math.min(30, Math.max(0, (carrinho[id] || 0) + n)); if (!carrinho[id]) delete carrinho[id]
    gravar('bar.carrinho', carrinho)
    pinta(); if (dlg.open) abreCarrinho()
  }
  const pedidoDe = (id) => dados.pedidos.find((p) => p.id === id)
  const itemDe = (id) => dados.itens.find((i) => i.id === id)

  const acoes = {
    lado: (v) => { if (v === lado) return; lado = v; dados = null; $('#toast').textContent = ''; ultimaTela = ''; assinatura = ''; document.title = 'Bar do condomínio'; try { history.replaceState(null, '', v === 'equipe' ? '#equipe' : location.pathname + location.search) } catch {} ; atualiza(true); acende() },
    aba: (v) => { aba = v; pinta() },
    area: (v) => { area = v; gravar('bar.area', v); pinta() },
    mais: (v) => mexe(v, 1), menos: (v) => mexe(v, -1),
    carrinho: () => {
      if (!area || !dados.config[area + '_aberta']) { avisa('Escolha praia ou piscina.'); $('.onde').scrollIntoView({ block: 'center' }); return }
      if (!ponto.trim()) { avisa('Diga onde você está: mesa, guarda-sol ou referência.'); $('#ponto').focus(); return }
      abreCarrinho()
    },
    fecha: () => dlg.close(),
    desistir: (v) => pergunta('Cancelar este pedido?', 'O bar ainda não começou a preparar.', 'Cancelar pedido', '', () => faz(() => api.desistir(v), 'Pedido cancelado')),
    sair: () => pergunta('Sair do app?', lado === 'equipe' ? 'Este aparelho para de receber os pedidos.' : 'Para voltar, você vai precisar do código do condomínio. Seus pedidos anteriores não aparecem mais neste aparelho.', 'Sair', '', () => { lado === 'equipe' ? api.sairEquipe() : api.sairMorador(); dados = null; atualiza(true) }),
    som: () => { ligaSom(); setTimeout(() => { toca(); pinta() }, 120) },
    abaeq: (v) => { abaEq = v; if (v === 'dia') { doDia = null; buscaDia() } pinta(); scrollTo(0, 0) },
    filtro: (v) => { filtro = v; pinta() },
    abre: (v) => faz(() => api.salvarConfig({ [v]: !dados.config[v] })),
    anda: (v) => { const p = pedidoDe(v), [para] = ANDA[p.status]; faz(() => api.mudar(v, p.status, para), `Pedido ${p.numero}: ${STATUS[para].toLowerCase()}`) },
    volta: (v) => { const p = pedidoDe(v); faz(() => api.mudar(v, p.status, VOLTA[p.status])) },
    cancela: (v) => { const p = pedidoDe(v); pergunta(`Cancelar o pedido ${p.numero}?`, 'O morador vê o motivo no app.', 'Cancelar pedido', '<label>Motivo<input id="motivo" required maxlength="200" placeholder="Ex.: acabou o camarão"></label>', () => { const m = $('#motivo').value; faz(() => api.mudar(v, p.status, 'cancelado', m), 'Pedido cancelado') }) },
    item: (v) => abreItem(v && itemDe(v)),
    acabou: (v) => { const i = itemDe(v); faz(() => api.salvarItem({ ...i, disponivel: !i.disponivel })) },
    apaga: () => { const i = itemDe($('#f-item').dataset.id); pergunta(`Apagar ${h(i.nome)}?`, 'Os pedidos antigos continuam no fechamento.', 'Apagar', '', () => faz(() => api.salvarItem({ ...i, apagado: true }), 'Item apagado')) },
    reinicia: () => { api.reiniciar(); carrinho = {}; gravar('bar.carrinho', carrinho); abaEq = 'pedidos'; atualiza(true) },
  }
  document.addEventListener('click', (e) => {
    if (lado === 'equipe' && !audio) ligaSom() // o navegador só libera som depois de um toque
    const b = e.target.closest('[data-a]')
    if (b && !b.disabled) acoes[b.dataset.a](b.dataset.v)
  })
  document.addEventListener('input', (e) => {
    const { id, value, name } = e.target
    if (id === 'ponto') { ponto = value; gravar('bar.ponto', value) }
    if (id === 'p-obs') obs = value
    if (name === 'paga') { paga = value; gravar('bar.paga', value) }
  })
  document.addEventListener('change', (e) => { if (e.target.id === 'dia' && e.target.value) { dia = e.target.value; doDia = null; pinta(); buscaDia() } })

  const envios = {
    'f-onde': () => { $('#ponto').blur() },
    'f-sim': () => { const f = dlg._sim; f(); dlg.close() },
    'f-entrar': async () => { await api.cadastrar({ nome: $('#c-nome').value, unidade: $('#c-uni').value, telefone: $('#c-tel').value, codigo: $('#c-cod').value }); atualiza(true) },
    'f-equipe': async () => { await api.entrar($('#e-mail').value.trim(), $('#e-senha').value); atualiza(true); acende() },
    'f-pedir': async () => {
      let p
      // item esgotou ou preço mudou com a janela aberta: mostra de novo antes de enviar
      if (dlg._visto !== retrato()) {
        const m = 'O cardápio mudou. Confira o pedido e envie de novo.'
        abreCarrinho(); avisa(m)
        if (dlg.open) $('#f-pedir .erro').textContent = m
        return
      }
      try { p = await api.pedir({ chave, area, ponto: ponto.trim(), itens: linhas().map(({ id, q }) => ({ id, q })), total: soma(), obs: obs.trim(), pagamento: paga }) }
      catch (e) { if (e.codigo !== 'REDE') atualiza(true); throw e }
      carrinho = {}; obs = ''; chave = uuid(); gravar('bar.carrinho', carrinho); gravar('bar.chave', chave)
      dlg.close(); aba = 'pedidos'; avisa(`Pedido ${p.numero} enviado para o bar`); atualiza(true); scrollTo(0, 0)
    },
    'f-item': async (f) => {
      const t = $('#i-preco').value.replace(/[R$\s]/g, ''), n = t.includes(',') ? t.replace(/\./g, '').replace(',', '.') : t
      if (!/^\d+(\.\d{1,2})?$/.test(n)) throw new Error('Preço inválido. Use o formato 12,50.')
      const i = f.dataset.id ? itemDe(f.dataset.id) : null
      await api.salvarItem({ id: i?.id, disponivel: i ? i.disponivel : true, nome: $('#i-nome').value.trim(), descricao: $('#i-desc').value.trim(), categoria: $('#i-cat').value.trim(), preco: Math.round(n * 100) })
      dlg.close(); avisa('Cardápio atualizado'); atualiza(true)
    },
    'f-ajustes': async () => { await api.salvarConfig({ nome: $('#a-nome').value.trim(), codigo: $('#a-cod').value.trim(), aviso: $('#a-aviso').value.trim(), conta_unidade: $('#a-conta').checked }); avisa('Ajustes salvos'); atualiza(true) },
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

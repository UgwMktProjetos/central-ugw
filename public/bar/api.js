// Duas fontes de dados com as mesmas funções: Supabase (de verdade) ou demonstração (só neste aparelho).
{
  const ler = (k) => { try { return JSON.parse(localStorage.getItem(k)) } catch { return null } }
  const gravar = (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v)) } catch {} }
  const uuid = () => crypto.randomUUID ? crypto.randomUUID()
    : '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, (c) => (c ^ (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (c / 4)))).toString(16))
  const diaLocal = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  const erro = (msg, codigo) => Object.assign(new Error(msg), { codigo })

  function supabase({ url, chave }) {
    url = url.replace(/\/$/, '')
    const KT = 'bar.token', KS = 'bar.equipe'
    let renovando = null

    async function http(caminho, corpo, bearer) {
      const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 15000)
      let r, j
      try {
        r = await fetch(url + caminho, {
          method: 'POST', signal: ctl.signal, body: JSON.stringify(corpo),
          headers: { apikey: chave, 'Content-Type': 'application/json', ...(bearer && { Authorization: 'Bearer ' + bearer }) },
        })
        const txt = await r.text()
        j = txt ? JSON.parse(txt) : null
      } catch { throw erro('Sem conexão. Tente de novo.', 'REDE') } finally { clearTimeout(t) }
      if (!r.ok) throw Object.assign(erro(j?.message || j?.msg || 'Algo deu errado. Tente de novo.', j?.code || j?.error_code), { http: r.status })
      return j
    }
    const guardar = (s) => { gravar(KS, { a: s.access_token, r: s.refresh_token }); return s.access_token }
    const renovar = () => renovando ||= http('/auth/v1/token?grant_type=refresh_token', { refresh_token: ler(KS)?.r })
      .then(guardar)
      .catch((e) => { if (e.codigo === 'REDE' || e.http >= 500) throw e; gravar(KS, null); throw erro('Sua sessão terminou. Entre de novo.', 'BAR01') })
      .finally(() => { renovando = null })
    const pub = (f, p) => http('/rest/v1/rpc/' + f, p)
    async function eq(f, p = {}) {
      const s = ler(KS)
      if (!s) throw erro('Entre de novo.', 'BAR01')
      try { return await http('/rest/v1/rpc/' + f, p, s.a) }
      catch (e) { if (e.http !== 401) throw e; return http('/rest/v1/rpc/' + f, p, await renovar()) }
    }
    return {
      demo: false,
      temMorador: () => !!ler(KT), temEquipe: () => !!ler(KS),
      sairMorador: () => gravar(KT, null), sairEquipe: () => gravar(KS, null),
      cadastrar: async (d) => gravar(KT, await pub('bar_cadastrar', { p_codigo: d.codigo, p_nome: d.nome, p_unidade: d.unidade, p_telefone: d.telefone })),
      inicio: () => pub('bar_inicio', { p_token: ler(KT) }),
      pedir: (d) => pub('bar_pedir', { p_token: ler(KT), p_chave: d.chave, p_area: d.area, p_ponto: d.ponto, p_itens: d.itens, p_total: d.total, p_obs: d.obs, p_pagamento: d.pagamento }),
      desistir: (id) => pub('bar_desistir', { p_token: ler(KT), p_id: id }),
      entrar: async (email, senha) => {
        try { guardar(await http('/auth/v1/token?grant_type=password', { email, password: senha })) }
        catch (e) { throw e.codigo === 'REDE' ? e : erro('E-mail ou senha incorretos.') }
      },
      painel: () => eq('bar_painel'),
      dia: (dia) => eq('bar_dia', { p_dia: dia }),
      mudar: (id, de, para, motivo = '') => eq('bar_mudar', { p_id: id, p_de: de, p_para: para, p_motivo: motivo }),
      salvarItem: (i) => eq('bar_salvar_item', { p_id: i.id || null, p_nome: i.nome, p_descricao: i.descricao, p_categoria: i.categoria, p_preco: i.preco, p_disponivel: i.disponivel, p_apagado: !!i.apagado }),
      salvarConfig: (p) => eq('bar_salvar_config', { p }),
    }
  }

  function demo() {
    const K = 'bar.demo'
    let mem = null
    const semente = () => {
      const itens = [
        ['Água de coco', 'Gelada, no coco', 'Bebidas', 1200], ['Água mineral', 'Com ou sem gás, 500 ml', 'Bebidas', 500],
        ['Refrigerante', 'Lata 350 ml', 'Bebidas', 700], ['Suco de abacaxi com hortelã', 'Copo de 400 ml', 'Bebidas', 1400],
        ['Cerveja long neck', '330 ml', 'Cervejas e drinks', 1400], ['Caipirinha de limão', 'Cachaça, limão e açúcar', 'Cervejas e drinks', 2400],
        ['Gin tônica', 'Com limão siciliano', 'Cervejas e drinks', 3200],
        ['Batata frita', 'Porção para 2 pessoas', 'Porções', 3400], ['Isca de peixe', 'Com molho tártaro', 'Porções', 5800], ['Camarão alho e óleo', 'Porção de 400 g', 'Porções', 7900],
        ['Misto-quente', 'Pão de forma, queijo e presunto', 'Lanches', 1600], ['X-burguer', 'Pão, carne 150 g e queijo', 'Lanches', 2800],
        ['Picolé de fruta', 'Pergunte os sabores do dia', 'Sobremesas', 900],
      ].map(([nome, descricao, categoria, preco], i) => ({ id: 'i' + i, nome, descricao, categoria, preco, disponivel: i !== 9 }))
      const ped = (numero, min, status, nome, unidade, area, ponto, linhas, pagamento, obs = '', meu = false) => {
        const its = linhas.map(([i, q]) => ({ nome: itens[i].nome, preco: itens[i].preco, q }))
        const t = new Date(Date.now() - min * 6e4).toISOString()
        return { id: 'p' + numero, dia: diaLocal(), numero, nome, unidade, telefone: '', area, ponto, itens: its, total: its.reduce((s, x) => s + x.preco * x.q, 0), obs, pagamento, status, motivo: '', criado_em: t, mudou_em: t, meu }
      }
      return {
        itens, eu: { nome: 'Marina Alves', unidade: 'Torre B, 1204' },
        config: { nome: 'Bar do condomínio', codigo: 'PRAIA26', aviso: 'Entrega em até 25 minutos na praia.', praia_aberta: true, piscina_aberta: true, conta_unidade: false },
        pedidos: [
          ped(1, 95, 'entregue', 'Paulo Reis', 'Torre A, 301', 'piscina', 'Mesa 4', [[10, 2], [2, 2]], 'cartao'),
          ped(2, 70, 'entregue', 'Lúcia Prado', 'Torre C, 802', 'praia', 'Guarda-sol 12', [[0, 3], [7, 1]], 'pix'),
          ped(3, 21, 'caminho', 'Rafael Nunes', 'Torre A, 1502', 'praia', 'Guarda-sol 7', [[4, 4], [8, 1]], 'pix'),
          ped(4, 12, 'preparo', 'Marina Alves', 'Torre B, 1204', 'piscina', 'Espreguiçadeira perto do chuveiro', [[3, 2]], 'cartao', 'Um deles sem açúcar', true),
          ped(5, 4, 'novo', 'Carla Dias', 'Torre C, 405', 'praia', 'Guarda-sol 21', [[5, 2], [7, 1]], 'dinheiro', 'Troco para 100'),
          ped(6, 1, 'novo', 'João Teles', 'Torre B, 203', 'piscina', 'Mesa 9', [[11, 1], [2, 1], [12, 2]], 'pix'),
        ],
      }
    }
    const db = () => { mem = ler(K) || mem || semente(); return mem }
    const salvar = (d) => { mem = d; gravar(K, d) }
    if (!ler(K)) salvar(semente())
    const copia = (x) => JSON.parse(JSON.stringify(x))
    const aberto = (p) => ['novo', 'preparo', 'caminho'].includes(p.status)
    const mudar = (id, de, para, motivo, msg) => {
      const d = db(), p = d.pedidos.find((x) => x.id === id && x.status === de)
      if (!p) throw erro(msg)
      Object.assign(p, { status: para, motivo: para === 'cancelado' ? motivo : '', mudou_em: new Date().toISOString() }); salvar(d)
    }
    return {
      demo: true, reiniciar: () => salvar(semente()),
      temMorador: () => !!db().eu, temEquipe: () => true,
      sairMorador: () => { const d = db(); d.eu = null; salvar(d) }, sairEquipe: () => {},
      cadastrar: async (c) => {
        const d = db()
        if (c.codigo.trim().toUpperCase() !== d.config.codigo.toUpperCase()) throw erro(`Código incorreto. Na demonstração, use ${d.config.codigo}.`)
        d.eu = { nome: c.nome.trim(), unidade: c.unidade.trim(), telefone: c.telefone.trim() }; salvar(d)
      },
      inicio: async () => { const d = copia(db()); return { config: d.config, eu: d.eu, itens: d.itens, pedidos: d.pedidos.filter((p) => p.meu).reverse().slice(0, 20) } },
      pedir: async (c) => {
        const d = db()
        const antes = d.pedidos.find((p) => p.chave === c.chave)
        if (antes) return copia(antes)
        if (!d.config[c.area + '_aberta']) throw erro(`O atendimento na ${c.area} está fechado agora.`)
        const its = c.itens.map(({ id, q }) => { const i = d.itens.find((x) => x.id === id && x.disponivel); if (!i) throw erro('Um dos itens acabou de esgotar. Confira o pedido.'); return { nome: i.nome, preco: i.preco, q } })
        const total = its.reduce((s, x) => s + x.preco * x.q, 0)
        if (total !== c.total) throw erro('Um preço mudou. Confira o total e envie de novo.')
        const hoje = diaLocal(), agora = new Date().toISOString()
        const p = { id: uuid(), chave: c.chave, dia: hoje, numero: 1 + Math.max(0, ...d.pedidos.filter((x) => x.dia === hoje).map((x) => x.numero)), nome: d.eu.nome, unidade: d.eu.unidade, telefone: d.eu.telefone || '', area: c.area, ponto: c.ponto, itens: its, total, obs: c.obs, pagamento: c.pagamento, status: 'novo', motivo: '', criado_em: agora, mudou_em: agora, meu: true }
        d.pedidos.push(p); salvar(d); return copia(p)
      },
      desistir: async (id) => mudar(id, 'novo', 'cancelado', 'Cancelado pelo morador', 'O bar já começou este pedido. Fale com a equipe para cancelar.'),
      entrar: async () => {},
      painel: async () => { const d = copia(db()); return { config: d.config, itens: d.itens, pedidos: d.pedidos.filter(aberto) } },
      dia: async (dia) => copia(db().pedidos.filter((p) => p.dia === dia)).reverse(),
      mudar: async (id, de, para, motivo = '') => mudar(id, de, para, motivo, 'Outra pessoa da equipe já mudou este pedido.'),
      salvarItem: async (i) => {
        const d = db()
        if (i.apagado) d.itens = d.itens.filter((x) => x.id !== i.id)
        else if (i.id) Object.assign(d.itens.find((x) => x.id === i.id), i)
        else d.itens.push({ ...i, id: uuid() })
        salvar(d)
      },
      salvarConfig: async (p) => { const d = db(); Object.assign(d.config, p); salvar(d) },
    }
  }

  const c = window.BAR_CONFIG || {}
  window.Bar = { api: c.url && c.chave ? supabase(c) : demo(), ler, gravar, uuid, diaLocal }
}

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
      cadastrar: async (d) => gravar(KT, await pub('bar_cadastrar', { p_codigo: d.codigo, p_nome: d.nome, p_torre: d.torre, p_apto: d.apto, p_telefone: d.telefone })),
      inicio: () => pub('bar_inicio', { p_token: ler(KT) }),
      pedir: (d) => pub('bar_pedir', { p_token: ler(KT), p_chave: d.chave, p_area: d.area, p_ponto: d.ponto, p_pedido: d.pedido }),
      desistir: (id) => pub('bar_desistir', { p_token: ler(KT), p_id: id }),
      entrar: async (email, senha) => {
        try { guardar(await http('/auth/v1/token?grant_type=password', { email, password: senha })) }
        catch (e) { throw e.codigo === 'REDE' ? e : erro('E-mail ou senha incorretos.') }
      },
      painel: () => eq('bar_painel'),
      dia: (dia) => eq('bar_dia', { p_dia: dia }),
      mudar: (id, de, para, motivo = '') => eq('bar_mudar', { p_id: id, p_de: de, p_para: para, p_motivo: motivo }),
      salvarConfig: (p) => eq('bar_salvar_config', { p }),
    }
  }

  function demo() {
    const K = 'bar.demo2'
    let mem = null
    const semente = () => {
      const ped = (numero, min, status, nome, torre, apto, area, ponto, pedido, meu = false) => {
        const t = new Date(Date.now() - min * 6e4).toISOString()
        return { id: 'p' + numero, dia: diaLocal(), numero, nome, torre, apto, telefone: '(11) 5550-01' + (10 + numero), area, ponto, pedido, status, motivo: '', criado_em: t, mudou_em: t, meu }
      }
      return {
        eu: { nome: 'Marina Alves', torre: 'B', apto: '1204', telefone: '(11) 5550-0114' },
        config: { nome: 'Bar do condomínio', codigo: 'PRAIA26', aviso: 'Peça por aqui e o bar leva até você.', praia_aberta: true, piscina_aberta: true, condominio_aberta: true },
        pedidos: [
          ped(1, 95, 'entregue', 'Paulo Reis', 'A', '301', 'piscina', 'Mesa 4', '2 mistos-quentes e 2 guaranás'),
          ped(2, 70, 'entregue', 'Carla Dias', 'C', '405', 'praia', 'Guarda-sol 21', '3 águas de coco'),
          ped(3, 21, 'caminho', 'Rafael Nunes', 'A', '1502', 'praia', 'Guarda-sol 7', '4 cervejas bem geladas e uma isca de peixe'),
          ped(4, 12, 'preparo', 'Marina Alves', 'B', '1204', 'piscina', 'Espreguiçadeira perto do chuveiro', '2 sucos de abacaxi, um deles sem açúcar', true),
          ped(5, 4, 'novo', 'Carla Dias', 'C', '405', 'praia', 'Guarda-sol 21', '2 caipirinhas de limão e uma batata frita'),
          ped(6, 1, 'novo', 'João Teles', 'B', '203', 'condominio', 'Salão de festas', '1 x-burguer sem cebola, 1 coca e 2 picolés'),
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
      cadastrar: async ({ codigo, ...eu }) => { const d = db(); d.eu = eu; salvar(d) },
      inicio: async () => { const d = copia(db()); return { config: d.config, eu: d.eu, pedidos: d.pedidos.filter((p) => p.meu).reverse().slice(0, 20) } },
      pedir: async (c) => {
        const d = db()
        const antes = d.pedidos.find((p) => p.chave === c.chave)
        if (antes) return copia(antes)
        if (!d.config[c.area + '_aberta']) throw erro('O bar não está atendendo nesse local agora.')
        const hoje = diaLocal(), agora = new Date().toISOString()
        const p = { ...d.eu, ...c, id: uuid(), dia: hoje, numero: 1 + Math.max(0, ...d.pedidos.filter((x) => x.dia === hoje).map((x) => x.numero)), status: 'novo', motivo: '', criado_em: agora, mudou_em: agora, meu: true }
        d.pedidos.push(p); salvar(d); return copia(p)
      },
      desistir: async (id) => mudar(id, 'novo', 'cancelado', 'Cancelado pelo morador', 'O bar já começou este pedido. Fale com a equipe para cancelar.'),
      entrar: async () => {},
      painel: async () => { const d = copia(db()); return { config: d.config, pedidos: d.pedidos.filter(aberto) } },
      dia: async (dia) => copia(db().pedidos.filter((p) => p.dia === dia)).reverse(),
      mudar: async (id, de, para, motivo = '') => mudar(id, de, para, motivo, 'Outra pessoa da equipe já mudou este pedido.'),
      salvarConfig: async (p) => { const d = db(); Object.assign(d.config, p); salvar(d) },
    }
  }

  const c = window.BAR_CONFIG || {}
  window.Bar = { api: c.url && c.chave ? supabase(c) : demo(), ler, gravar, uuid, diaLocal }
}

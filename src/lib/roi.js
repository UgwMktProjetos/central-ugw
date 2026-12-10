// ROI por Campanha e Chip: junta o gasto da Meta (public.meta_gasto, função "meta-gasto") com as vendas da Leona
// (public.leona_vendas, função "leona-vendas"). Venda → anúncio (source_id) → campanha → chip (4 últimos dígitos no
// começo do nome da campanha, a mesma regra do robô de quedas). Tudo convertido para R$ com a cotação de cada dia.
import { supabase } from './backendSupabase'

/** "1683 - TESTE - ORQUIDEA" → "1683" (ou null) */
export const finalDaCampanha = (nome) => String(nome ?? '').match(/^\s*(\d{4})(?:\D|$)/)?.[1] ?? null

/** lê todas as linhas (o Supabase entrega no máximo 1000 por vez) */
async function tudo(montar) {
  const out = []
  for (let de = 0; de < 200000; de += 1000) {
    const { data, error } = await montar().range(de, de + 999)
    if (error) throw error
    out.push(...(data ?? []))
    if (!data || data.length < 1000) break
  }
  return out
}

/** tabelas ainda não criadas no Supabase (SQL 48 a 51 não rodados) */
export const faltaTabela = (e) => /42P01|PGRST205|does not exist|Could not find the table/i.test(String(e?.code ?? '') + ' ' + String(e?.message ?? ''))

export async function carregarRoi(ini, fim) {
  if (!supabase) throw new Error('A tela de ROI só funciona com a Central ligada ao Supabase.')
  const [gasto, vendas, contas] = await Promise.all([
    tudo(() => supabase.from('meta_gasto').select('dia, anuncio_id, anuncio_nome, campanha_id, campanha_nome, conta_id, moeda, gasto, atualizado_em').gte('dia', ini).lte('dia', fim).order('dia')),
    tudo(() => supabase.from('leona_vendas').select('id, dia, valor, moeda, anuncio_id, instancia_numero, instancia_nome, leona, atualizado_em').eq('conta', true).gte('dia', ini).lte('dia', fim).order('dia')),
    tudo(() => supabase.from('meta_contas').select('*').order('nome')),
  ])
  // anúncios que venderam no período mas não gastaram nele: busca a campanha deles em qualquer dia
  const conhecidos = new Set(gasto.map((g) => g.anuncio_id))
  const faltam = [...new Set(vendas.map((v) => v.anuncio_id).filter((a) => a && !conhecidos.has(a)))]
  const extras = []
  for (let i = 0; i < faltam.length; i += 200) {
    const { data, error } = await supabase.from('meta_gasto').select('anuncio_id, anuncio_nome, campanha_id, campanha_nome, conta_id, moeda').in('anuncio_id', faltam.slice(i, i + 200)).limit(2000)
    if (error) throw error
    extras.push(...(data ?? []))
  }
  return { gasto, vendas, contas, extras }
}

export async function marcarContaFaturamento(id, entra) {
  const { error } = await supabase.from('meta_contas').update({ entra_faturamento: entra }).eq('id', id)
  if (error) throw error
}

/** total da Meta por dia das contas que entram no Faturamento ({ dia: gasto_usd }) ou null se ainda não existe */
export async function gastoMetaPorDia(ini, fim) {
  if (!supabase) return null
  const { data, error } = await supabase.from('meta_gasto_dia').select('dia, gasto_usd').gte('dia', ini).lte('dia', fim)
  if (error) return null
  return Object.fromEntries((data ?? []).map((d) => [d.dia, Number(d.gasto_usd) || 0]))
}

/**
 * Monta as visões. cot(dia, moeda) devolve quantos R$ vale 1 unidade da moeda naquele dia (ou null).
 * Devolve: campanhas, chips, dias (para o filtro escolhido), sem anúncio e totais.
 */
export function montarRoi({ gasto, vendas, contas, extras }, cot, filtro = null) {
  const nomeConta = Object.fromEntries(contas.map((c) => [c.id, c.nome || c.id]))
  const anuncio = new Map()
  for (const g of [...extras, ...gasto]) anuncio.set(g.anuncio_id, g)

  const camp = new Map(), chips = new Map(), dias = new Map()
  const novo = () => ({ gastoBrl: 0, gastoUsd: 0, vendas: 0, fatBrl: 0, semCot: 0 })
  const campDe = (g) => {
    let c = camp.get(g.campanha_id)
    if (!c) {
      c = { id: g.campanha_id, nome: g.campanha_nome, conta: nomeConta[g.conta_id] ?? g.conta_id, contaId: g.conta_id, moeda: g.moeda, final: finalDaCampanha(g.campanha_nome), anuncios: new Map(), instancias: new Set(), ...novo() }
      camp.set(g.campanha_id, c)
    }
    return c
  }
  const chipDe = (final) => {
    const k = final ?? 'sem'
    let c = chips.get(k)
    if (!c) { c = { final, campanhas: new Set(), instancias: new Set(), ...novo() }; chips.set(k, c) }
    return c
  }
  const adDe = (c, a) => {
    let x = c.anuncios.get(a.anuncio_id)
    if (!x) { x = { id: a.anuncio_id, nome: a.anuncio_nome, ...novo() }; c.anuncios.set(a.anuncio_id, x) }
    return x
  }
  const passa = (c) => !filtro || (filtro.tipo === 'chip' ? (c.final ?? 'sem') === filtro.valor : c.id === filtro.valor)
  const diaDe = (d) => { let x = dias.get(d); if (!x) { x = { dia: d, ...novo() }; dias.set(d, x) } return x }

  for (const g of gasto) {
    const c = campDe(g), ch = chipDe(c.final), ad = adDe(c, g)
    const v = Number(g.gasto) || 0
    const taxa = cot(g.dia, g.moeda)
    const brl = taxa == null ? 0 : v * taxa
    const usd = g.moeda === 'USD' ? v : 0
    for (const alvo of [c, ch, ad]) { alvo.gastoBrl += brl; alvo.gastoUsd += usd; if (taxa == null && v) alvo.semCot++ }
    ch.campanhas.add(c.id)
    if (passa(c)) { const d = diaDe(g.dia); d.gastoBrl += brl; d.gastoUsd += usd }
  }

  const semAnuncio = { vendas: 0, fatBrl: 0, porNumero: new Map() }
  for (const v of vendas) {
    const taxa = cot(v.dia, v.moeda)
    const brl = taxa == null ? 0 : (Number(v.valor) || 0) * taxa
    const a = v.anuncio_id ? anuncio.get(v.anuncio_id) : null
    if (!a) {
      semAnuncio.vendas++; semAnuncio.fatBrl += brl
      const k = v.instancia_nome || v.instancia_numero || '—'
      semAnuncio.porNumero.set(k, (semAnuncio.porNumero.get(k) ?? 0) + 1)
      continue
    }
    const c = campDe(a), ch = chipDe(c.final), ad = adDe(c, a)
    for (const alvo of [c, ch, ad]) { alvo.vendas++; alvo.fatBrl += brl; if (taxa == null) alvo.semCot++ }
    if (v.instancia_nome) { c.instancias.add(v.instancia_nome); ch.instancias.add(v.instancia_nome) }
    ch.campanhas.add(c.id)
    if (passa(c)) { const d = diaDe(v.dia); d.vendas++; d.fatBrl += brl }
  }

  const ord = (a, b) => b.gastoBrl - a.gastoBrl || b.fatBrl - a.fatBrl
  const campanhas = [...camp.values()].map((c) => ({ ...c, anuncios: [...c.anuncios.values()].sort(ord), instancias: [...c.instancias] })).sort(ord)
  const listaChips = [...chips.values()].map((c) => ({ ...c, campanhas: c.campanhas.size, instancias: [...c.instancias] })).sort(ord)
  const total = campanhas.reduce((t, c) => ({ gastoBrl: t.gastoBrl + c.gastoBrl, gastoUsd: t.gastoUsd + c.gastoUsd, vendas: t.vendas + c.vendas, fatBrl: t.fatBrl + c.fatBrl }), { gastoBrl: 0, gastoUsd: 0, vendas: 0, fatBrl: 0 })
  return {
    campanhas, chips: listaChips, dias: [...dias.values()].sort((a, b) => b.dia.localeCompare(a.dia)),
    semAnuncio: { ...semAnuncio, porNumero: [...semAnuncio.porNumero.entries()].sort((a, b) => b[1] - a[1]) },
    total,
    lidoMeta: gasto.reduce((m, g) => (g.atualizado_em > m ? g.atualizado_em : m), ''),
    lidoLeona: vendas.reduce((m, v) => (v.atualizado_em > m ? v.atualizado_em : m), ''),
  }
}

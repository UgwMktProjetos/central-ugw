/* Dados de EXEMPLO (fictícios) do Copiloto, no mesmo formato das tabelas cop_*.
 * Usados no modo demonstração e enquanto as tabelas ainda não existem no Supabase. */
import { addDays, todayISO } from './engine'

function rng(seed) {
  return function () {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

// campanha: [id, conta, nome, orçamento diário US$ (null = ABO), status]
const CAMPS = [
  ['DC1', 'D2', '3258- ADUBO - CBO - AD122', 40, 'ACTIVE'],
  ['DC2', 'D2', '4410- ADUBO - CBO - AD87', 25, 'ACTIVE'],
  ['DC3', 'D3', '0539- ORQUIDEA - CBO - AD51', 30, 'ACTIVE'],
  ['DC4', 'D3', '0711- ORQUIDEA - TESTE - AD135', 15, 'ACTIVE'],
  ['DC5', 'D6', '2201- DOCE DE LEITE - ABO', null, 'ACTIVE'],
  ['DC6', 'D6', '2290- DOCE DE LEITE - TESTE - AD12', 12, 'ACTIVE'],
  ['DC7', 'D2', '1180- SABONETE - CBO - AD9', 20, 'PAUSED'],
]
// anúncio: [id, campanha, gasto/dia US$, ROAS de base, dias no ar, forma]
const ADS = [
  ['999000000000000001', 'DC1', 22, 2.6, 30],
  ['999000000000000002', 'DC1', 14, 1.9, 30, (i, n) => (i >= n - 3 ? 0.45 : 1)],
  ['999000000000000003', 'DC2', 18, 0.6, 20],
  ['999000000000000004', 'DC3', 20, 2.2, 25],
  ['999000000000000005', 'DC3', 9, 1.3, 12],
  ['999000000000000006', 'DC4', 11, 1.1, 3],
  ['999000000000000007', 'DC5', 7, 2.8, 25],
  ['999000000000000008', 'DC5', 6, 1.6, 25],
  ['999000000000000009', 'DC6', 8, 0, 2],
  ['999000000000000010', 'DC7', 10, 1.4, 30],
]
const TICKET = { D2: 13, D3: 37, D6: 37 }

export function makeDemo(today = todayISO()) {
  const rand = rng(20261210)
  const contas = [
    { id: 'D2', nome: 'CONTA DÓLAR 2', moeda: 'USD', usar: true },
    { id: 'D3', nome: 'CONTA DÓLAR 3', moeda: 'USD', usar: true },
    { id: 'D6', nome: 'CONTA DÓLAR 6', moeda: 'USD', usar: true },
  ]
  const campanhas = CAMPS.map(([id, conta, nome, orc, status]) => ({ id, conta, nome, status, orc_diario: orc, orc_vitalicio: null }))
  const conjuntos = [], anuncios = [], gasto = [], vendas = []
  const fx = 5.4
  ADS.forEach(([id, camp, sp, roas, diasNoAr, forma], k) => {
    const c = CAMPS.find((x) => x[0] === camp), conta = c[1], abo = c[3] == null
    const conj = 'DS' + k
    conjuntos.push({ id: conj, conta, campanha: camp, nome: 'Conjunto ' + (k + 1) + (abo ? ' (ABO)' : ''), orc_diario: abo ? 10 + k : null, orc_vitalicio: null })
    anuncios.push({ id, conta, conjunto: conj, campanha: camp, nome: 'AD' + (100 + k) })
    for (let i = 0; i < diasNoAr; i++) {
      const dia = addDays(today, -(diasNoAr - 1 - i))
      const mult = forma ? forma(i, diasNoAr) : 1
      const g = Math.round(sp * (0.8 + rand() * 0.4) * (dia === today ? 0.55 : 1) * 100) / 100
      gasto.push({ anuncio: id, dia, conta, gasto: g, gasto_brl: Math.round(g * fx * 100) / 100 })
      const esperado = (g * fx * roas * mult) / TICKET[conta]
      const n = Math.max(0, Math.round(esperado + (rand() - 0.5) * 1.6))
      if (n) vendas.push({ anuncio: id, dia, vendas: n, faturamento: Math.round(n * TICKET[conta] * (0.95 + rand() * 0.1) * 100) / 100, mx: conta === 'D6', produtos: { 'Produto (exemplo)': n }, conexoes: { 'Número 1 (exemplo)': n } })
    }
  })
  const log = [{ entidade: 'DC3', nivel: 'campaign', em: new Date(Date.now() - 50 * 60000).toISOString(), de: 25, para: 30, moeda: 'USD', app: 'Ads Manager', nome: CAMPS[2][2], diario: true }]
  const sync = { em: new Date().toISOString(), ok: true, detalhes: { fx, coberturaDe: addDays(today, -29), avisos: [] } }
  return { contas, campanhas, conjuntos, anuncios, gasto, vendas, log, sync }
}

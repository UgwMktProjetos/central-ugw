// Conta Simples (banco principal): todo movimento que entrou e saiu da conta, puxado toda noite.
// Cada movimento tem uma natureza (saque da XPAG, custo, distribuição de lucro…). O que ainda não tem fica em "A Classificar".
import { useMemo, useState } from 'react'
import { Button, Card, Empty, Field, Modal, SectionTitle, Select } from '../../components/ui'
import { addMonths, chaveDe, fmtMonth, monthOf, NATUREZAS, regraDe, sentidoDe, thisMonth, useFinance } from '../../lib/finance'
import { cx } from '../../lib/utils'
import { fmtDia, Loading, money, MonthPicker, NoAccess, PreviewBanner } from './common'
import PixKiwify from './PixKiwify'

export default function Banco() {
  const { allowed, fin, mes, local } = useFinance()
  const [filtro, setFiltro] = useState('')
  const [abrir, setAbrir] = useState(null)

  const doMes = useMemo(() => (fin ? fin.banco.filter((b) => monthOf(b.data) === mes) : []), [fin, mes])
  const pendentes = useMemo(() => (fin ? fin.banco.filter((b) => !b.natureza) : []), [fin])

  if (!allowed) return <NoAccess />
  if (!fin) return <Loading />

  const lista = filtro === 'pendentes' ? pendentes : filtro ? doMes.filter((b) => b.natureza === filtro) : doMes
  const ent = doMes.filter((b) => b.valor > 0).reduce((a, b) => a + b.valor, 0)
  const sai = doMes.filter((b) => b.valor < 0).reduce((a, b) => a - b.valor, 0)

  return (
    <div className="space-y-4">
      <PreviewBanner />
      {local && (
        <div className="rounded-xl bg-violet-500/10 ring-1 ring-violet-500/30 px-4 py-3 text-sm text-violet-100">
          Na prévia os movimentos são de exemplo. Depois de publicar, a Central puxa sozinha o extrato da Conta Simples toda noite, já classifica o que conhece e deixa o resto em <b>A Classificar</b>.
        </div>
      )}
      <MonthPicker />

      <PixKiwify />

      <SectionTitle>Conta Simples</SectionTitle>
      <div className="grid gap-2 grid-cols-3">
        <Card className="p-3"><div className="text-xs text-slate-400">Entrou na Conta</div><div className="text-lg sm:text-xl font-bold tabular-nums text-emerald-300">{money(ent)}</div></Card>
        <Card className="p-3"><div className="text-xs text-slate-400">Saiu da Conta</div><div className="text-lg sm:text-xl font-bold tabular-nums text-red-300">{money(sai)}</div></Card>
        <Card className={cx('p-3', pendentes.length && 'cursor-pointer ring-red-500/40')} onClick={() => pendentes.length && setFiltro('pendentes')}>
          <div className="text-xs text-slate-400">A Classificar</div>
          <div className={cx('text-lg sm:text-xl font-bold tabular-nums', pendentes.length ? 'text-red-300' : 'text-slate-500')}>{pendentes.length}</div>
        </Card>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {[['', 'Todos do Mês'], ['pendentes', `A Classificar (${pendentes.length})`], ...Object.entries(NATUREZAS).map(([k, v]) => [k, v.label])].map(([k, l]) => (
          <button key={k} onClick={() => setFiltro(k)}
            className={cx('rounded-lg px-2.5 py-1 text-xs ring-1', filtro === k ? 'bg-white text-black ring-white' : 'ring-white/10 text-slate-400 hover:bg-white/5', k === 'pendentes' && pendentes.length && filtro !== k && 'text-red-300 ring-red-500/40')}>{l}</button>
        ))}
      </div>

      {!lista.length ? <Empty>{filtro === 'pendentes' ? 'Tudo classificado. ✓' : `Nenhum movimento em ${fmtMonth(mes)}.`}</Empty> : (
        <Card className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-xs text-slate-400 border-b border-white/10">
              <tr><th className="text-left font-medium px-3 py-2">Data</th><th className="text-left font-medium px-3 py-2">Movimento</th>
                <th className="text-right font-medium px-3 py-2">Valor</th><th className="text-left font-medium px-3 py-2">O Que É</th></tr>
            </thead>
            <tbody>
              {lista.map((b) => {
                const n = NATUREZAS[b.natureza]
                return (
                  <tr key={b.id} className={cx('border-b border-white/5 hover:bg-white/[.03] cursor-pointer', !b.natureza && 'bg-red-500/[.05]')} onClick={() => setAbrir(b)}>
                    <td className="px-3 py-2 tabular-nums text-slate-400 whitespace-nowrap">{fmtDia(b.data)}</td>
                    <td className="px-3 py-2 min-w-[220px]">
                      <div className="truncate max-w-[380px]">{b.contraparte || b.tipo}</div>
                      <div className="text-[11px] text-slate-500">{b.tipo}{b.obs && ' · ' + b.obs}</div>
                    </td>
                    <td className={cx('px-3 py-2 text-right tabular-nums font-medium whitespace-nowrap', b.valor >= 0 ? 'text-emerald-300' : 'text-red-300')}>{b.valor >= 0 ? '+ ' : '− '}{money(Math.abs(b.valor))}</td>
                    <td className="px-3 py-2 whitespace-nowrap">
                      {n ? (
                        <span className={cx('inline-block rounded-md px-2 py-0.5 text-xs ring-1', n.tone)}>
                          {n.label}{b.natureza === 'distribuicao' && b.socio ? ` · ${b.socio} (${fmtMonth(b.mes_ref || addMonths(monthOf(b.data), -1), true)})` : ''}{(b.natureza === 'saida' || b.natureza === 'entrada') && b.categoria ? ' · ' + b.categoria : ''}
                        </span>
                      ) : <span className="inline-block rounded-md px-2 py-0.5 text-xs bg-red-500 text-white">? Classificar</span>}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </Card>
      )}
      <p className="text-xs text-slate-500">
        O faturamento vem do Faturamento Diário (líquido da XPAG). Saque da XPAG só entra no caixa. Outras entradas e custos entram no lucro e no caixa. Distribuição de lucro vai para a aba de Distribuição. Anúncios (compra de dólar/cripto) não contam de novo, porque o gasto da Meta já entra pelo Faturamento Diário. Movimento entre contas não conta.
      </p>

      {abrir && <ClassificarModal b={abrir} onClose={() => setAbrir(null)} />}
    </div>
  )
}

function ClassificarModal({ b, onClose }) {
  const { fin, act } = useFinance()
  const sentido = sentidoDe(b)
  const opcoes = Object.entries(NATUREZAS).filter(([, v]) => !v.sentido || v.sentido === sentido)
  const [nat, setNat] = useState(b.natureza ?? '')
  const [categoria, setCategoria] = useState(b.categoria ?? '')
  const [socio, setSocio] = useState(b.socio ?? fin.config.socios[0]?.nome ?? '')
  const [mesRef, setMesRef] = useState(b.mes_ref ?? addMonths(monthOf(b.data), -1))
  const regraAtual = regraDe(fin.regras, b)
  const [sempre, setSempre] = useState(!regraAtual)
  const iguais = fin.banco.filter((x) => x.id !== b.id && !x.natureza && chaveDe(x.contraparte || x.tipo) === chaveDe(b.contraparte || b.tipo) && sentidoDe(x) === sentido).length
  const cats = sentido === 'entrada' ? fin.config.cat_entrada.filter((c) => c !== 'Saque XPAG') : fin.config.cat_saida
  const meses = Array.from({ length: 12 }, (_, i) => addMonths(thisMonth(), -i))

  const ok = nat && (nat !== 'distribuicao' || socio) && (!['entrada', 'saida'].includes(nat) || categoria || cats[0])
  const save = async () => {
    const patch = { natureza: nat, categoria: null, socio: null, mes_ref: null }
    if (nat === 'entrada' || nat === 'saida') patch.categoria = categoria || cats[0]
    if (nat === 'distribuicao') { patch.socio = socio; patch.mes_ref = mesRef }
    await act.classify(b, patch, sempre)
    onClose()
  }

  return (
    <Modal open onClose={onClose} title="O Que É Este Movimento?"
      footer={<><Button onClick={onClose}>Cancelar</Button><Button variant="primary" disabled={!ok} onClick={save}>Salvar</Button></>}>
      <div className="rounded-xl bg-white/[.03] ring-1 ring-white/10 p-3 mb-4 flex items-center gap-3">
        <div className="flex-1 min-w-0">
          <div className="font-medium truncate">{b.contraparte || b.tipo}</div>
          <div className="text-xs text-slate-500">{fmtDia(b.data)} · {b.tipo}</div>
        </div>
        <div className={cx('text-lg font-bold tabular-nums', b.valor >= 0 ? 'text-emerald-300' : 'text-red-300')}>{b.valor >= 0 ? '+ ' : '− '}{money(Math.abs(b.valor))}</div>
      </div>

      <div className="grid gap-1.5">
        {opcoes.map(([k, v]) => (
          <button key={k} onClick={() => setNat(k)}
            className={cx('text-left rounded-xl px-3 py-2 text-sm ring-1 transition', nat === k ? 'bg-white text-black ring-white font-semibold' : 'ring-white/10 hover:bg-white/5')}>
            {v.label}
            <span className={cx('block text-[11px] font-normal', nat === k ? 'text-black/60' : 'text-slate-500')}>{AJUDA[k]}</span>
          </button>
        ))}
      </div>

      {(nat === 'entrada' || nat === 'saida') && (
        <Field label="Categoria" className="mt-3"><Select value={categoria || cats[0]} onChange={(e) => setCategoria(e.target.value)} options={cats} /></Field>
      )}
      {nat === 'distribuicao' && (
        <div className="grid grid-cols-2 gap-3 mt-3">
          <Field label="Sócio"><Select value={socio} onChange={(e) => setSocio(e.target.value)} options={fin.config.socios.map((s) => s.nome)} /></Field>
          <Field label="Lucro de Qual Mês"><Select value={mesRef} onChange={(e) => setMesRef(e.target.value)} options={meses.map((m) => ({ value: m, label: fmtMonth(m) }))} /></Field>
        </div>
      )}

      <label className="flex items-start gap-2 mt-4 text-sm cursor-pointer">
        <input type="checkbox" className="mt-1" checked={sempre} onChange={(e) => setSempre(e.target.checked)} />
        <span>Sempre classificar assim {sentido === 'entrada' ? 'o que vier de' : 'o que for para'} <b>{b.contraparte || b.tipo}</b>
          {iguais > 0 && <span className="text-slate-400"> (e mais {iguais} movimento(s) parecido(s) que estão esperando)</span>}</span>
      </label>
    </Modal>
  )
}

const AJUDA = {
  saque_xpag: 'Dinheiro da XPAG caindo na conta. Entra no caixa (o faturamento já veio do diário).',
  entrada: 'Outra entrada que conta (rendimento, comissão…).',
  anuncios: 'Compra de dólar/cripto para pagar a Meta. Não conta de novo.',
  distribuicao: 'Pagamento de lucro a um sócio. Vai para a Distribuição de Lucro.',
  saida: 'Custo da empresa (ferramenta, chip, equipe, imposto…).',
  transferencia: 'Dinheiro indo/vindo de outra conta da empresa. Não conta.',
}

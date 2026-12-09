// Anotações → Testes de Conexão: cada reconexão de chip com as variáveis do teste, para descobrir o que derruba os chips.
// O que o sistema já sabe (ficha do chip, hora da conexão no ChipFlow, queda, motivo, restrição) vem sozinho.
import { useMemo, useState } from 'react'
import { Badge, Button, Card, Empty, Field, Input, Modal, Select, Textarea } from '../components/ui'
import { useFlows } from '../components/flows'
import { celularLabel } from '../lib/constants'
import { useStore } from '../lib/store'
import {
  ETAPA, fichaDoChip, fmtMin, problemasDa, GRUPOS, labelDe, METODO, MOTIVO, PROBLEMA, REDE, REDE_USO, resultadoDe, riscoDe, SEGUNDO_PLANO, simNao, taxaQueda, useTestes,
} from '../lib/testes'
import { byChipNumber, cx, fmtDateTime, fmtPhone } from '../lib/utils'

const H = 3_600_000
const toInput = (v) => { const d = new Date(v ?? Date.now()); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16) }
const fromInput = (s) => (s ? new Date(s).toISOString() : null)
const nomeChip = (c) => c?.nickname || fmtPhone(c?.number) || '—'

// ================================================================= tela
export default function TestesConexaoView() {
  const { data } = useStore()
  const { lista } = useTestes()
  const [form, setForm] = useState(null) // { chips: [], conectado_em } | { teste }
  const [filtros, setFiltros] = useState({ etapa: '', rede: '', app: '', aparelho: '', metodo: '', conta: '', resultado: '' })
  const setF = (k) => (e) => setFiltros((f) => ({ ...f, [k]: e.target.value }))

  // toda conexão (Leona ou ChipFlow) já vira um teste "a preencher" sozinha, com a ficha e a hora prontas
  const aPreencher = useMemo(() => (lista ?? []).filter((t) => t.pendente).sort((a, b) => b.conectado_em.localeCompare(a.conectado_em)), [lista])
  const nomeDe = (t) => t.etiqueta || nomeChip(data.chips.find((c) => c.id === t.chip_id))

  const filtrada = useMemo(() => (lista ?? []).filter((t) =>
    (!filtros.etapa || t.etapa === filtros.etapa)
    && (!filtros.rede || t.rede_conexao === filtros.rede)
    && (!filtros.app || t.versao_app === filtros.app)
    && (!filtros.aparelho || t.aparelho_modelo === filtros.aparelho)
    && (!filtros.metodo || t.metodo === filtros.metodo)
    && (!filtros.conta || t.conta_chipflow === filtros.conta)
    && (!filtros.resultado || (filtros.resultado === 'caiu' ? !!t.caiu_em : filtros.resultado === 'nao_caiu' ? !t.caiu_em : t.pegou_restricao)))
    .sort((a, b) => b.conectado_em.localeCompare(a.conectado_em)), [lista, filtros])

  if (!lista) return <Empty>Carregando…</Empty>
  const versoesUsadas = [...new Set(lista.map((t) => t.versao_app).filter(Boolean))]
  const aparelhosUsados = [...new Set(lista.map((t) => t.aparelho_modelo).filter(Boolean))]

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-sm text-slate-400 flex-1 min-w-[260px]">
          Anote cada reconexão para descobrir o que derruba os chips. A ficha do chip, a hora da queda, o motivo e a restrição são preenchidos sozinhos.
        </p>
        <Button variant="primary" onClick={() => setForm({ chips: [], conectado_em: new Date().toISOString() })}>＋ Novo teste</Button>
      </div>

      {aPreencher.length > 0 && (
        <Card className="p-3 ring-amber-400/30">
          <div className="flex flex-wrap items-center gap-2 mb-2">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-amber-200 flex-1">A preencher · {aPreencher.length} conexões</h3>
            {aPreencher.length > 1 && (
              <Button size="sm" onClick={() => setForm({ testes: aPreencher })}>Preencher todas de uma vez</Button>
            )}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {aPreencher.slice(0, 60).map((t) => (
              <button key={t.id} onClick={() => setForm({ teste: t })}
                className="rounded-lg bg-white/5 hover:bg-white/10 ring-1 ring-white/10 px-2 py-1 text-xs text-left">
                <b>{nomeDe(t)}</b> <span className="text-slate-400">conectou {fmtDateTime(t.conectado_em)}{t.plataforma ? ' · ' + t.plataforma : ''}{t.caiu_em ? ' · já caiu' : ''}</span>
              </button>
            ))}
          </div>
        </Card>
      )}

      <Resumo lista={lista} />

      <div>
        <div className="flex flex-wrap items-end gap-2 mb-3">
          <Field label="Etapa" className="w-48"><Select value={filtros.etapa} onChange={setF('etapa')} options={[{ value: '', label: 'Todas' }, ...ETAPA]} /></Field>
          <Field label="Rede" className="w-32"><Select value={filtros.rede} onChange={setF('rede')} options={[{ value: '', label: 'Todas' }, ...REDE]} /></Field>
          <Field label="Versão do app" className="w-52"><Select value={filtros.app} onChange={setF('app')} options={[{ value: '', label: 'Todas' }, ...versoesUsadas]} /></Field>
          <Field label="Aparelho" className="w-40"><Select value={filtros.aparelho} onChange={setF('aparelho')} options={[{ value: '', label: 'Todos' }, ...aparelhosUsados]} /></Field>
          <Field label="Método" className="w-48"><Select value={filtros.metodo} onChange={setF('metodo')} options={[{ value: '', label: 'Todos' }, ...METODO]} /></Field>
          <Field label="Conta do ChipFlow" className="w-40"><Select value={filtros.conta} onChange={setF('conta')} options={[{ value: '', label: 'Todas' }, ...new Set(lista.map((t) => t.conta_chipflow).filter(Boolean))]} /></Field>
          <Field label="Resultado" className="w-40"><Select value={filtros.resultado} onChange={setF('resultado')}
            options={[{ value: '', label: 'Todos' }, { value: 'caiu', label: 'Caiu' }, { value: 'nao_caiu', label: 'Não caiu' }, { value: 'restricao', label: 'Restrição' }]} /></Field>
          <span className="text-xs text-slate-500 pb-3">{filtrada.length} de {lista.length} testes</span>
        </div>
        <ListaTestes testes={filtrada} onEdit={(t) => setForm({ teste: t })} />
      </div>

      {form && <TesteForm inicial={form} onClose={() => setForm(null)} />}
    </div>
  )
}

// ================================================================= resumo comparando os grupos
function Resumo({ lista }) {
  const geral = [1, 24, 72].map((h) => taxaQueda(lista, h))
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        <Card className="p-3"><div className="text-xs text-slate-400">Testes</div><div className="text-2xl font-semibold tabular-nums">{lista.length}</div></Card>
        {[1, 24, 72].map((h, i) => (
          <Card key={h} className="p-3">
            <div className="text-xs text-slate-400">Caíram em {h}h</div>
            <div className="text-2xl font-semibold tabular-nums">{geral[i].pct ?? '—'}{geral[i].pct != null && '%'}</div>
            <div className="text-[11px] text-slate-500">{geral[i].caiu} de {geral[i].n} com resposta{geral[i].aguardando > 0 && ` · ${geral[i].aguardando} aguardando`}</div>
          </Card>
        ))}
      </div>
      <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-2">
        {GRUPOS.map((g) => <TabelaGrupo key={g.key} grupo={g} lista={lista} />)}
      </div>
      <p className="text-[11px] text-slate-500">
        A % só conta os testes que já têm resposta naquele prazo (caíram, ou estão conectados há mais tempo que isso). Com menos de 5 testes num grupo, o número ainda é só um indício.
      </p>
    </div>
  )
}

function TabelaGrupo({ grupo, lista }) {
  const linhas = useMemo(() => {
    const m = new Map()
    for (const t of lista) { const k = grupo.get(t); (m.get(k) ?? m.set(k, []).get(k)).push(t) }
    return [...m.entries()].map(([k, ts]) => ({ k, n: ts.length, taxas: [1, 24, 72].map((h) => taxaQueda(ts, h)) }))
      .sort((a, b) => (a.k === '—') - (b.k === '—') || (grupo.ordem ? grupo.ordem.indexOf(a.k) - grupo.ordem.indexOf(b.k) : b.n - a.n))
  }, [grupo, lista])
  const cor = (p) => (p == null ? 'text-slate-600' : p >= 60 ? 'text-red-300' : p >= 30 ? 'text-amber-200' : 'text-emerald-300')
  return (
    <Card className="p-3">
      <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-2">{grupo.label}</h4>
      <table className="w-full text-sm">
        <thead><tr className="text-[11px] text-slate-500"><th className="text-left font-normal">Grupo</th><th className="font-normal">n</th><th className="font-normal">1h</th><th className="font-normal">24h</th><th className="font-normal">72h</th></tr></thead>
        <tbody>
          {linhas.map((l) => (
            <tr key={l.k} className={cx('border-t border-white/5', l.k === '—' && 'text-slate-500')}>
              <td className="py-1 pr-2 truncate max-w-[160px]" title={l.k}>{l.k === '—' ? 'Não anotado' : l.k}</td>
              <td className="text-center tabular-nums text-slate-400">{l.n}</td>
              {l.taxas.map((t, i) => (
                <td key={i} className={cx('text-center tabular-nums', cor(t.pct))} title={`${t.caiu} de ${t.n} caíram${t.aguardando ? ` · ${t.aguardando} aguardando` : ''}`}>{t.pct == null ? '—' : t.pct + '%'}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  )
}

// ================================================================= lista
export function ListaTestes({ testes, onEdit, semChip }) {
  const { data } = useStore()
  const flows = useFlows()
  if (!testes.length) return <Empty>Nenhum teste anotado.</Empty>
  return (
    <div className="space-y-1.5">
      {testes.map((t) => {
        const r = resultadoDe(t)
        const chip = data.chips.find((c) => c.id === t.chip_id)
        return (
          <div key={t.id} className="rounded-xl bg-white/[.03] ring-1 ring-white/10 px-3 py-2 text-sm flex flex-wrap items-center gap-x-3 gap-y-1">
            {!semChip && (
              <button className="font-semibold hover:text-sky-300 min-w-[120px] text-left" onClick={() => chip && flows.openDetail(chip)} title="Abrir o chip">
                {t.etiqueta || fmtPhone(t.numero) || '—'}
              </button>
            )}
            <span className="text-slate-400 tabular-nums">{fmtDateTime(t.conectado_em)}</span>
            {t.etapa && <Badge tone={t.etapa === 'whatsapp' ? 'green' : t.etapa === 'leona' ? 'violet' : 'sky'}>{labelDe(ETAPA, t.etapa)}</Badge>}
            {t.pendente && <Badge tone="amber">A preencher</Badge>}
            <Badge tone={r.tone}>{r.label}</Badge>
            {t.motivo_queda && <Badge tone="red">{MOTIVO[t.motivo_queda] ?? t.motivo_queda}</Badge>}
            {t.pegou_restricao && t.caiu_em && <Badge tone="red">Caiu em {fmtMin(t.minutos_ate_cair)}</Badge>}
            {t.pediu_analise && <Badge tone="orange">Pediu análise</Badge>}
            <span className="flex flex-wrap gap-1 text-[11px]">
              {t.rede_conexao && <Badge>{labelDe(REDE, t.rede_conexao)}{t.rede_uso && t.rede_uso !== t.rede_conexao ? ' → ' + labelDe(REDE_USO, t.rede_uso) : ''}</Badge>}
              {t.versao_app && <Badge>{t.versao_app}</Badge>}
              {t.aparelho_modelo && <Badge>{t.aparelho_modelo}</Badge>}
              {t.metodo && <Badge>{labelDe(METODO, t.metodo)}</Badge>}
              {t.app_segundo_plano && <Badge>{labelDe(SEGUNDO_PLANO, t.app_segundo_plano)}</Badge>}
              {t.trocou_aparelho && <Badge tone="violet">Trocou aparelho</Badge>}
              {t.problema_conexao && t.problema_conexao !== 'nenhum' && <Badge tone="yellow">{labelDe(problemasDa(t.etapa), t.problema_conexao)}</Badge>}
              {t.lote_qtd > 1 && <Badge tone="sky">Lote de {t.lote_qtd}</Badge>}
              {t.dados_incertos && <Badge tone="amber">≈ incerto</Badge>}
            </span>
            <span className="text-[11px] text-slate-500">
              {t.conta_chipflow && `ChipFlow ${t.conta_chipflow} · `}{t.celular && `${celularLabel(t.celular)} · `}
              {t.quedas_antes != null && `${t.quedas_antes} queda(s) antes`}{t.descanso_min != null && ` · descansou ${fmtMin(t.descanso_min)}`}
              {t.bloqueado_min > 0 && ` · ${fmtMin(t.bloqueado_min)} em restrição/análise`}
            </span>
            <Button size="sm" className="ml-auto" onClick={() => onEdit(t)}>Editar</Button>
          </div>
        )
      })}
    </div>
  )
}

/** Testes de um chip (aba "Testes" no histórico do chip) */
export function TestesDoChip({ chip }) {
  const { lista } = useTestes() ?? {}
  const [form, setForm] = useState(null)
  const meus = (lista ?? []).filter((t) => t.chip_id === chip.id)
  return (
    <div className="space-y-2">
      <Button size="sm" onClick={() => setForm({ chips: [chip.id], conectado_em: new Date().toISOString() })}>＋ Novo teste deste chip</Button>
      <ListaTestes testes={meus} semChip onEdit={(t) => setForm({ teste: t })} />
      {form && <TesteForm inicial={form} onClose={() => setForm(null)} />}
    </div>
  )
}

// ================================================================= formulário
const VAZIO = {
  etapa: '',
  conta_chipflow: '',
  aparelho_modelo: '', versao_app: '', trocou_aparelho: null,
  rede_conexao: '', rede_uso: '', wifi_nome: '',
  metodo: '', problema_conexao: 'nenhum', intervalo_min: '',
  app_segundo_plano: '', economia_bateria: null, na_tomada: null, dados_segundo_plano: null,
  instabilidade_aviso: null, instabilidade_texto: '', dados_incertos: false,
  caiu_em: '', motivo_queda: '', pediu_analise: false, pediu_nova_analise_antes: null, pegou_restricao: false, conectado_sem_funcionar: false,
  observacoes: '',
}

function TesteForm({ inicial, onClose }) {
  const { data } = useStore()
  const { act, versoes, aparelhos, lista } = useTestes()
  const varios = inicial.testes // preencher várias conexões pendentes de uma vez
  const edit = inicial.teste ?? varios?.[0]
  const [chipIds, setChipIds] = useState(edit ? [edit.chip_id].filter(Boolean) : inicial.chips)
  const [quando, setQuando] = useState(toInput(edit?.conectado_em ?? inicial.conectado_em))
  const [f, setFv] = useState(() => {
    if (!edit || varios) return VAZIO // vários de uma vez: começa em branco, só grava o que for tocado
    const o = { ...VAZIO }
    for (const k of Object.keys(VAZIO)) o[k] = edit[k] ?? VAZIO[k]
    o.caiu_em = edit.caiu_em ? toInput(edit.caiu_em) : ''
    return o
  })
  const [busca, setBusca] = useState('')
  const [salvando, setSalvando] = useState(false)
  const set = (k) => (e) => setFv((x) => ({ ...x, [k]: e.target.value }))
  const chk = (k) => (e) => setFv((x) => ({ ...x, [k]: e.target.checked }))
  const pick = (k) => (v) => setFv((x) => ({ ...x, [k]: v }))
  const wa = f.etapa === 'whatsapp'
  // último teste já preenchido: um toque copia as variáveis da montagem (o que costuma se repetir)
  const ultimo = useMemo(() => (lista ?? []).filter((t) => !t.pendente && t.id !== edit?.id && (t.rede_conexao || t.versao_app || t.metodo || t.aparelho_modelo))
    .sort((a, b) => b.conectado_em.localeCompare(a.conectado_em))[0], [lista, edit])
  function igualAoUltimo() {
    const campos = ['etapa', 'conta_chipflow', 'aparelho_modelo', 'versao_app', 'rede_conexao', 'rede_uso', 'wifi_nome', 'metodo', 'app_segundo_plano', 'economia_bateria', 'na_tomada', 'dados_segundo_plano']
    setFv((x) => ({ ...x, ...Object.fromEntries(campos.map((k) => [k, ultimo[k] ?? VAZIO[k]])) }))
  }

  const chips = useMemo(() => [...data.chips].filter((c) => c.status !== 'perdido').sort(byChipNumber), [data.chips])
  const achados = busca.trim()
    ? chips.filter((c) => (c.nickname + ' ' + c.number).toLowerCase().includes(busca.trim().toLowerCase()) && !chipIds.includes(c.id)).slice(0, 8)
    : []
  const selecionados = chipIds.map((id) => data.chips.find((c) => c.id === id)).filter(Boolean)
  const lote = selecionados.length > 1
  const [mexeuHora, setMexeuHora] = useState(!!edit || inicial.chips.length > 0)
  // ao escolher o chip, a hora vem do registro do ChipFlow / Leona (última conexão nas últimas 12h)
  function adicionar(c) {
    setChipIds((x) => [...x, c.id]); setBusca('')
    if (mexeuHora || chipIds.length) return
    const anotado = (e) => (lista ?? []).some((t) => t.chip_id === c.id && Math.abs(new Date(t.conectado_em) - new Date(e.created_at)) < 15 * 60_000)
    const ev = data.events.filter((e) => e.chip_id === c.id && ['to_stock', 'reconnected'].includes(e.type) && Date.now() - new Date(e.created_at).getTime() < 12 * H && !anotado(e))
      .sort((a, b) => b.created_at.localeCompare(a.created_at))[0]
    if (ev) setQuando(toInput(ev.created_at))
  }

  async function salvar() {
    setSalvando(true)
    try {
      const base = {
        ...f,
        trocou_aparelho: f.trocou_aparelho, rede_conexao: f.rede_conexao || null, rede_uso: f.rede_uso || null, metodo: f.metodo || null,
        problema_conexao: f.problema_conexao || null, app_segundo_plano: f.app_segundo_plano || null,
        aparelho_modelo: f.aparelho_modelo.trim() || null, versao_app: f.versao_app.trim() || null, wifi_nome: f.wifi_nome.trim() || null,
        instabilidade_texto: f.instabilidade_texto.trim() || null, observacoes: f.observacoes.trim() || null,
        motivo_queda: f.motivo_queda || null, caiu_em: fromInput(f.caiu_em), conta_chipflow: f.conta_chipflow || null,
        intervalo_min: f.intervalo_min === '' ? null : Number(f.intervalo_min),
        etapa: f.etapa || null,
        ...(f.etapa === 'whatsapp' && { metodo: null, conta_chipflow: null }),
        ...(f.etapa === 'leona' && { conta_chipflow: null }),
        ...(f.etapa === 'whatsapp' && f.problema_conexao === 'qr_nao_carregou' && { problema_conexao: 'nenhum' }),
      }
      if (varios) {
        const loteId = crypto.randomUUID()
        delete base.caiu_em; delete base.motivo_queda; delete base.pediu_analise; delete base.pegou_restricao
        const tocados = Object.fromEntries(Object.entries(base).filter(([k, v]) => v != null && v !== '' && v !== false && !(k === 'problema_conexao' && v === 'nenhum')))
        for (const t of varios) await act.atualizar(t.id, { ...tocados, pendente: false, lote_id: loteId, lote_qtd: varios.length })
      } else if (edit) {
        await act.atualizar(edit.id, { ...base, pendente: false, conectado_em: fromInput(quando) })
      } else {
        const loteId = lote ? crypto.randomUUID() : null
        // a queda / motivo / restrição chegam sozinhos; no teste novo só vão se alguém marcou à mão
        if (!base.caiu_em) delete base.caiu_em
        if (!base.motivo_queda) delete base.motivo_queda
        await act.criar(selecionados.map((c) => ({
          ...base, chip_id: c.id,
          conectado_em: inicial.horarios?.[c.id] ?? fromInput(quando),
          lote_id: loteId, lote_qtd: lote ? selecionados.length : null,
        })))
      }
      onClose()
    } catch { /* toast já mostrou */ } finally { setSalvando(false) }
  }
  async function apagar() {
    if (!window.confirm('Apagar este teste? Não dá para desfazer.')) return
    await act.excluir(edit.id); onClose()
  }

  return (
    <Modal open wide onClose={onClose} title={varios ? `Preencher ${varios.length} conexões de uma vez` : edit ? `Teste · ${edit.etiqueta || fmtPhone(edit.numero)}` : lote ? `Novo lote · ${selecionados.length} chips` : 'Novo teste de conexão'}
      footer={<>
        {edit && !varios && <Button size="sm" variant="ghost" className="mr-auto text-red-300" onClick={apagar}>Apagar</Button>}
        {ultimo && <Button size="sm" className={edit && !varios ? '' : 'mr-auto'} onClick={igualAoUltimo} title="Copia conta, aparelho, app, rede, método e comportamento do último teste preenchido">Igual ao último</Button>}
        <Button onClick={onClose}>Cancelar</Button>
        <Button variant="primary" disabled={salvando || (!edit && !selecionados.length)} onClick={salvar}>{salvando ? 'Salvando…' : 'Salvar'}</Button>
      </>}>
      <div className="space-y-5">
        {/* ---------------- chip(s) */}
        <Secao titulo="O que está sendo feito">
          <Field className="col-span-full" hint={f.etapa ? undefined : 'Escolha para ver só as perguntas que valem para esta etapa'}>
            <Opcoes value={f.etapa} onChange={pick('etapa')} opcoes={ETAPA} />
          </Field>
        </Secao>

        <Secao titulo={edit ? 'Chip' : 'Chip(s) — escolha um ou vários (lote)'}>
          {!edit && (
            <div className="relative col-span-full">
              <Input placeholder="Buscar chip pela etiqueta ou número (ex.: TIM 51)" value={busca} onChange={(e) => setBusca(e.target.value)} autoFocus={!chipIds.length} />
              {achados.length > 0 && (
                <div className="absolute z-10 mt-1 w-full rounded-xl bg-[#1a1a1a] ring-1 ring-white/10 p-1 max-h-64 overflow-y-auto">
                  {achados.map((c) => (
                    <button key={c.id} onClick={() => adicionar(c)} className="w-full text-left rounded-lg px-2 py-1.5 text-sm hover:bg-white/10">
                      <b>{nomeChip(c)}</b> <span className="text-slate-500">{fmtPhone(c.number)} · {c.platform}{c.chipflow_account ? ' ' + c.chipflow_account : ''}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
          <div className="col-span-full space-y-2">
            {varios && <p className="text-xs text-slate-400">{varios.map((t) => (t.etiqueta || '—') + ' (' + fmtDateTime(t.conectado_em) + ')').join(' · ')}</p>}
            {!varios && selecionados.map((c) => (
              <FichaPrevia key={c.id} chip={c} em={inicial.horarios?.[c.id] ?? fromInput(quando)} teste={edit}
                onRemove={edit ? null : () => setChipIds((x) => x.filter((id) => id !== c.id))} />
            ))}
          </div>
          {!inicial.horarios && !varios && (
            <Field label={wa ? 'Logado em' : 'Conectado em'} hint={edit || wa ? undefined : 'Já vem com a hora em que o ChipFlow / Leona viu o chip conectar, quando ela existe.'}>
              <Input type="datetime-local" value={quando} onChange={(e) => { setQuando(e.target.value); setMexeuHora(true) }} />
            </Field>
          )}
          {(!f.etapa || f.etapa === 'chipflow') && <Field label="Conectado em qual ChipFlow" hint="Sem marcar = a conta que a sincronização registrou">
            <Opcoes value={f.conta_chipflow} onChange={pick('conta_chipflow')}
              opcoes={[...new Set(['Vinícius', 'UGW', ...data.chips.map((c) => c.chipflow_account).filter(Boolean)])].map((v) => ({ value: v, label: v }))} />
          </Field>}
          {lote && <Field label="Intervalo entre os chips (min)"><Input type="number" min="0" value={f.intervalo_min} onChange={set('intervalo_min')} /></Field>}
        </Secao>

        {/* ---------------- aparelho e app */}
        <Secao titulo="Aparelho e app">
          <Field label="Aparelho" hint="Toque num já usado ou digite um novo">
            {aparelhos.length > 0 && <Opcoes value={f.aparelho_modelo} onChange={pick('aparelho_modelo')} opcoes={aparelhos.map((v) => ({ value: v, label: v }))} />}
            <Input className="mt-1" list="tc-aparelhos" placeholder="Outro… ex.: iPhone XR" value={f.aparelho_modelo} onChange={set('aparelho_modelo')} />
          </Field>
          <Field label="Versão do app" hint="Toque numa ou digite uma nova">
            <Opcoes value={f.versao_app} onChange={pick('versao_app')} opcoes={versoes.map((v) => ({ value: v, label: v }))} />
            <Input className="mt-1" list="tc-versoes" value={f.versao_app} onChange={set('versao_app')} placeholder="Outra…" />
          </Field>
          <Field label={wa ? 'Trocou de aparelho desde o último login?' : 'Trocou de aparelho desde a última conexão?'}><SimNao value={f.trocou_aparelho} onChange={pick('trocou_aparelho')} /></Field>
          <datalist id="tc-aparelhos">{aparelhos.map((a) => <option key={a} value={a} />)}</datalist>
          <datalist id="tc-versoes">{versoes.map((v) => <option key={v} value={v} />)}</datalist>
        </Secao>

        {/* ---------------- rede */}
        <Secao titulo="Rede">
          <Field label={wa ? 'Rede na hora de logar' : 'Rede na hora de conectar'}><Opcoes value={f.rede_conexao} onChange={(v) => setFv((x) => ({ ...x, rede_conexao: v, rede_uso: x.rede_uso || v }))} opcoes={REDE} /></Field>
          <Field label="Rede durante o uso"><Opcoes value={f.rede_uso} onChange={pick('rede_uso')} opcoes={REDE_USO} /></Field>
          {(f.rede_conexao === 'wifi' || f.rede_uso !== '4g') && f.rede_uso !== '' && (
            <Field label="Nome do Wi-Fi (se houver mais de um)"><Input value={f.wifi_nome} onChange={set('wifi_nome')} /></Field>
          )}
        </Secao>

        {/* ---------------- como conectou */}
        <Secao titulo={wa ? 'Como logou' : 'Como conectou'}>
          {!wa && <Field label="Método"><Opcoes value={f.metodo} onChange={(v) => setFv((x) => ({ ...x, metodo: v }))} opcoes={METODO} /></Field>}
          <Field label={wa ? 'Problema ao logar' : 'Problema na conexão'}><Opcoes value={f.problema_conexao} onChange={(v) => setFv((x) => ({ ...x, problema_conexao: v || 'nenhum' }))} opcoes={problemasDa(f.etapa)} /></Field>
        </Secao>

        {/* ---------------- comportamento do app */}
        <Secao titulo="Comportamento do app">
          <Field label="App"><Opcoes value={f.app_segundo_plano} onChange={(v) => setFv((x) => ({ ...x, app_segundo_plano: v }))} opcoes={SEGUNDO_PLANO} /></Field>
          <Field label="Economia de bateria ligada?"><SimNao value={f.economia_bateria} onChange={pick('economia_bateria')} /></Field>
          <Field label="Na tomada?"><SimNao value={f.na_tomada} onChange={pick('na_tomada')} /></Field>
          <Field label="Dados em segundo plano permitidos?"><SimNao value={f.dados_segundo_plano} onChange={pick('dados_segundo_plano')} /></Field>
        </Secao>

        {/* ---------------- contexto e resultado */}
        <Secao titulo="Contexto e resultado">
          <Field label="Aviso de instabilidade?"><SimNao value={f.instabilidade_aviso} onChange={pick('instabilidade_aviso')} /></Field>
          {f.instabilidade_aviso && <Field label="Qual aviso?"><Input value={f.instabilidade_texto} onChange={set('instabilidade_texto')} /></Field>}
          <Field label={wa ? 'Pediu nova análise antes de logar?' : 'Pediu nova análise antes de reconectar?'}><SimNao value={f.pediu_nova_analise_antes} onChange={pick('pediu_nova_analise_antes')} /></Field>
          {edit && !varios && (
            <>
              <Field label="Caiu em" hint="Preenchido sozinho quando o chip cai"><Input type="datetime-local" value={f.caiu_em} onChange={set('caiu_em')} /></Field>
              <Field label={wa ? 'Motivo (se deslogou)' : 'Motivo da queda'} hint={wa ? undefined : 'Vem do aviso do ChipFlow'}>
                <Opcoes value={f.motivo_queda} onChange={pick('motivo_queda')} opcoes={Object.entries(MOTIVO).map(([value, label]) => ({ value, label }))} />
              </Field>
            </>
          )}
          <div className="col-span-full flex flex-wrap gap-x-5 gap-y-2 text-sm">
            <Check label="Conectado mas sem funcionar" checked={f.conectado_sem_funcionar} onChange={chk('conectado_sem_funcionar')} />
            {edit && !varios && <Check label="Pediu análise" checked={f.pediu_analise} onChange={chk('pediu_analise')} />}
            {edit && !varios && <Check label="Pegou restrição" checked={f.pegou_restricao} onChange={chk('pegou_restricao')} />}
            <Check label="Alguma informação é de memória / incerta" checked={f.dados_incertos} onChange={chk('dados_incertos')} />
          </div>
          <Field label="Observações" className="col-span-full"><Textarea value={f.observacoes} onChange={set('observacoes')} /></Field>
          {edit && !varios && <p className="col-span-full text-[11px] text-slate-500">Anotado por {edit.criado_por_nome || '—'} em {fmtDateTime(edit.created_at)}.</p>}
        </Secao>
      </div>
    </Modal>
  )
}

/** Prévia do que o sistema já sabe do chip + aviso de risco */
function FichaPrevia({ chip, em, teste, onRemove }) {
  const { data } = useStore()
  const fx = teste ?? fichaDoChip(chip, data.events, data.chips, em)
  const risco = !teste && riscoDe(fx)
  const contas = fx.total_chipflow_momento && Object.entries(fx.total_chipflow_momento).map(([k, n]) => `${k} ${n}`).join(' · ')
  return (
    <div className={cx('rounded-xl ring-1 px-3 py-2 text-xs', risco ? 'bg-red-500/10 ring-red-500/40' : 'bg-white/[.03] ring-white/10')}>
      <div className="flex items-center gap-2 mb-1">
        <b className="text-sm">{nomeChip(chip)}</b>
        <span className="text-slate-500">{fmtPhone(chip.number)}</span>
        {onRemove && <button onClick={onRemove} className="ml-auto text-slate-500 hover:text-white text-base leading-none" aria-label="Tirar">×</button>}
      </div>
      <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-slate-300">
        <span>ChipFlow: <b>{fx.conta_chipflow || '—'}</b></span>
        <span>Celular: <b>{fx.celular ? celularLabel(fx.celular) : '—'}</b></span>
        <span>Aquecendo: <b>{fx.dias_aquecimento ?? '—'} dias</b></span>
        <span>Quedas antes: <b>{fx.quedas_antes ?? 0}</b></span>
        <span>Última queda: <b>{fx.ultima_queda_em ? fmtDateTime(fx.ultima_queda_em) : '—'}</b></span>
        <span>Parado: <b>{fx.horas_parado != null ? fmtMin(fx.horas_parado * 60) : '—'}</b></span>
        <span>Análise antes: <b>{simNao(fx.teve_analise)}</b></span>
        <span>Restrição antes: <b>{simNao(fx.teve_restricao)}</b></span>
        <span>Perdido antes: <b>{simNao(fx.teve_perdido)}</b></span>
        <span title="Tempo sem conexão nenhuma, com o WhatsApp em pé, desde a última conexão">Descansou: <b>{fx.descanso_min != null ? fmtMin(fx.descanso_min) : '—'}</b></span>
        {fx.bloqueado_min > 0 && <span>Em restrição/análise: <b>{fmtMin(fx.bloqueado_min)}</b></span>}
        {contas && <span>No ChipFlow agora: <b>{contas}</b></span>}
      </div>
      {risco && (
        <p className="mt-1.5 text-red-200 font-medium">⚠ Atenção: risco de restrição ({risco.join(' e ')}) — recomendado descansar pelo menos 1 dia.</p>
      )}
    </div>
  )
}

function Secao({ titulo, children }) {
  return (
    <section>
      <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-2">{titulo}</h3>
      <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">{children}</div>
    </section>
  )
}
function Opcoes({ value, onChange, opcoes }) {
  return (
    <div className="flex flex-wrap gap-1">
      {opcoes.map((o) => (
        <button key={o.value} type="button" onClick={() => onChange(value === o.value ? '' : o.value)}
          className={cx('rounded-lg px-3 py-2 text-sm ring-1 min-h-[40px]', value === o.value ? 'bg-white text-black ring-white font-semibold' : 'bg-white/5 ring-white/10 text-slate-300 hover:bg-white/10')}>
          {o.label}
        </button>
      ))}
    </div>
  )
}
function SimNao({ value, onChange }) {
  return <Opcoes value={value} onChange={(v) => onChange(v === '' ? null : v)} opcoes={[{ value: true, label: 'Sim' }, { value: false, label: 'Não' }]} />
}
function Check({ label, checked, onChange }) {
  return <label className="inline-flex items-center gap-2 cursor-pointer"><input type="checkbox" className="accent-white h-4 w-4" checked={!!checked} onChange={onChange} />{label}</label>
}

// Pauta de Criação: a página public/pauta/index.html num iframe, ligada ao banco por src/lib/pauta.js.
// Dono/sócios veem também o painel "Equipe de criação" (links de convite e quem já entrou).
import { useEffect, useState } from 'react'
import { Button } from '../components/ui'
import { equipeCriacao, ligarPauta } from '../lib/pauta'
import { IS_DEMO } from '../lib/store'
import { cx } from '../lib/utils'

// eslint-disable-next-line no-undef
const PAUTA_SRC = `./pauta/index.html?v=${typeof __BUILD__ === 'undefined' ? Date.now() : __BUILD__}`
const PAPEL = { copy: 'Copywriter', edicao: 'Editora (vídeo)' }

export function PautaFrame({ id, podeEditar, nome, altura }) {
  const [pronto, setPronto] = useState(false)
  useEffect(() => { const sair = ligarPauta({ id, podeEditar, nome }); setPronto(true); return sair }, [id, podeEditar, nome])
  if (!pronto) return null
  return (
    <iframe title="Pauta de Criação" src={PAUTA_SRC}
      className="block w-full rounded-2xl bg-[#141517] ring-1 ring-white/10"
      style={{ height: altura, minHeight: 480 }} />
  )
}

export default function PautaView({ user, nome }) {
  const [abrir, setAbrir] = useState(false)
  return (
    <div className="space-y-2">
      <div className="flex justify-end">
        <Button size="sm" onClick={() => setAbrir((x) => !x)}>👥 Equipe de criação</Button>
      </div>
      {abrir && <EquipeCriacao />}
      <PautaFrame id={user.id} podeEditar nome={nome}
        altura="calc(100dvh - 56px - 64px)" />
      {IS_DEMO && <p className="px-1 text-xs text-slate-500">Modo demonstração: a Pauta guarda só neste navegador.</p>}
    </div>
  )
}

function EquipeCriacao() {
  const [lista, setLista] = useState(null)
  const [codigo, setCodigo] = useState(null)
  const [msg, setMsg] = useState('')
  const recarregar = () => {
    equipeCriacao.listar().then(setLista).catch((e) => setMsg(e.message))
    equipeCriacao.convite().then(setCodigo).catch((e) => setMsg(e.message))
  }
  useEffect(recarregar, [])
  const base = window.location.origin + window.location.pathname
  const link = (papel) => (codigo ? `${base}?criacao=${encodeURIComponent(codigo)}&papel=${papel}` : '')
  const copiar = async (t) => { try { await navigator.clipboard.writeText(t); setMsg('Link copiado ✔ Mande para ela pelo WhatsApp.') } catch { setMsg('Não deu para copiar: selecione o link e copie.') } }
  const trocar = async () => {
    if (!confirm('Trocar o código? Os links antigos param de funcionar (quem já entrou continua entrando).')) return
    try { setCodigo(await equipeCriacao.novoConvite()); setMsg('Código trocado.') } catch (e) { setMsg(e.message) }
  }
  const mudar = async (m, patch) => { try { await equipeCriacao.mudar(m.user_id, patch); recarregar() } catch (e) { setMsg(e.message) } }
  const remover = async (m) => {
    if (!confirm(`Tirar ${m.nome} da Pauta? Ela não consegue mais entrar.`)) return
    try { await equipeCriacao.remover(m.user_id); recarregar() } catch (e) { setMsg(e.message) }
  }
  return (
    <div className="rounded-2xl bg-white/[.03] ring-1 ring-white/10 p-4 space-y-4 text-sm">
      <div>
        <h3 className="font-semibold">Convidar para a Pauta</h3>
        <p className="text-xs text-slate-400 mt-1">Quem entra por estes links vê <b>só a Pauta de Criação</b>: nenhuma outra parte da Central. Ela cria a conta com o e-mail dela e uma senha.</p>
        <div className="mt-3 grid gap-2 md:grid-cols-2">
          {['copy', 'edicao'].map((p) => (
            <div key={p} className="rounded-xl bg-black/30 ring-1 ring-white/10 p-3 space-y-2">
              <div className="font-medium">{PAPEL[p]}</div>
              <input readOnly value={link(p) || 'Carregando…'} onFocus={(e) => e.target.select()}
                className="w-full rounded-lg bg-white/5 ring-1 ring-white/10 px-2 py-1.5 text-xs text-slate-300" />
              <Button size="sm" variant="primary" disabled={!codigo} onClick={() => copiar(link(p))}>Copiar link</Button>
            </div>
          ))}
        </div>
        <button type="button" onClick={trocar} className="mt-2 text-xs text-slate-500 underline hover:text-slate-300">Trocar o código dos links</button>
      </div>
      <div>
        <h3 className="font-semibold">Quem já entrou</h3>
        {lista === null ? <p className="text-xs text-slate-500 mt-1">Carregando…</p>
          : !lista.length ? <p className="text-xs text-slate-500 mt-1">Ninguém ainda. Mande um dos links acima.</p>
          : (
            <ul className="mt-2 divide-y divide-white/5">
              {lista.map((m) => (
                <li key={m.user_id} className={cx('flex flex-wrap items-center gap-2 py-2', !m.ativo && 'opacity-50')}>
                  <span className="font-medium">{m.nome}</span>
                  <span className="text-xs text-slate-500">{m.email}</span>
                  <select value={m.papel} onChange={(e) => mudar(m, { papel: e.target.value })}
                    className="ml-auto rounded-lg bg-white/5 ring-1 ring-white/10 px-2 py-1 text-xs">
                    <option value="copy">{PAPEL.copy}</option><option value="edicao">{PAPEL.edicao}</option>
                  </select>
                  <Button size="sm" onClick={() => mudar(m, { ativo: !m.ativo })}>{m.ativo ? 'Bloquear' : 'Liberar'}</Button>
                  <Button size="sm" onClick={() => remover(m)}>Tirar</Button>
                </li>
              ))}
            </ul>
          )}
      </div>
      {msg && <p className="text-xs text-emerald-300">{msg}</p>}
    </div>
  )
}

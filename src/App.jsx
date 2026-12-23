import { useEffect, useState } from 'react'
import { FlowsProvider, useFlows } from './components/flows'
import { Button, Input } from './components/ui'
import { descansoAcabou, DISCARDED, inDescanso, STATUS, STATUSES } from './lib/constants'
import { backend, IS_DEMO, StoreProvider, useStore } from './lib/store'
import { cx } from './lib/utils'
import ChipsView from './views/ChipsView'
import Dashboard from './views/Dashboard'
import HistoryView from './views/HistoryView'
import NumbersView from './views/NumbersView'
import QuedasView from './views/QuedasView'
import QuedasPausasView from './views/QuedasPausasView'
import WarmingView from './views/WarmingView'
import StrongView from './views/StrongView'
import QuebraGalhoView from './views/QuebraGalhoView'
import DescansoView from './views/DescansoView'
import DescansandoView from './views/DescansandoView'
import SettingsView from './views/SettingsView'
import VistosView from './views/VistosView'
import EmailsView from './views/EmailsView'
import { AvisoCodigos, EmailsProvider, useEmails } from './lib/emails'
import { LeonaErrosProvider, useLeonaErros } from './lib/leonaErros'
import LeonaErrosView from './views/LeonaErrosView'
import { AgendaProvider, useAgenda } from './lib/agenda'
import AgendaView from './views/AgendaView'
import PostitsView from './views/PostitsView'
import RotinasView from './views/RotinasView'
import TestesConexaoView from './views/TestesConexaoView'
import FrotaView from './views/FrotaView'
import ChipErrosView from './views/ChipErrosView'
import MineracaoView, { MineradorView, SwipeView } from './views/MineracaoView'
import PautaView, { PautaFrame } from './views/PautaView'
import { entrarNaCriacao } from './lib/pauta'
import { useFrota } from './lib/frota'
import { TestesProvider } from './lib/testes'
import { FinanceProvider, useFinance } from './lib/finance'
import { usePref } from './lib/prefs'
import VisaoGeral from './views/finance/VisaoGeral'
import Lancamentos from './views/finance/Lancamentos'
import Faturamento from './views/finance/Faturamento'
import Banco from './views/finance/Banco'
import Metas from './views/finance/Metas'
import Lucro from './views/finance/Lucro'
import Caixa from './views/finance/Caixa'

// guarda o código de convite do link (?convite=...) até o login terminar
const params = new URLSearchParams(window.location.search)
if (params.get('convite')) localStorage.setItem('cc-invite', params.get('convite'))
// nome do sócio no link de convite (?convite=...&nome=João) — vira o nome dele no app
if (params.get('nome') && !params.get('criacao')) localStorage.setItem('cc-invite-name', params.get('nome'))
// convite da equipe de criação (?criacao=<código>&papel=copy|edicao): ela entra só na Pauta de Criação
if (params.get('criacao')) {
  localStorage.setItem('cc-criacao', params.get('criacao'))
  localStorage.setItem('cc-criacao-papel', params.get('papel') === 'edicao' ? 'edicao' : 'copy')
  if (params.get('nome')) localStorage.setItem('cc-criacao-nome', params.get('nome'))
  localStorage.removeItem('cc-invite'); localStorage.removeItem('cc-invite-name')
}
// voltou pelo link de "Esqueci minha senha" → depois de entrar, o app pede a senha nova
if (params.get('recuperar')) {
  sessionStorage.setItem('cc-recover', '1')
  params.delete('recuperar')
  window.history.replaceState(null, '', window.location.pathname + (params.toString() ? '?' + params : '') + window.location.hash)
}

export default function App() {
  const [user, setUser] = useState(undefined)
  const [member, setMember] = useState(undefined)
  const [criacao, setCriacao] = useState(null) // { nome, papel } quando é da equipe de criação

  useEffect(() => {
    backend.getSession().then(setUser)
    return backend.onAuth(setUser)
  }, [])

  useEffect(() => {
    if (!user) { setMember(undefined); setCriacao(null); return }
    // demonstração: ?demo_criacao=1 mostra a Central como a equipe de criação vê (só a Pauta)
    if (IS_DEMO) { if (params.get('demo_criacao')) { setCriacao({ nome: 'Editora (demo)', papel: 'edicao' }); setMember(false) } else setMember(true); return }
    ;(async () => {
      try {
        if (await backend.isMember()) return setMember(true)
        if (!localStorage.getItem('cc-criacao')) {
          const ok = await backend.joinTeam(localStorage.getItem('cc-invite') ?? '', localStorage.getItem('cc-invite-name') ?? '')
          if (ok) { localStorage.removeItem('cc-invite'); localStorage.removeItem('cc-invite-name'); return setMember(true) }
        }
        const c = await entrarNaCriacao()
        if (c) setCriacao(c)
        setMember(false)
      } catch { setMember(false) }
    })()
  }, [user])

  if (user === undefined || (user && member === undefined)) return <Splash />
  if (!user) return <Login />
  if (!member && criacao) return <SoPauta user={user} eu={criacao} />
  if (!member) return <NoInvite />
  return (
    <StoreProvider user={user}>
      <Loaded />
      <NewPassword />
    </StoreProvider>
  )
}

/** Depois do link de "Esqueci minha senha": pede a senha nova antes de seguir */
function NewPassword() {
  const [open, setOpen] = useState(() => sessionStorage.getItem('cc-recover') === '1')
  const [pw, setPw] = useState('')
  const [state, setState] = useState('idle')
  const [err, setErr] = useState('')
  if (!open) return null
  async function save(e) {
    e.preventDefault()
    setState('sending'); setErr('')
    try {
      await backend.setPassword(pw)
      sessionStorage.removeItem('cc-recover')
      setOpen(false)
    } catch (x) { setErr(x.message); setState('idle') }
  }
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/80 px-4">
      <form onSubmit={save} className="w-full max-w-sm space-y-3 rounded-2xl bg-neutral-900 ring-1 ring-white/10 p-4">
        <h2 className="font-semibold">Crie sua nova senha</h2>
        <p className="text-xs text-slate-400">Você entrou pelo link de recuperação. Escolha a senha que vai usar daqui pra frente.</p>
        <Input type="password" required minLength={6} autoFocus autoComplete="new-password" placeholder="Nova senha (mín. 6 caracteres)" value={pw} onChange={(e) => setPw(e.target.value)} />
        <Button variant="primary" size="lg" className="w-full" disabled={state === 'sending' || pw.length < 6}>{state === 'sending' ? 'Salvando…' : 'Salvar senha'}</Button>
        {err && <p className="text-xs text-red-300">{err}</p>}
      </form>
    </div>
  )
}

function Loaded() {
  const { data } = useStore()
  if (!data) return <Splash />
  return <FinanceProvider><EmailsProvider><LeonaErrosProvider><AgendaProvider><TestesProvider><FlowsProvider><Shell /></FlowsProvider></TestesProvider></AgendaProvider></LeonaErrosProvider></EmailsProvider></FinanceProvider>
}

function Splash() {
  return <div className="min-h-dvh grid place-items-center text-slate-500 text-sm">Carregando…</div>
}

function Logo({ className }) {
  return (
    <div className={cx('flex flex-col gap-1.5', className?.includes('justify-center') ? 'items-center text-center' : 'items-start', className)}>
      <img src="logo-ugw.png" alt="UGW Marketing" className="h-12 w-auto mix-blend-screen" />
      <div className="text-[10px] font-semibold uppercase tracking-[0.3em] text-neutral-400">Central UGW</div>
    </div>
  )
}

function Login() {
  const convCriacao = !!localStorage.getItem('cc-criacao')
  const invited = !!localStorage.getItem('cc-invite') || convCriacao
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  // quem chega pelo link de convite começa em "Criar conta"
  const [mode, setMode] = useState(invited ? 'signup' : 'signin')
  const [state, setState] = useState('idle')
  const [err, setErr] = useState('')
  async function go(e) {
    e?.preventDefault()
    setState('sending'); setErr('')
    try {
      if (mode === 'forgot') { await backend.resetPassword(email.trim()); setState('sent'); return }
      if (mode === 'signup') await backend.signUp(email.trim(), password)
      else await backend.signIn(email.trim(), password)
    } catch (x) { setErr(x.message); setState('idle') }
  }
  const switchMode = (k) => { setMode(k); setErr(''); setState('idle') }
  return (
    <div className="min-h-dvh grid place-items-center px-4">
      <div className="w-full max-w-sm space-y-6">
        <Logo className="justify-center scale-125" />
        {IS_DEMO ? (
          <div className="space-y-3 rounded-2xl bg-white/[.03] ring-1 ring-white/10 p-4">
            <p className="text-sm text-slate-300"><b>Modo demonstração</b> — sem Supabase configurado. Os dados ficam só neste navegador. Entre como um dos sócios de exemplo:</p>
            {['voce@demo.local', 'rafa@demo.local', 'bia@demo.local'].map((e) => (
              <Button key={e} className="w-full" variant={e.startsWith('voce') ? 'primary' : 'ghost'} onClick={() => backend.signIn(e)}>Entrar como {e.split('@')[0]}</Button>
            ))}
          </div>
        ) : (
          <form onSubmit={go} className="space-y-3 rounded-2xl bg-white/[.03] ring-1 ring-white/10 p-4">
            <div className="grid grid-cols-2 gap-1 rounded-xl bg-white/5 p-1 text-sm">
              {[['signin', 'Entrar'], ['signup', 'Criar conta']].map(([k, l]) => (
                <button key={k} type="button" onClick={() => switchMode(k)}
                  className={cx('rounded-lg py-1.5', (mode === k || (mode === 'forgot' && k === 'signin')) ? 'bg-white/10 text-white' : 'text-slate-400')}>{l}</button>
              ))}
            </div>
            {invited && mode === 'signup' && <p className="text-xs text-emerald-300">{convCriacao ? '✓ Você foi convidada para a Pauta de Criação da UGW. Crie sua conta com seu e-mail e uma senha.' : '✓ Você foi convidado para a equipe. Crie sua conta com seu e-mail e uma senha.'}</p>}
            {mode === 'forgot' && <p className="text-xs text-slate-300">Digite seu e-mail. Vamos mandar um link para você entrar e criar uma senha nova.</p>}
            <Input type="email" required autoFocus autoComplete="email" placeholder="seu@email.com" value={email} onChange={(e) => setEmail(e.target.value)} />
            {mode !== 'forgot' && (
              <Input type="password" required minLength={6} autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                placeholder={mode === 'signup' ? 'Crie uma senha (mín. 6 caracteres)' : 'Sua senha'} value={password} onChange={(e) => setPassword(e.target.value)} />
            )}
            {state === 'sent' ? (
              <p className="text-xs text-emerald-300">✓ Se esse e-mail tiver conta, o link já foi enviado. Abra o e-mail neste aparelho (veja também o spam).</p>
            ) : (
              <Button variant="primary" size="lg" className="w-full" disabled={state === 'sending'}>
                {state === 'sending' ? 'Aguarde…' : mode === 'signup' ? 'Criar conta e entrar' : mode === 'forgot' ? 'Enviar link' : 'Entrar'}
              </Button>
            )}
            {err && <p className="text-xs text-red-300">{err}</p>}
            <p className="text-[11px] text-slate-500 text-center">
              {mode === 'signup' ? 'Primeiro acesso? Crie sua conta aqui.'
                : mode === 'forgot' ? <button type="button" className="underline hover:text-slate-300" onClick={() => switchMode('signin')}>Voltar para entrar</button>
                : <button type="button" className="underline hover:text-slate-300" onClick={() => switchMode('forgot')}>Esqueci minha senha</button>}
            </p>
          </form>
        )}
      </div>
    </div>
  )
}

/** Equipe de criação (copywriter / editora): vê só a Pauta de Criação, nada da Central. */
function SoPauta({ user, eu }) {
  return (
    <div className="min-h-dvh flex flex-col">
      <header className="flex items-center gap-3 px-4 h-14 border-b border-white/5">
        <img src="logo-ugw.png" alt="UGW" className="h-7 w-auto mix-blend-screen" />
        <span className="font-semibold">Pauta de Criação</span>
        <span className="ml-auto text-xs text-slate-400 truncate">{eu.nome || user.email}</span>
        <Button size="sm" onClick={() => backend.signOut()}>Sair</Button>
      </header>
      <div className="flex-1 p-2 sm:p-3">
        <PautaFrame id={user.id} podeEditar={false} nome={eu.nome} altura="calc(100dvh - 56px - 24px)" />
      </div>
    </div>
  )
}

function NoInvite() {
  return (
    <div className="min-h-dvh grid place-items-center px-4">
      <div className="max-w-sm text-center space-y-4">
        <Logo className="justify-center" />
        <p className="text-sm text-slate-300">Sua conta ainda não faz parte da equipe. Peça a um admin o <b>link de convite</b> (Ajustes → Admins) e abra-o neste aparelho.</p>
        <Button onClick={() => backend.signOut()}>Sair</Button>
      </div>
    </div>
  )
}

// ------------------------------------------------------------------------------------------- Shell
// todas as telas (no celular, as 4 primeiras com prim: true ficam fixas na barra de baixo e o resto vai para "Mais")
// área da Central: 'ugw' (início + financeiro), 'cont' (contingência) ou 'flu' (fluxos do Leona)
// prim: aparece fixo na barra de baixo do celular; o resto da área fica em "Mais"
const NAV = [
  { key: 'inicio', label: 'Início', title: 'Visão Geral da UGW', icon: '◎', area: 'ugw', prim: true },
  { key: 'agenda', label: 'Agenda', title: 'Agenda da UGW', icon: '▦', area: 'ugw', prim: true },
  { key: 'notas', label: 'Anotações', title: 'Minhas Anotações', icon: '✎', area: 'ugw', prim: true },
  { key: 'testes', label: 'Testes de Conexão', title: 'Testes de Conexão', icon: '⚡', area: 'ugw', grupo: 'notas' },
  { key: 'faturamento', label: 'Fatur.', title: 'Faturamento Diário', icon: '$', area: 'ugw', fin: true, prim: true },
  { key: 'banco', label: 'Conta Simples', title: 'Conta Simples', icon: '⌂', area: 'ugw', fin: true },
  { key: 'lancamentos', label: 'Entradas e Saídas', title: 'Entradas e Saídas', icon: '⇅', area: 'ugw', fin: true },
  { key: 'metas', label: 'Metas', title: 'Metas do Mês', icon: '◉', area: 'ugw', fin: true, grupo: 'faturamento' },
  { key: 'lucro', label: 'Lucro', title: 'Distribuição de Lucro', icon: '÷', area: 'ugw', fin: true, grupo: 'faturamento' },
  { key: 'caixa', label: 'Caixa', title: 'Caixa', icon: '▣', area: 'ugw', fin: true },
  { key: 'mineracao', label: 'Mineração', title: 'Mineração', icon: '⛏', area: 'ugw' },
  { key: 'minerador', label: 'Minerador', title: 'Minerador', icon: '⛏', area: 'ugw', grupo: 'mineracao' },
  { key: 'swipe', label: 'Swipe UGW', title: 'Swipe UGW', icon: '⛏', area: 'ugw', grupo: 'mineracao' },
  { key: 'pauta', label: 'Pauta de Criação', title: 'Pauta de Criação', icon: '🎬', area: 'ugw', grupo: 'mineracao' },
  { key: 'painel', label: 'Painel', title: 'Painel da Contingência', icon: '◧', prim: true },
  { key: 'numeros', label: 'Todos os Números', title: 'Todos os Números', icon: '▤' },
  { key: 'frota', label: 'Frota de Aparelhos', title: 'Frota de Aparelhos', icon: '▯' },
  { key: 'chiperros', label: 'Erros dos Chips', title: 'Erros dos Chips', icon: '✗' },
  { key: 'chips', label: 'Chips', icon: '▤', prim: true },
  { key: 'descansando', label: 'Descansando', title: 'Chips Descansando', icon: '☾' },
  { key: 'descanso', label: 'Descanso', title: 'Chips em Descanso', icon: '◐', grupo: 'leona' },
  { key: 'aquecimento', label: 'ChipFlow', title: 'ChipFlow', icon: '♨' },
  { key: 'quebra', label: 'Quebra Galho', title: 'Quebra Galho', icon: '⚒', grupo: 'aquecimento' },
  { key: 'fortes', label: 'Chips Fortes', title: 'Chips Fortes', icon: '◆', grupo: 'aquecimento' },
  { key: 'erros', label: 'Erros', title: 'Erros do Leona', icon: '⚠', area: 'flu', prim: true },
  { key: 'emails', label: 'E-mails', title: 'E-mails', icon: '✉', emails: true, prim: true },
  { key: 'quedas', label: 'Caídos', title: 'Caídos da Leona', icon: '↯', grupo: 'leona' },
  { key: 'pausas', label: 'Quedas e Pausas', title: 'Quedas e Pausas', icon: '⏸', grupo: 'leona' },
  { key: 'vistos', label: 'Vistos Hoje', title: 'Chips Vistos Hoje', icon: '✓', grupo: 'historico' },
  { key: 'historico', label: 'Histórico', icon: '↺' },
  { key: 'rotinas', label: 'Rotinas', title: 'Saúde das Rotinas', icon: '♥', area: 'todas' },
  { key: 'ajustes', label: 'Ajustes', icon: '⚙', area: 'todas' },
]

// telas que viraram abas de cima dentro de outra (o menu mostra só a primeira)
// [rota, nome, bolinha de identificação]
const ABAS = {
  leona: [['chips/ativo', 'Leona', 'bg-purple-500'], ['descanso', 'Descanso', 'bg-indigo-400'], ['quedas', 'Caídos', 'bg-red-500'], ['pausas', 'Quedas e Pausas', 'bg-orange-500']],
  aquecimento: [['aquecimento', 'Aquecendo', 'bg-green-500'], ['quebra', 'Quebra Galho', 'bg-teal-400'], ['fortes', 'Chips Fortes', 'bg-blue-500']],
  historico: [['historico', 'Todos os Eventos'], ['vistos', 'Vistos Hoje']],
  notas: [['notas', 'Minhas Anotações'], ['testes', 'Testes de Conexão']],
  faturamento: [['faturamento', 'Diário'], ['metas', 'Metas do Mês'], ['lucro', 'Distribuição de Lucro']],
}
const grupoDe = (view) => NAV.find((n) => n.key === view)?.grupo ?? view

function parseHash() {
  let [, view = 'inicio', status = 'ativo'] = window.location.hash.split('/')
  return { view: NAV.some((n) => n.key === view) ? view : 'inicio', status: STATUSES.some((s) => s.key === status) || status === DISCARDED.key ? status : 'ativo' }
}

function Shell() {
  const { data, derived } = useStore()
  const { allowed: finOk, fin } = useFinance()
  const aClassificar = fin?.banco?.filter((b) => !b.natureza).length ?? 0
  const { allowed: emailsOk, em } = useEmails()
  const emailsNaoLidas = em?.mensagens.filter((m) => !m.lido).length ?? 0
  const { naoVistos: errosNovos } = useLeonaErros()
  const { minhasHoje } = useAgenda()
  const frotaDif = useFrota().frota?.divergencias.filter((d) => !d.leve).length || 0
  const hojeStr = new Date().toDateString()
  const quedasHoje = data.events.filter((e) => e.type === 'disconnected' && (!e.platform || e.platform === 'Leona') && new Date(e.created_at).toDateString() === hojeStr).length
  const flows = useFlows()
  const [route, setRoute] = useState(parseHash)
  const [pastas, setPastas] = usePref('menu.pastas', { org: true, fin: true, cont: true, flu: true, mais: false })
  const [maisAberto, setMaisAberto] = useState(false)
  const togglePasta = (k) => setPastas((p) => ({ ...p, [k]: !(p?.[k] ?? true) }))
  useEffect(() => {
    const h = () => setRoute(parseHash())
    window.addEventListener('hashchange', h)
    return () => window.removeEventListener('hashchange', h)
  }, [])
  const nav = (view, status = route.status) => { window.location.hash = view === 'chips' ? `/chips/${status}` : `/${view}`; window.scrollTo(0, 0) }
  const goStatus = (s) => nav('chips', s)

  // deep link vindo da notificação (?chip=id)
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get('chip')
    const c = id && data.chips.find((x) => x.id === id)
    if (c) { flows.openDetail(c); window.history.replaceState(null, '', window.location.pathname + window.location.hash) }
    const onMsg = (e) => {
      const cid = e.data?.chip && data.chips.find((x) => x.id === e.data.chip)
      if (cid) flows.openDetail(cid)
    }
    navigator.serviceWorker?.addEventListener('message', onMsg)
    return () => navigator.serviceWorker?.removeEventListener('message', onMsg)
  }, [data.chips, flows])

  const urgent = derived.byStatus.desconectado?.length ?? 0
  const navItem = NAV.find((n) => n.key === route.view)
  const title = route.view === 'chips' ? STATUS[route.status].label : navItem.title ?? navItem.label
  const [ultimaArea, setUltimaArea] = useState('ugw')
  const area = navItem.area === 'todas' ? ultimaArea : (navItem.area ?? 'cont')
  useEffect(() => { if (navItem.area !== 'todas') setUltimaArea(navItem.area ?? 'cont') }, [navItem.area])
  const daArea = NAV.filter((n) => ((n.area ?? 'cont') === area || n.area === 'todas') && (!n.fin || finOk) && (!n.emails || emailsOk) && !n.grupo)
  // chips/ativo é a aba Leona; os outros status ficam na aba Status
  const grupo = route.view === 'chips' ? (route.status === 'ativo' ? 'leona' : 'status') : grupoDe(route.view)
  const abaAtual = route.view === 'chips' ? `chips/${route.status}` : route.view
  const irAba = (k) => (k.startsWith('chips/') ? goStatus(k.slice(6)) : nav(k))
  const nStatus = ['restricao', 'em_analise', 'desconectado', DISCARDED.key].reduce((t, k) => t + (derived.byStatus[k]?.length ?? 0), 0)
  const mobileNav = daArea.filter((n) => n.prim).slice(0, 4)
  const mobileMais = daArea.filter((n) => !mobileNav.includes(n))
  const badge = { quedas: quedasHoje, agenda: minhasHoje, erros: errosNovos, emails: emailsNaoLidas, chips: urgent, frota: frotaDif }

  return (
    <div className="min-h-dvh lg:pl-64">
      {/* ---------- sidebar (computador) */}
      <aside className="hidden lg:flex fixed inset-y-0 left-0 w-64 flex-col border-r border-white/10 bg-[#0a0a0a] p-3 gap-1 overflow-y-auto">
        <Logo className="px-2 py-3 mb-2" />
        <SideItem active={route.view === 'inicio'} onClick={() => nav('inicio')} icon="◎" label="Visão Geral" />
        <Pasta label="Organização" open={pastas?.org ?? true} onToggle={() => togglePasta('org')} hot={minhasHoje}>
          <SideItem active={route.view === 'agenda'} onClick={() => nav('agenda')} icon="▦" label="Agenda" count={minhasHoje || null} hot hotCls="bg-orange-500 text-black" />
          <SideItem active={grupo === 'notas'} onClick={() => nav('notas')} icon="✎" label="Anotações" />
        </Pasta>
        {finOk && (
          <Pasta label="Financeiro" open={pastas?.fin ?? true} onToggle={() => togglePasta('fin')}>
            <SideItem active={grupo === 'faturamento'} onClick={() => nav('faturamento')} icon="$" label="Faturamento" />
            <SideItem active={route.view === 'banco'} onClick={() => nav('banco')} icon="⌂" label="Conta Simples" count={aClassificar || null} hot hotCls="bg-red-500 text-white" />
            <SideItem active={route.view === 'lancamentos'} onClick={() => nav('lancamentos')} icon="⇅" label="Entradas e Saídas" />
            <SideItem active={route.view === 'caixa'} onClick={() => nav('caixa')} icon="▣" label="Caixa" />
          </Pasta>
        )}
        <Pasta label="Mineração" open={pastas?.min ?? true} onToggle={() => togglePasta('min')}>
          <SideItem active={route.view === 'minerador'} onClick={() => nav('minerador')} icon="⛏" label="Minerador" />
          <SideItem active={route.view === 'swipe'} onClick={() => nav('swipe')} icon="🗂" label="Swipe UGW" />
          <SideItem active={route.view === 'pauta'} onClick={() => nav('pauta')} icon="🎬" label="Pauta de Criação" />
        </Pasta>
        <Pasta label="Contingência" open={pastas?.cont ?? true} onToggle={() => togglePasta('cont')} hot={urgent}>
        <SideItem active={route.view === 'painel'} onClick={() => nav('painel')} icon="◧" label="Painel" />
        <SideItem active={route.view === 'numeros'} onClick={() => nav('numeros')} icon="▤" label="Todos os Números" />
        <SideItem active={route.view === 'frota'} onClick={() => nav('frota')} icon="▯" label="Frota de Aparelhos" count={frotaDif || null} hot hotCls="bg-amber-400 text-black" />
        <div className="text-[10px] uppercase tracking-wider text-slate-500 px-3 mt-3 mb-1">Plataformas</div>
        {/* Leona (com Descanso e Caídos nas abas de cima), ChipFlow (Aquecendo, Quebra Galho, Chips Fortes) e Status */}
        <SideItem active={grupo === 'leona'} onClick={() => goStatus('ativo')}
          icon={<span className={cx('h-2.5 w-2.5 rounded-full inline-block', STATUS.ativo.dot)} />} label="Leona"
          count={derived.byStatus.ativo?.length ?? 0} />
        <SideItem active={grupo === 'aquecimento'} onClick={() => nav('aquecimento')}
          icon={<span className="h-2.5 w-2.5 rounded-full inline-block bg-green-500" />} label="ChipFlow" count={derived.warming.length} />
        <SideItem active={grupo === 'status'} onClick={() => goStatus(urgent ? 'desconectado' : 'restricao')}
          icon={<span className="h-2.5 w-2.5 rounded-full inline-block bg-white" />} label="Status"
          count={urgent || nStatus} hot={urgent > 0} hotCls="bg-red-500 text-white" />
        <SideItem active={route.view === 'descansando'} onClick={() => nav('descansando')} icon="☾" label="Descansando" />
        <div className="h-px bg-white/10 my-2" />
        {emailsOk && <SideItem active={route.view === 'emails'} onClick={() => nav('emails')} icon="✉" label="E-mails" count={emailsNaoLidas || null} hot hotCls="bg-blue-500 text-white" />}
        <SideItem active={grupo === 'historico'} onClick={() => nav('historico')} icon="↺" label="Histórico" />
        <SideItem active={route.view === 'testes'} onClick={() => nav('testes')} icon="⚡" label="Testes de Conexão" />
        </Pasta>
        <Pasta label="Fluxos" open={pastas?.flu ?? true} onToggle={() => togglePasta('flu')} hot={errosNovos}>
          <SideItem active={route.view === 'erros'} onClick={() => nav('erros')} icon="⚠" label="Erros do Leona" count={errosNovos || null} hot hotCls="bg-red-500 text-white" />
        </Pasta>
        <div className="h-px bg-white/10 my-3" />
        <SideItem active={route.view === 'rotinas'} onClick={() => nav('rotinas')} icon="♥" label="Saúde das Rotinas" />
        <SideItem active={route.view === 'ajustes'} onClick={() => nav('ajustes')} icon="⚙" label="Ajustes" />
        <div className="mt-auto px-3 pt-4 text-[11px] text-slate-500">
          {derived.me?.name} {IS_DEMO && <span className="text-amber-400">· demo</span>}
        </div>
      </aside>

      {/* ---------- topo */}
      <header className="sticky top-0 z-30 bg-[#000000]/90 backdrop-blur border-b border-white/5 pt-[env(safe-area-inset-top)]">
        <div className="flex items-center justify-between gap-2 px-4 h-14">
          <div className="flex items-center gap-2 min-w-0">
            <img src="logo-ugw.png" alt="UGW" className="h-7 w-auto mix-blend-screen lg:hidden" />
            <h1 className="font-semibold truncate">{title}</h1>
            {IS_DEMO && <span className="text-[10px] rounded bg-amber-400/15 text-amber-300 px-1.5 py-0.5">DEMO</span>}
          </div>
          <div className="lg:hidden flex shrink-0 rounded-xl bg-white/5 ring-1 ring-white/10 p-0.5 text-xs">
            {[['ugw', 'UGW', 'inicio'], ['cont', 'Conting.', 'painel'], ['flu', 'Fluxos', 'erros']].map(([k, l, v]) => (
              <button key={k} onClick={() => nav(v)} className={cx('rounded-lg px-2 py-1.5', area === k ? 'bg-white text-black font-semibold' : 'text-slate-400')}>
                {l}{k === 'cont' && urgent > 0 && area !== 'cont' && <span className="ml-1 inline-block h-1.5 w-1.5 rounded-full bg-red-500 align-middle" />}
                {k === 'flu' && errosNovos > 0 && area !== 'flu' && <span className="ml-1 inline-block h-1.5 w-1.5 rounded-full bg-red-500 align-middle" />}
              </button>
            ))}
          </div>
        </div>
      </header>

      <main className={cx(['swipe', 'pauta'].includes(route.view) ? 'px-2 pt-2 pb-24 sm:px-3 lg:pb-3' : 'px-4 py-4 pb-28 lg:pb-8', route.view === 'ajustes' ? 'max-w-[1400px]' : ['swipe', 'pauta'].includes(route.view) ? '' : 'max-w-[1900px]')}>
        {/* aviso geral: número conectado na Leona e no ChipFlow ao mesmo tempo */}
        {derived.dual.length > 0 && area === 'cont' && (
          <div className="mb-4 rounded-xl bg-red-500/15 ring-1 ring-red-500/50 px-4 py-3 text-sm text-red-100">
            <b>⚠ {derived.dual.length === 1 ? '1 chip está' : derived.dual.length + ' chips estão'} na Leona e no ChipFlow ao mesmo tempo</b> — alguém cadastrou nas duas plataformas. Desconecte de uma delas:
            <div className="flex flex-wrap gap-2 mt-2">
              {derived.dual.map((c) => (
                <button key={c.id} onClick={() => flows.openDetail(c)} className="rounded-lg bg-red-500/20 hover:bg-red-500/30 ring-1 ring-red-500/40 px-2 py-1 text-xs">
                  {c.nickname || c.number} · Leona {c.dupla_plataforma.leona ?? '?'} + ChipFlow {c.dupla_plataforma.chipflow ?? '?'}
                </button>
              ))}
            </div>
          </div>
        )}
        {ABAS[grupo] && (grupo !== 'faturamento' || finOk) && (
          <div className="mb-4 flex gap-1.5 overflow-x-auto no-scrollbar">
            {ABAS[grupo].map(([k, l, dot]) => {
              const n = {
                'chips/ativo': derived.byStatus.ativo?.length ?? 0, descanso: data.chips.filter(inDescanso).length, quedas: quedasHoje,
                aquecimento: derived.warming.length, quebra: derived.quebra.length, fortes: derived.strong.length, vistos: derived.seen.length,
              }[k]
              const on = abaAtual === k
              return (
                <button key={k} onClick={() => irAba(k)}
                  className={cx('shrink-0 flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm ring-1 transition', on ? 'bg-white text-black ring-white font-semibold' : 'ring-white/10 text-slate-400 hover:text-slate-200')}>
                  {dot && <span className={cx('h-2 w-2 rounded-full', dot)} />}
                  {l}{n != null && <span className={cx('rounded-full px-1.5 text-xs tabular-nums', on ? 'bg-black/10' : k === 'quedas' && n > 0 ? 'bg-red-500 text-white' : 'bg-white/10')}>{n}</span>}
                </button>
              )
            })}
          </div>
        )}
        {route.view === 'inicio' && <VisaoGeral nav={nav} goStatus={goStatus} />}
        {route.view === 'agenda' && <AgendaView />}
        {route.view === 'notas' && <PostitsView />}
        {route.view === 'testes' && <TestesConexaoView />}
        {route.view === 'faturamento' && <Faturamento />}
        {route.view === 'banco' && <Banco />}
        {route.view === 'lancamentos' && <Lancamentos />}
        {route.view === 'metas' && <Metas />}
        {route.view === 'lucro' && <Lucro />}
        {route.view === 'caixa' && <Caixa />}
        {route.view === 'mineracao' && <MineracaoView nav={nav} />}
        {route.view === 'minerador' && <MineradorView nav={nav} />}
        {route.view === 'swipe' && <SwipeView nav={nav} />}
        {route.view === 'pauta' && <PautaDaCentral />}
        {route.view === 'painel' && <Dashboard go={(s) => goStatus(s)} nav={nav} />}
        {route.view === 'numeros' && <NumbersView />}
        {route.view === 'frota' && <FrotaView />}
        {route.view === 'chiperros' && <ChipErrosView />}
        {route.view === 'descansando' && <DescansandoView />}
        {route.view === 'chips' && <ChipsView status={route.status} setStatus={goStatus} />}
        {route.view === 'emails' && <EmailsView />}
        {route.view === 'erros' && <LeonaErrosView />}
        {route.view === 'vistos' && <VistosView />}
        {route.view === 'quedas' && <QuedasView />}
        {route.view === 'pausas' && <QuedasPausasView />}
        {route.view === 'aquecimento' && <WarmingView />}
        {route.view === 'quebra' && <QuebraGalhoView />}
        {route.view === 'descanso' && <DescansoView />}
        {route.view === 'fortes' && <StrongView />}
        {route.view === 'historico' && <HistoryView />}
        {route.view === 'rotinas' && <RotinasView />}
        {route.view === 'ajustes' && <SettingsView />}
      </main>

      {/* código do WhatsApp que acabou de chegar: aparece em qualquer tela, menos na própria aba E-mails */}
      <AvisoCodigos esconder={route.view === 'emails'} onAbrir={() => nav('emails')} />

      {/* ---------- barra inferior (celular) */}
      <nav className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-[#0a0a0a]/95 backdrop-blur border-t border-white/10 pb-[env(safe-area-inset-bottom)]">
        {maisAberto && (
          <div className="absolute bottom-full inset-x-0 border-t border-white/10 bg-[#0a0a0a] p-2 grid grid-cols-3 gap-1">
            {mobileMais.map((n) => (
              <button key={n.key} onClick={() => { setMaisAberto(false); nav(n.key) }}
                className={cx('relative flex flex-col items-center gap-1 rounded-xl py-3 text-xs', route.view === n.key ? 'bg-white/10 text-white' : 'text-slate-400')}>
                <span className="text-lg leading-none">{n.icon}</span>{n.label}
                {badge[n.key] > 0 && <span className="absolute top-1.5 right-3 min-w-[18px] h-[18px] rounded-full bg-orange-500 text-black text-[10px] font-bold grid place-items-center px-1">{badge[n.key]}</span>}
              </button>
            ))}
          </div>
        )}
        <div className="grid" style={{ gridTemplateColumns: `repeat(${mobileNav.length + (mobileMais.length ? 1 : 0)}, minmax(0, 1fr))` }}>
          {mobileNav.map((n) => (
            <button key={n.key} onClick={() => { setMaisAberto(false); nav(n.key) }}
              className={cx('relative flex flex-col items-center gap-0.5 py-2.5 text-[10px]', route.view === n.key ? 'text-white' : 'text-slate-500')}>
              <span className="text-lg leading-none">{n.icon}</span>{n.label}
              {badge[n.key] > 0 && <span className={cx('absolute top-1 right-[18%] min-w-[18px] h-[18px] rounded-full text-[10px] font-bold grid place-items-center px-1', ['chips', 'erros'].includes(n.key) ? 'bg-red-500 text-white' : n.key === 'emails' ? 'bg-blue-500 text-white' : 'bg-orange-500 text-black')}>{badge[n.key]}</span>}
            </button>
          ))}
          {mobileMais.length > 0 && (
            <button onClick={() => setMaisAberto((v) => !v)}
              className={cx('relative flex flex-col items-center gap-0.5 py-2.5 text-[10px]', maisAberto || mobileMais.some((n) => n.key === route.view) ? 'text-white' : 'text-slate-500')}>
              <span className="text-lg leading-none">⋯</span>Mais
              {mobileMais.some((n) => badge[n.key] > 0) && <span className="absolute top-1.5 right-[30%] h-2 w-2 rounded-full bg-orange-500" />}
            </button>
          )}
        </div>
      </nav>
    </div>
  )
}

/** pasta recolhível do menu lateral */
function PautaDaCentral() {
  const { data, user } = useStore()
  const nome = data.members.find((m) => m.user_id === user.id)?.name
  return <PautaView user={user} nome={nome} />
}

function Pasta({ label, open, onToggle, hot, sub, children }) {
  return (
    <div className={sub ? 'mt-1' : 'mt-2'}>
      <button onClick={onToggle} className={cx('w-full flex items-center gap-2 px-3 py-1.5 hover:text-slate-200', sub ? 'text-xs text-slate-500' : 'text-[11px] font-semibold uppercase tracking-wider text-slate-400')}>
        <span className={cx('transition-transform text-[9px]', open ? 'rotate-90' : '')}>▶</span>
        <span className="flex-1 text-left">{label}</span>
        {!open && hot > 0 && <span className="h-2 w-2 rounded-full bg-red-500" />}
      </button>
      {open && <div className="flex flex-col gap-1 pl-1 ml-1.5 border-l border-white/10">{children}</div>}
    </div>
  )
}

function SideItem({ active, onClick, icon, label, count, hot, hotCls }) {
  return (
    <button onClick={onClick}
      className={cx('flex items-center gap-2.5 rounded-xl px-3 py-2 text-sm text-left transition', active ? 'bg-white/10 text-white' : 'text-slate-400 hover:bg-white/5 hover:text-slate-200')}>
      <span className="w-4 text-center">{icon}</span>
      <span className="flex-1 truncate">{label}</span>
      {count != null && <span className={cx('text-xs rounded-full px-2 py-0.5 tabular-nums', hot ? hotCls : 'bg-white/5')}>{count}</span>}
    </button>
  )
}

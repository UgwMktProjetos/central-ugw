import { useEffect, useState } from 'react'
import { usePref } from '../lib/prefs'
import { Badge, Button, Card, Field, Input, SectionTitle, Textarea, Toggle } from '../components/ui'
import { enableNotifications, notifPermission, playAlertSound, showLocalNotification } from '../lib/notify'
import { backend, IS_DEMO, useStore } from '../lib/store'
import { useFinance } from '../lib/finance'
import { useEmails } from '../lib/emails'
import { PALETA } from '../lib/cores'
import { TAGS } from '../lib/agenda'
import { CORES_POSTIT } from '../lib/postits'
import { CATEGORIAS } from '../lib/leonaErros'

export default function SettingsView() {
  const { data, derived, actions, toast } = useStore()
  const [s, setS] = useState(data.settings)
  useEffect(() => setS(data.settings), [data.settings])
  const dias = (k) => (e) => setS((x) => ({ ...x, [k]: Math.max(0, Number(String(e.target.value || '0').replace(',', '.')) * 24) }))
  const num = (k) => (e) => setS((x) => ({ ...x, [k]: Math.max(0, parseInt(e.target.value || '0', 10)) }))
  const str = (k) => (e) => setS((x) => ({ ...x, [k]: e.target.value }))
  const bool = (k) => (v) => setS((x) => ({ ...x, [k]: v }))
  const dirty = JSON.stringify(s) !== JSON.stringify(data.settings)
  function save() {
    const { id, invite_code, updated_at, last_check_at, ...rest } = s
    actions.updateSettings(rest)
  }

  const [name, setName] = useState(derived.me?.name ?? '')
  const [perm, setPerm] = useState(notifPermission())
  const invite = `${window.location.origin}${window.location.pathname}?convite=${data.settings.invite_code}`

  async function enableNotif() {
    try {
      const mode = await enableNotifications((sub) => backend.savePushSubscription(sub))
      setPerm(notifPermission())
      toast(mode === 'push' ? 'Notificações push ativadas neste aparelho' : 'Notificações ativadas (com o app aberto). Configure VAPID para push em segundo plano.')
    } catch (e) { toast(e.message, 'err', 7000) }
  }
  async function share() {
    if (navigator.share) { try { await navigator.share({ title: 'Central UGW', text: 'Entre na nossa Central UGW:', url: invite }); return } catch { /* cancelado */ } }
    await navigator.clipboard.writeText(invite); toast('Link de convite copiado')
  }

  return (
    <div className="space-y-5 max-w-3xl">
      <section>
        <SectionTitle>Meu perfil</SectionTitle>
        <Card className="p-3 flex gap-2 items-end">
          <Field label="Nome exibido no histórico" className="flex-1"><Input value={name} onChange={(e) => setName(e.target.value)} /></Field>
          <Button variant="primary" disabled={!name.trim() || name === derived.me?.name} onClick={() => actions.updateMe({ name: name.trim() })}>Salvar</Button>
        </Card>
      </section>

      {!IS_DEMO && <PasswordCard />}

      <section>
        <SectionTitle right={<Badge tone={perm === 'granted' ? 'green' : 'amber'}>{perm === 'granted' ? 'ativadas' : perm === 'denied' ? 'bloqueadas' : 'desativadas'}</Badge>}>Notificações neste aparelho</SectionTitle>
        <Card className="p-3 space-y-2">
          <p className="text-xs text-slate-400">Ative em cada celular e computador. No iPhone, primeiro “Adicionar à Tela de Início” pelo Safari e abra pelo ícone.</p>
          <div className="flex flex-wrap gap-2">
            <Button variant="primary" onClick={enableNotif}>🔔 Ativar Notificações</Button>
            <Button onClick={() => { playAlertSound(); showLocalNotification('🟡 Teste de alerta', '5511999990000 — Leona — Oferta X', 'teste') }}>Testar som + alerta</Button>
          </div>
        </Card>
      </section>

      <section>
        <SectionTitle right={dirty && <Button size="sm" variant="primary" onClick={save}>Salvar Alterações</Button>}>Alertas</SectionTitle>
        <Card className="p-3 space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            <Field label="Avisar se Parado em Análise (Horas)" hint="Mensagem no Telegram com os números que não reconectaram"><Input type="number" min={1} value={s.analysis_alert_hours ?? 30} onChange={num('analysis_alert_hours')} /></Field>
            <Field label="Avisar Recarga (Dias Antes)"><Input type="number" min={0} value={s.recharge_warn_days} onChange={num('recharge_warn_days')} /></Field>
            <Field label="Validade da Recarga (Dias)"><Input type="number" min={1} value={s.recharge_cycle_days} onChange={num('recharge_cycle_days')} /></Field>
            <Field label="Hora do Relatório Diário" hint="Horário de Brasília, no grupo do Telegram"><Input type="number" min={0} max={23} value={s.daily_summary_hour} onChange={num('daily_summary_hour')} /></Field>
          </div>
          <div className="border-t border-white/10 pt-3 space-y-2">
            <div className="text-sm font-medium">Alertas extras (quedas + resumo diário)</div>
            <Toggle label="E-mail" checked={s.alert_email} onChange={bool('alert_email')} />
            {s.alert_email && <Field label="Para (separe por vírgula)"><Input value={s.alert_email_to} onChange={str('alert_email_to')} placeholder="socio1@..., socio2@..." /></Field>}
            <Toggle label="Grupo do Telegram" checked={s.alert_telegram} onChange={bool('alert_telegram')} />
            {s.alert_telegram && <Field label="Chat ID do Grupo" hint="Adicione o bot ao grupo; o ID começa com -100…"><Input value={s.telegram_chat_id} onChange={str('telegram_chat_id')} /></Field>}
            <Toggle label="Grupo do WhatsApp (número que NÃO é de contingência)" checked={s.alert_whatsapp} onChange={bool('alert_whatsapp')} />
            {s.alert_whatsapp && <Field label="ID do Grupo / Destino" hint="Enviado pela API configurada em WHATSAPP_ALERT_URL"><Input value={s.whatsapp_group_id} onChange={str('whatsapp_group_id')} /></Field>}
          </div>
          {dirty && <div className="flex justify-end"><Button variant="primary" onClick={save}>Salvar Alterações</Button></div>}
        </Card>
      </section>

      <Avancado>
      <section>
        <SectionTitle>Admins ({data.members.length})</SectionTitle>
        <Card className="p-3 space-y-3">
          <ul className="divide-y divide-white/5">
            {/* numeração pela ordem de entrada na equipe: quem criou é o Admin 1 */}
            {[...data.members].sort((a, b) => (a.role === 'dono' ? -1 : b.role === 'dono' ? 1 : 0)).map((m, i) => (
              <li key={m.user_id} className="py-2 flex items-center justify-between text-sm">
                <span>{m.name} <span className="text-slate-500 text-xs">{m.email}</span></span>
                <Badge tone={i === 0 ? 'violet' : 'slate'}>Admin {i + 1}</Badge>
              </li>
            ))}
          </ul>
          <Field label="Link de Convite" hint="Quem abrir o link e entrar com o e-mail vira admin e vê a Contingência (o Financeiro só com liberação abaixo). Gere um novo link para invalidar o anterior.">
            <div className="flex gap-2"><Input readOnly value={invite} onFocus={(e) => e.target.select()} /><Button onClick={share}>Compartilhar</Button></div>
          </Field>
          <Button size="sm" onClick={() => window.confirm('Gerar um novo link? O link atual deixa de funcionar.') && actions.rotateInvite()}>↻ Gerar novo link</Button>
        </Card>
      </section>
      <FinanceAccess />
      <EmailsAccess />
        <section>
          <SectionTitle right={dirty && <Button size="sm" variant="primary" onClick={save}>Salvar Alterações</Button>}>Regras da Contingência</SectionTitle>
          <Card className="p-3 space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            <Field label="Descanso: Caiu e Voltou (Dias)" hint="Reconectou na Leona depois de cair / restrição / análise"><Input type="number" min={0} step="any" value={(s.descanso_horas_caiu ?? 120) / 24} onChange={dias('descanso_horas_caiu')} /></Field>
            <Field label="Descanso: Veio do ChipFlow (Dias)" hint="Saiu do aquecimento e foi para a Leona"><Input type="number" min={0} step="any" value={(s.descanso_horas_chipflow ?? 120) / 24} onChange={dias('descanso_horas_chipflow')} /></Field>
            <Field label="Descanso: Conectado Direto (Dias)" hint="Foi direto para a Leona"><Input type="number" min={0} step="any" value={(s.descanso_horas_direto ?? 120) / 24} onChange={dias('descanso_horas_direto')} /></Field>
          </div>

          <div className="border-t border-white/10 pt-3">
            <div className="text-sm font-medium mb-1">Monitor de conexão (API / webhook)</div>
            <p className="text-xs text-slate-500 mb-2">Usa os tokens da Leona salvos no Supabase (Edge Functions → Secrets): LEONA_TOKEN_VINICIUS e LEONA_TOKEN_UGW.</p>
            <Field label="Checar a Cada (Minutos)" className="max-w-[200px] mb-2"><Input type="number" min={1} value={s.check_interval_min} onChange={num('check_interval_min')} /></Field>
            <Toggle label="Ler Conexões da Leona (Operação Vinícius e Operação UGW)" checked={s.leona_monitor} onChange={bool('leona_monitor')} />
            <p className="text-[11px] text-slate-500 -mt-1 mb-1">Números conectados entram em Leona; os que caem vão para Desconectados.</p>
            <Toggle label="Monitorar Números do Chip Flow" checked={s.chipflow_monitor} onChange={bool('chipflow_monitor')} />
            {data.settings.last_check_at && <p className="text-[11px] text-slate-500 mt-1">Última checagem: {new Date(data.settings.last_check_at).toLocaleString('pt-BR')}</p>}
          </div>

          </Card>
        </section>
      <Templates />
      <CoresDaCentral />
      </Avancado>

      {IS_DEMO && (
        <section>
          <SectionTitle>Modo demonstração</SectionTitle>
          <Card className="p-3 text-sm text-slate-400 space-y-2">
            <p>Os dados estão só neste navegador. Configure o Supabase (README) para usar com os sócios em tempo real.</p>
            <Button size="sm" onClick={() => window.confirm('Apagar todos os números e o histórico deste navegador para começar do zero? Não dá para desfazer.') && backend.resetDemo()}>Apagar tudo e começar do zero</Button>
          </Card>
        </section>
      )}

      <Button variant="ghost" className="w-full" onClick={() => backend.signOut()}>Sair</Button>
    </div>
  )
}

function PasswordCard() {
  const { toast } = useStore()
  const [pw, setPw] = useState('')
  const [busy, setBusy] = useState(false)
  async function save() {
    setBusy(true)
    try { await backend.setPassword(pw); setPw(''); toast('Senha salva ✔ Use seu e-mail e essa senha para entrar.') }
    catch (e) { toast(e.message, 'err', 6000) } finally { setBusy(false) }
  }
  return (
    <section>
      <SectionTitle>Minha senha</SectionTitle>
      <Card className="p-3 flex gap-2 items-end">
        <Field label="Nova Senha (para entrar com e-mail + senha)" className="flex-1">
          <Input type="password" minLength={6} autoComplete="new-password" placeholder="mín. 6 caracteres" value={pw} onChange={(e) => setPw(e.target.value)} />
        </Field>
        <Button variant="primary" disabled={busy || pw.length < 6} onClick={save}>{busy ? 'Salvando…' : 'Salvar senha'}</Button>
      </Card>
    </section>
  )
}

function Templates() {
  const { data, actions } = useStore()
  const [edit, setEdit] = useState(null)
  async function save() {
    if (!edit.title.trim() || !edit.body.trim()) return
    if (edit.id) await actions.update('templates', edit.id, { title: edit.title, body: edit.body }, 'Modelo salvo')
    else await actions.insert('templates', { title: edit.title, body: edit.body }, 'Modelo criado')
    setEdit(null)
  }
  return (
    <section>
      <SectionTitle right={<Button size="sm" onClick={() => setEdit({ title: '', body: '' })}>+ Novo</Button>}>Modelos de apelação</SectionTitle>
      <Card className="p-3 space-y-2">
        {edit && (
          <div className="space-y-2 rounded-xl bg-white/5 p-3">
            <Input placeholder="Título" value={edit.title} onChange={(e) => setEdit({ ...edit, title: e.target.value })} />
            <Textarea rows={5} placeholder="Texto da apelação" value={edit.body} onChange={(e) => setEdit({ ...edit, body: e.target.value })} />
            <div className="flex gap-2 justify-end"><Button size="sm" onClick={() => setEdit(null)}>Cancelar</Button><Button size="sm" variant="primary" onClick={save}>Salvar</Button></div>
          </div>
        )}
        {data.templates.map((t) => (
          <div key={t.id} className="flex items-start justify-between gap-2 py-1.5 border-b border-white/5 last:border-0">
            <div className="min-w-0"><div className="text-sm font-medium">{t.title}</div><div className="text-xs text-slate-500 line-clamp-2">{t.body}</div></div>
            <div className="flex gap-1 shrink-0">
              <Button size="sm" onClick={() => setEdit(t)}>Editar</Button>
              <Button size="sm" onClick={() => window.confirm('Excluir este modelo?') && actions.remove('templates', t.id, 'Modelo excluído')}>✕</Button>
            </div>
          </div>
        ))}
      </Card>
    </section>
  )
}

/** Dono escolhe quem vê o Financeiro (faturamento, custos, caixa, lucro) */
function FinanceAccess() {
  const { data, derived } = useStore()
  const { act, local } = useFinance()
  if (derived.me?.role !== 'dono') return null
  return (
    <section>
      <SectionTitle>Acesso ao Financeiro</SectionTitle>
      <Card className="p-3">
        <p className="text-xs text-slate-400 mb-2">Só quem estiver marcado vê Entradas e Saídas, Metas, Distribuição de Lucro e Caixa. O banco também bloqueia quem não tem acesso.</p>
        {local && <p className="text-xs text-amber-300 mb-2">Prévia: a liberação passa a valer quando o financeiro for criado no banco.</p>}
        <ul className="divide-y divide-white/5">
          {data.members.map((m) => (
            <li key={m.user_id} className="py-1">
              {m.role === 'dono'
                ? <div className="flex items-center justify-between py-1 text-sm"><span>{m.name}</span><Badge tone="violet">Dono · sempre vê</Badge></div>
                : <Toggle label={m.name} checked={!!m.financeiro} onChange={(v) => !local && act.setAccess(m.user_id, v)} />}
            </li>
          ))}
        </ul>
      </Card>
    </section>
  )
}

/** Dono escolhe quem vê o painel de E-mails (quem vê os códigos consegue entrar nas contas) */
function EmailsAccess() {
  const { data, derived } = useStore()
  const { act, local } = useEmails()
  if (derived.me?.role !== 'dono') return null
  return (
    <section>
      <SectionTitle>Acesso aos E-mails</SectionTitle>
      <Card className="p-3">
        <p className="text-xs text-slate-400 mb-2">Só quem estiver marcado vê o painel de E-mails e os códigos que chegam. O banco também bloqueia quem não tem acesso.</p>
        {local && <p className="text-xs text-amber-300 mb-2">Prévia: a liberação passa a valer quando os e-mails forem criados no banco.</p>}
        <ul className="divide-y divide-white/5">
          {data.members.map((m) => (
            <li key={m.user_id} className="py-1">
              {m.role === 'dono'
                ? <div className="flex items-center justify-between py-1 text-sm"><span>{m.name}</span><Badge tone="violet">Dono · sempre vê</Badge></div>
                : <Toggle label={m.name} checked={!!m.emails} onChange={(v) => !local && act.setAccess(m.user_id, v)} />}
            </li>
          ))}
        </ul>
      </Card>
    </section>
  )
}

/** a paleta única: cada cor tem um significado no app inteiro (nasceu das cores da Contingência) */
function CoresDaCentral() {
  const usos = (cor) => [
    ...TAGS.filter((t) => t.cor === cor).map((t) => ['Agenda', t.label]),
    ...CORES_POSTIT.filter((t) => t.cor === cor).map((t) => ['Anotações', t.label]),
    ...CATEGORIAS.filter((t) => t.cor === cor).map((t) => ['Erros do Leona', t.label]),
  ]
  return (
    <section>
      <SectionTitle>Cores da Central</SectionTitle>
      <Card className="p-3">
        <p className="text-xs text-slate-400 mb-2">As cores vêm da Contingência e querem dizer a mesma coisa em todas as abas.</p>
        <ul className="divide-y divide-white/5">
          {Object.entries(PALETA).map(([k, c]) => (
            <li key={k} className="flex items-start gap-3 py-2 text-sm">
              <span className={'mt-0.5 h-4 w-4 shrink-0 rounded-full ' + c.dot + (k === 'branco' ? ' ring-1 ring-white/40' : '')} />
              <div className="min-w-0 flex-1">
                <div><b>{c.significado}</b> <span className="text-xs text-slate-500">· {c.nome}, como {c.origem}</span></div>
                {usos(k).length > 0 && <div className="text-xs text-slate-400">{usos(k).map(([aba, l]) => aba + ': ' + l).join(' · ')}</div>}
                {k === 'branco' && <div className="text-xs text-slate-400">Agenda: Review do Dia</div>}
              </div>
            </li>
          ))}
        </ul>
      </Card>
    </section>
  )
}

/** o que quase ninguém muda fica guardado aqui, fechado por padrão */
function Avancado({ children }) {
  const [aberto, setAberto] = usePref('ajustes.avancado', false)
  return (
    <div className="space-y-5">
      <button onClick={() => setAberto(!aberto)} className="w-full flex items-center gap-2 rounded-xl bg-white/[.03] ring-1 ring-white/10 px-3 py-2.5 text-sm text-slate-300 hover:bg-white/5">
        <span className={'text-[9px] transition-transform ' + (aberto ? 'rotate-90' : '')}>▶</span>
        <span className="flex-1 text-left font-medium">Avançado</span>
        <span className="hidden sm:inline text-xs text-slate-500">Admins, acessos, regras da Contingência, modelos e cores</span>
      </button>
      {aberto && children}
    </div>
  )
}

// Saúde das Rotinas: cada rotina, robô ou função grava quando rodou e se deu certo (supabase/sql/54_saude_rotinas.sql).
// A função "rotinas-vigia" (supabase/painel/rotinas-vigia.ts) usa a MESMA regra de atraso daqui: mude nos dois lugares.
// Sem as tabelas (prévia / demo), a tela mostra exemplos.
import { useCallback, useEffect, useState } from 'react'
import { supabase } from './backendSupabase'
import { IS_DEMO } from './store'
import { aCadaComAbaVisivel } from './aoVivo'

const BASE = (import.meta.env.VITE_SUPABASE_URL || 'https://nbqyfxbadjmxjxwjxnud.supabase.co').replace(/\/$/, '')
export const PING_URL = BASE + '/functions/v1/rotina-ping'

const MIN = 60_000
const SP = -3 * 60 * MIN // São Paulo, sem horário de verão

/** horário mais recente em que a rotina já deveria ter rodado (com a tolerância), ou null */
export function ultimoEsperado(r, now) {
  const tol = (r.tolerancia_min ?? 15) * MIN
  if (r.a_cada_min) return now - r.a_cada_min * MIN - tol
  const hs = (r.horarios ?? []).filter((h) => /^\d{1,2}:\d{2}$/.test(h))
  if (!hs.length) return null
  const dias = r.dias?.length ? r.dias : [0, 1, 2, 3, 4, 5, 6]
  const spHoje = new Date(now + SP)
  let melhor = null
  for (let d = 0; d <= 8; d++) {
    const base = Date.UTC(spHoje.getUTCFullYear(), spHoje.getUTCMonth(), spHoje.getUTCDate() - d)
    if (!dias.includes(new Date(base).getUTCDay())) continue
    for (const h of hs) {
      const [hh, mm] = h.split(':').map(Number)
      const t = base + (hh * 60 + mm) * MIN - SP
      if (t + tol <= now && (melhor == null || t > melhor)) melhor = t
    }
    if (melhor != null) break
  }
  return melhor
}

/** ok · erro · atrasada · aguardando (nunca registrou) · pausada (vigiar desligado) */
export function situacao(r, now = Date.now()) {
  if (!r.vigiar) return 'pausada'
  if (!r.ultima_em) return 'aguardando'
  if (r.ultima_ok === false) return 'erro'
  const esp = ultimoEsperado(r, now)
  if (esp == null) return 'ok'
  const limite = r.a_cada_min ? esp : esp - 10 * MIN
  return new Date(r.ultima_em).getTime() < limite ? 'atrasada' : 'ok'
}

export const SITUACOES = {
  erro: { label: 'Com Erro', icon: '❌', ordem: 0, cls: 'bg-red-500/15 text-red-200 ring-red-500/40', dot: 'bg-red-500' },
  atrasada: { label: 'Atrasada', icon: '⏰', ordem: 1, cls: 'bg-amber-400/15 text-amber-200 ring-amber-400/40', dot: 'bg-amber-400' },
  ok: { label: 'Em Dia', icon: '✓', ordem: 2, cls: 'bg-emerald-500/15 text-emerald-300 ring-emerald-500/40', dot: 'bg-emerald-500' },
  aguardando: { label: 'Aguardando o Primeiro Registro', curto: 'Aguardando', icon: '…', ordem: 3, cls: 'bg-white/5 text-slate-300 ring-white/10', dot: 'bg-slate-500' },
  pausada: { label: 'Sem Vigiar', icon: '⏸', ordem: 4, cls: 'bg-white/5 text-slate-400 ring-white/10', dot: 'bg-slate-700' },
}

export function esperadoTexto(r) {
  const dias = r.dias?.length && r.dias.length < 7 ? ' (' + r.dias.slice().sort().map((d) => DIAS[d]).join(', ') + ')' : ''
  if (r.a_cada_min) return 'A cada ' + (r.a_cada_min >= 60 && r.a_cada_min % 60 === 0 ? r.a_cada_min / 60 + ' h' : r.a_cada_min + ' min')
  if (r.horarios?.length) return 'Todo dia às ' + r.horarios.join(', ') + dias
  return 'Sem Horário Definido'
}
export const DIAS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb']

/** chave da rotina como o banco guarda: minúsculas, espaços viram hífen */
export const chaveDe = (s) => String(s ?? '').trim().toLowerCase().replace(/\s+/g, '-').slice(0, 80)

// ---------------------------------------------------------------- trechos prontos para colar nas rotinas
export function trechos(segredo, rotina = 'nome-da-rotina', maquina = 'PC-Vinicius') {
  const k = segredo || 'SEGREDO'
  return {
    link: `${PING_URL}?k=${k}&rotina=${rotina}&ok=1&maquina=${encodeURIComponent(maquina)}`,
    powershell: `Invoke-RestMethod -Method Post -Uri '${PING_URL}' -Headers @{ 'x-rotina-key' = '${k}' } -ContentType 'application/json; charset=utf-8' -Body (@{ rotina = '${rotina}'; ok = $true; maquina = $env:COMPUTERNAME; mensagem = 'resumo curto' } | ConvertTo-Json)`,
    bash: `curl -s -X POST '${PING_URL}' -H 'x-rotina-key: ${k}' -H 'Content-Type: application/json' -d '{"rotina":"${rotina}","ok":true,"maquina":"'"$(hostname -s)"'","mensagem":"resumo curto"}'`,
    node: `fetch('${PING_URL}', { method: 'POST', headers: { 'x-rotina-key': '${k}', 'Content-Type': 'application/json' }, body: JSON.stringify({ rotina: '${rotina}', ok: true, maquina: require('os').hostname(), mensagem: 'resumo curto' }) }).catch(() => {})`,
    sql: `select public.rotina_registrar('${rotina}', true, 'resumo curto');`,
    prompt: `No fim desta rotina, dando certo ou errado, registre a execução na Central UGW rodando no PowerShell:
Invoke-RestMethod -Method Post -Uri '${PING_URL}' -Headers @{ 'x-rotina-key' = '${k}' } -ContentType 'application/json; charset=utf-8' -Body (@{ rotina = '${rotina}'; ok = $true; maquina = $env:COMPUTERNAME; mensagem = 'resumo de uma linha do que foi feito' } | ConvertTo-Json)
Se algo deu errado ou a rotina não conseguiu terminar, mande ok = $false e ponha o erro em mensagem. Não pule este passo.`,
    agendador: `$a = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument "-NoProfile -WindowStyle Hidden -Command ""Invoke-RestMethod -Uri '${PING_URL}?k=${k}&rotina=${rotina}&ok=1&maquina=$env:COMPUTERNAME'"""
$t = New-ScheduledTaskTrigger -Once -At (Get-Date) -RepetitionInterval (New-TimeSpan -Minutes 15)
Register-ScheduledTask -TaskName 'Central UGW - Sinal de Vida' -Action $a -Trigger $t -Force`,
  }
}

// ---------------------------------------------------------------- dados
const isMissing = (e) => /does not exist|schema cache|PGRST205|PGRST202|42P01|42883/i.test(String(e?.message ?? e))

function exemplo() {
  const iso = (min) => new Date(Date.now() - min * MIN).toISOString()
  const r = (chave, nome, onde, maquina, extra, ultimaMin, ok = true, msg = null) => ({
    chave, nome, onde, maquina, tolerancia_min: 15, vigiar: true, a_cada_min: null, horarios: null, dias: null, ...extra,
    ultima_em: ultimaMin == null ? null : iso(ultimaMin), ultima_ok: ultimaMin == null ? null : ok, ultima_msg: msg, ultima_maquina: maquina,
  })
  const rotinas = [
    r('check-connections', 'Monitor de Conexão', 'Supabase', 'Supabase', { a_cada_min: 3, tolerancia_min: 12 }, 2, true, '{"Leona":{"atualizados":38}}'),
    r('conta-simples-sync', 'Extrato da Conta Simples', 'Supabase', 'Supabase', { horarios: ['00:10'], tolerancia_min: 30 }, 60 * 9, true, '{"ok":true,"novos":4}'),
    r('rotinas-vigia', 'Vigia das Rotinas', 'Supabase', 'Supabase', { a_cada_min: 5 }, 3),
    r('meta-gasto', 'Gasto da Meta', 'Supabase', 'Supabase', { a_cada_min: 30, tolerancia_min: 30 }, 95, false, 'HTTP 500: token da Meta vencido'),
    r('cambio-do-dia', 'Câmbio do Dia', 'PC', 'PC-Vinicius', { horarios: ['07:40'], tolerancia_min: 30 }, 60 * 30),
    r('pc-vinicius-ligado', 'PC-Vinicius Ligado', 'PC', 'PC-Vinicius', { a_cada_min: 15, tolerancia_min: 20 }, 6),
    r('fila-orcamento', 'Fila de Orçamento', 'Mac', 'Mac', { a_cada_min: 7 }, 4, false, 'A rotina travou: sem permissão para abrir o navegador'),
    r('tirar-teste-do-nome', 'Tirar TESTE do Nome', 'PC', 'PC-Vinicius', { horarios: ['10:30'], tolerancia_min: 30 }, null),
  ]
  const execucoes = rotinas.filter((x) => x.ultima_em).flatMap((x, i) => [
    { id: i * 2 + 1, rotina: x.chave, ok: x.ultima_ok, mensagem: x.ultima_msg, maquina: x.ultima_maquina, duracao_ms: 1800, vezes: x.a_cada_min && x.a_cada_min < 10 ? 12 : 1, ate: x.ultima_em, created_at: x.ultima_em },
    { id: i * 2 + 2, rotina: x.chave, ok: true, mensagem: null, maquina: x.ultima_maquina, duracao_ms: 1500, vezes: 1, created_at: new Date(new Date(x.ultima_em).getTime() - 24 * 60 * MIN).toISOString() },
  ])
  return { rotinas, execucoes, segredo: null, previa: true }
}

async function q(p) { const { data, error } = await p; if (error) throw error; return data }

/** carrega rotinas + últimas execuções e atualiza ao vivo */
export function useRotinas() {
  const remoto = !IS_DEMO && !!supabase
  const [dados, setDados] = useState(null)
  const [erro, setErro] = useState(null)

  const reload = useCallback(async () => {
    if (!remoto) { setDados((d) => d ?? exemplo()); return }
    try {
      const desde = new Date(Date.now() - 7 * 24 * 60 * MIN).toISOString()
      const [rotinas, execucoes] = await Promise.all([
        q(supabase.from('rotinas').select('*')),
        q(supabase.from('rotinas_execucoes').select('*').gte('created_at', desde).order('id', { ascending: false }).limit(2000)),
      ])
      let segredo = null
      try { segredo = await q(supabase.rpc('rotinas_segredo')) } catch { /* sem permissão */ }
      setDados({ rotinas, execucoes, segredo, previa: false }); setErro(null)
    } catch (e) {
      if (isMissing(e)) setDados({ ...exemplo(), faltaSql: true })
      else setErro(e.message || String(e))
    }
  }, [remoto])

  useEffect(() => {
    reload()
    if (!remoto) return
    let t
    const ch = supabase.channel('rotinas-realtime')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'rotinas' }, () => { clearTimeout(t); t = setTimeout(reload, 400) })
      .subscribe()
    const parar = aCadaComAbaVisivel(reload, 2 * 60_000) // só com a aba na frente (gasta menos do Supabase)
    return () => { supabase.removeChannel(ch); parar(); clearTimeout(t) }
  }, [remoto, reload])

  const salvar = useCallback(async (chave, patch) => {
    if (!remoto || dados?.previa) {
      setDados((d) => ({ ...d, rotinas: d.rotinas.map((r) => (r.chave === chave ? { ...r, ...patch } : r)) }))
      return
    }
    await q(supabase.from('rotinas').update(patch).eq('chave', chave))
    await reload()
  }, [remoto, dados?.previa, reload])

  const excluir = useCallback(async (chave) => {
    if (!remoto || dados?.previa) { setDados((d) => ({ ...d, rotinas: d.rotinas.filter((r) => r.chave !== chave) })); return }
    await q(supabase.from('rotinas').delete().eq('chave', chave))
    await reload()
  }, [remoto, dados?.previa, reload])

  const chamar = useCallback(async (fn, body) => {
    if (!remoto || dados?.previa) throw new Error('Na prévia não dá para testar: falta rodar o SQL 54 e publicar as funções.')
    const { data, error } = await supabase.functions.invoke(fn, { body })
    if (error) {
      let msg = error.message
      try { msg = (await error.context.json()).erro ?? msg } catch { /* sem corpo */ }
      throw new Error(msg)
    }
    await reload()
    return data
  }, [remoto, dados?.previa, reload])

  return { dados, erro, reload, salvar, excluir, testar: (rotina) => chamar('rotina-ping', { rotina, ok: true, maquina: 'Central (Teste)', mensagem: 'teste pelo botão da Central' }), conferir: () => chamar('rotinas-vigia', {}) }
}

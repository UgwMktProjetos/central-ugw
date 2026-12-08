// Erros do fluxo do Leona: o Leona chama a função "leona-erro" (supabase/painel/leona-erro.ts), que grava em
// public.leona_erros (supabase/sql/26_leona_erros.sql). Aqui: lista ao vivo + aviso na tela (som, notificação e toast).
// Sem a tabela (prévia / demo), usa exemplos guardados neste navegador.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { supabase } from './backendSupabase'
import { playAlertSound, showLocalNotification } from './notify'
import { IS_DEMO, useStore } from './store'
import { comCor } from './cores'
import { fmtMoney, fmtPhone, uid } from './utils'

export const LEONA_ERRO_URL = 'https://nbqyfxbadjmxjxwjxnud.supabase.co/functions/v1/leona-erro'
export const LEONA_ERRO_HEADER = 'x-leona-key'
const LOCAL_KEY = 'cc-leona-erros-previa-v3'

// ---------------------------------------------------------------- nome e cor de cada erro
// Nome: "erro_pagamento_spei" → "Erro de Pagamento SPEI".
// Cada palavra começa com maiúscula, menos artigos / preposições (de, do, da, no, para…); siglas ficam em maiúsculas
// e palavras comuns ganham acento (nao → Não, cartao → Cartão). Depois de "Erro" / "Falha" entra um "de" se o Leona não mandou.
const SIGLAS = new Set(['spei', 'pix', 'oxxo', 'api', 'cpf', 'cnpj', 'curp', 'rfc', 'clabe', 'url', 'qr', 'id', 'sms', 'otp', 'mx', 'br', 'usd', 'brl', 'mxn', 'ia', 'crm', 'cep', 'ted', 'doc', 'boleto_pdf'])
const MINUSCULAS = new Set(['de', 'do', 'da', 'dos', 'das', 'e', 'o', 'a', 'os', 'as', 'em', 'no', 'na', 'nos', 'nas', 'para', 'pra', 'por', 'pelo', 'pela', 'com', 'sem', 'ao', 'aos', 'à', 'às', 'um', 'uma', 'ou',
  'del', 'la', 'el', 'los', 'las', 'en', 'y', 'con', 'por', 'al', 'of', 'the', 'to', 'in', 'on', 'and'])
const ACENTOS = { nao: 'não', cartao: 'cartão', invalido: 'inválido', invalida: 'inválida', codigo: 'código', integracao: 'integração', cobranca: 'cobrança', transferencia: 'transferência',
  deposito: 'depósito', numero: 'número', conexao: 'conexão', sessao: 'sessão', informacao: 'informação', informacoes: 'informações', transacao: 'transação', verificacao: 'verificação',
  validacao: 'validação', aprovacao: 'aprovação', automacao: 'automação', funcao: 'função', reembolsavel: 'reembolsável', mes: 'mês', ate: 'até', ja: 'já', tecnica: 'técnica', tecnico: 'técnico', critico: 'crítico', critica: 'crítica', generico: 'genérico', generica: 'genérica', temporario: 'temporário', temporaria: 'temporária', pagina: 'página', usuario: 'usuário', periodo: 'período', credito: 'crédito', debito: 'débito', metodo: 'método', invalidos: 'inválidos', expiracao: 'expiração', conteudo: 'conteúdo', midia: 'mídia', audio: 'áudio', video: 'vídeo', endereco: 'endereço', saida: 'saída', reembolsavel: 'reembolsável' }
/** "erro_pagamento_spei" → "Erro de Pagamento SPEI"; "cartao_recusado" → "Cartão Recusado" */
// "erro_desconhecido" vira "Erro Desconhecido" (sem "de" antes de adjetivo); "erro_pagamento" vira "Erro de Pagamento"
const SUBSTANTIVOS = new Set(['pedido', 'dado', 'dados', 'estado', 'resultado', 'mercado', 'contrato', 'chamado', 'conteudo', 'conteúdo', 'metodo', 'método', 'periodo', 'período', 'credito', 'crédito', 'debito', 'débito', 'agendamento', 'canal', 'sinal', 'portal', 'total', 'jornal', 'cliente', 'agente', 'parente'])
const adjetivo = (w) => !SUBSTANTIVOS.has(w) && (/(ido|ida|ado|ada|ivel|ível|ico|ica|oso|osa|ente|ante|al|eiro|eira)$/.test(w) || ['grave', 'geral', 'interno', 'interna', 'externo', 'externa', 'temporario', 'temporário', 'inesperado', 'desconhecido', 'generico', 'genérico'].includes(w))
export function nomeTipo(t) {
  const palavras = String(t || 'erro').trim().toLowerCase().split(/[\s_\-.]+/).filter(Boolean)
  if (['erro', 'falha'].includes(palavras[0]) && palavras[1] && !MINUSCULAS.has(palavras[1]) && !adjetivo(palavras[1])) palavras.splice(1, 0, 'de')
  return palavras.map((p, i) => {
    if (SIGLAS.has(p)) return p.toUpperCase()
    const w = ACENTOS[p] ?? p
    if (i > 0 && MINUSCULAS.has(w)) return w
    return w.charAt(0).toUpperCase() + w.slice(1)
  }).join(' ')
}

// Cor = categoria do erro (paleta única do app, src/lib/cores.js). A categoria sai das palavras do "tipo".
// São 5 grupos; a ordem das regras importa: a primeira que bate vence.
const GRUPOS = [
  { key: 'pagamento', label: 'Pagamento', icon: '💳', cor: 'vermelho', porque: 'A lead tentou pagar e o dinheiro não entrou, ou o prazo venceu (cartão recusado, SPEI, OXXO ou PIX). É uma venda sendo perdida: o mais urgente.' },
  { key: 'reembolso', label: 'Reembolso', icon: '↩️', cor: 'amarelo', porque: 'Dinheiro que já tinha entrado está saindo (estorno, chargeback ou cancelamento).' },
  { key: 'sistema', label: 'Sistema e Fluxo', icon: '⚙️', cor: 'roxo', porque: 'Falha no Leona ou nas integrações: webhook, checkout, mensagem que não saiu ou lead travada no fluxo.' },
  { key: 'lead', label: 'Dados da Lead', icon: '👤', cor: 'rosa', porque: 'Informação da lead errada ou ausente (telefone, e-mail, CPF ou CURP). Basta corrigir o cadastro.' },
  { key: 'outro', label: 'Outros', icon: '⚪', cor: 'branco', porque: 'Testes e erros que não se encaixaram em nenhum grupo. Vale dar um nome mais claro ao erro no Leona.' },
]
export const CATEGORIAS = GRUPOS.map(comCor)
const REGRAS = [
  ['outro', /teste|test/],
  ['reembolso', /reembols|estorn|refund|chargeback|cancel|contest/],
  ['pagamento', /expir|vencid|venceu|prazo|abandon/],
  ['sistema', /api|webhook|integra|sistema|servidor|server|http|checkout|gateway|token|conex|tecnic|500|404|crash|bug|envi|mensag|msg|link|template|entreg|bloque|midia|audio|imagem|video|arquivo|fluxo|etapa|bot|respost|loop|trav|parad|inativ|atendiment|humano|timeout/],
  ['lead', /lead|dado|telefon|phone|numer|email|e_mail|cadastr|invalid|nome|cpf|curp|rfc|endere|duplic/],
  ['pagamento', /pag|cartao|card|spei|oxxo|pix|boleto|cobran|recusad|negad|transfer|clabe|deposit|saldo|fraud|compra|venda|valor/],
]
const semAcento = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
export const categoriaDe = (tipo) => { const t = semAcento(tipo); const k = REGRAS.find(([, re]) => re.test(t))?.[0] ?? 'outro'; return CATEGORIAS.find((c) => c.key === k) }
export const corTipo = (tipo) => categoriaDe(tipo).chip
/** variável do Leona que não foi trocada pelo valor (ex.: "{full_name}") */
export const variavelVazia = (v) => /^\s*\{+\s*[\w.\- ]+\s*\}+\s*$/.test(String(v ?? ''))

const isMissingTable = (e) => /does not exist|schema cache|PGRST205|42P01/i.test(String(e?.message ?? e))
async function q(p) { const { data, error } = await p; if (error) throw error; return data }

function makeRemote() {
  return {
    local: false,
    load: () => q(supabase.from('leona_erros').select('*').order('created_at', { ascending: false }).limit(1000)),
    subscribe(fn) {
      const ch = supabase.channel('leona-erros-realtime').on('postgres_changes', { event: '*', schema: 'public', table: 'leona_erros' }, fn)
      ch.subscribe()
      return () => supabase.removeChannel(ch)
    },
    updateMany: (ids, patch) => q(supabase.from('leona_erros').update(patch).in('id', ids)),
    remove: (id) => q(supabase.from('leona_erros').delete().eq('id', id)),
    async testar(dados) {
      const { data, error } = await supabase.functions.invoke('leona-erro', { body: dados })
      if (error) {
        let msg = error.message
        try { msg = (await error.context.json()).erro ?? msg } catch { /* sem corpo */ }
        throw new Error(msg)
      }
      return data
    },
  }
}

function exemplo() {
  const iso = (min) => new Date(Date.now() - min * 60_000).toISOString()
  const r = (min, tipo, valor, funil, nome, telefone, visto = true) => ({ id: uid(), tipo, valor, funil, nome, telefone, dados: { tipo, valor, funil, nome, telefone }, teste: false, telegram_ok: true, visto, visto_por: visto ? 'Vinícius' : null, visto_em: visto ? iso(min - 5) : null, created_at: iso(min) })
  // um exemplo de cada categoria, na ordem de urgência
  return [
    r(2, 'erro_pagamento_spei', 249, 'MELHORA DE FUNIL', 'Lucía Hernández', '5215512345678', false),
    r(9, 'reembolso_solicitado', 97, 'MELHORA DE FUNIL', 'Fernanda Costa', '5511912345678', false),
    r(21, 'oxxo_vencido', 47, 'MELHORA DE FUNIL', 'João Pereira', '5521998765432', false),
    r(35, 'link_de_pagamento_nao_enviado', 97, 'Funil Receitas', 'Maria Souza', '5511987654321'),
    r(52, 'lead_parada_no_fluxo', null, 'MELHORA DE FUNIL', 'Pedro Gómez', '5215598765432'),
    r(80, 'falha_webhook_checkout', 197, 'Funil Receitas', 'Carlos Alves', '5541999887766'),
    r(110, 'telefone_invalido', null, 'Funil Receitas', 'Ana Lima', '5531991234567'),
    r(150, 'erro_desconhecido', null, 'Funil Receitas', 'Rafael Martins', '5511934567890'),
    { ...r(200, 'teste_da_central', 97, 'MELHORA DE FUNIL', 'Lead de Teste', '5511999990000'), teste: true },
  ]
}
function makeLocal() {
  const listeners = new Set()
  const load = () => { try { const d = JSON.parse(localStorage.getItem(LOCAL_KEY)); if (d) return d } catch { /* nada */ } const d = exemplo(); save(d); return d }
  const save = (d) => { try { localStorage.setItem(LOCAL_KEY, JSON.stringify(d)) } catch { /* sem storage */ } }
  const fire = () => listeners.forEach((fn) => fn())
  return {
    local: true,
    async load() { return load() },
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn) },
    async updateMany(ids, patch) { const s = new Set(ids); save(load().map((r) => (s.has(r.id) ? { ...r, ...patch } : r))); fire() },
    async remove(id) { save(load().filter((r) => r.id !== id)); fire() },
    async testar(d) {
      const row = { id: uid(), tipo: d.tipo, valor: d.valor, funil: d.funil, nome: d.nome, telefone: d.telefone, dados: d, teste: true, telegram_ok: false, visto: false, created_at: new Date().toISOString() }
      save([row, ...load()]); fire(); return { ok: true, telegram: false }
    },
    async reset() { localStorage.removeItem(LOCAL_KEY); fire() },
  }
}

const Ctx = createContext(null)
export const useLeonaErros = () => useContext(Ctx)

export function LeonaErrosProvider({ children }) {
  const { derived, toast } = useStore()
  const logado = !!derived?.me
  const [store, setStore] = useState(() => (IS_DEMO || !supabase ? makeLocal() : makeRemote()))
  const [lista, setLista] = useState(null)
  const vistos = useRef(null) // ids já conhecidos (para avisar só dos novos)

  const reload = useCallback(async () => {
    try { setLista(await store.load()) } catch (e) {
      if (!store.local && isMissingTable(e)) setStore(makeLocal())
      else toast?.(e.message || String(e), 'err', 6000)
    }
  }, [store, toast])

  useEffect(() => {
    if (!logado) return
    reload()
    let t
    return store.subscribe(() => { clearTimeout(t); t = setTimeout(reload, 150) })
  }, [logado, store, reload])

  // aviso na hora quando chega erro novo (som + notificação do sistema + toast vermelho)
  useEffect(() => {
    if (!lista) return
    if (!vistos.current) { vistos.current = new Set(lista.map((e) => e.id)); return }
    const novos = lista.filter((e) => !vistos.current.has(e.id))
    novos.forEach((e) => vistos.current.add(e.id))
    for (const e of novos) {
      if (Date.now() - new Date(e.created_at).getTime() > 10 * 60_000) continue
      const title = `🚨 Erro no Leona${e.teste ? ' (teste)' : ''}: ${nomeTipo(e.tipo)}`
      const body = [e.funil, e.nome, e.telefone && fmtPhone(e.telefone), e.valor != null && fmtMoney(e.valor)].filter(Boolean).join(' · ')
      playAlertSound()
      showLocalNotification(title, body, `leona-erro-${e.id}`, '/#/erros')
      toast?.(`${title}${body ? ' — ' + body : ''}`, 'err', 10000)
    }
  }, [lista, toast])

  const run = useCallback(async (fn, ok) => {
    try { const r = await fn(); if (ok) toast(ok); return r } catch (e) { toast(e.message || String(e), 'err', 6000); throw e }
  }, [toast])

  const act = useMemo(() => ({
    marcarVisto: (ids, visto = true) => ids.length && run(() => store.updateMany(ids, visto ? { visto: true, visto_por: derived?.me?.name ?? null, visto_em: new Date().toISOString() } : { visto: false, visto_por: null, visto_em: null }).then(reload)),
    excluir: (id) => run(() => store.remove(id).then(reload), 'Aviso apagado'),
    testar: () => run(() => store.testar({ tipo: 'teste_da_central', valor: 97, funil: 'MELHORA DE FUNIL', nome: 'Lead de Teste', telefone: '5511999990000' }).then((r) => { reload(); return r }),
      null),
    resetPrevia: () => run(() => store.reset().then(reload), 'Prévia zerada'),
  }), [run, store, reload, derived?.me?.name])

  const naoVistos = lista?.filter((e) => !e.visto).length ?? 0
  const value = useMemo(() => ({ lista, naoVistos, act, local: store.local }), [lista, naoVistos, act, store.local])
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

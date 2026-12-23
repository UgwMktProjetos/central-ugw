// Erros dos Chips: tabela public.chip_erros (supabase/sql/70_chip_erros.sql).
// Cada linha é um erro que um chip deu. Sem a tabela (prévia / demo), fica neste navegador.
import { supabase } from './backendSupabase'
import { IS_DEMO } from './store'
import { uid } from './utils'

const LOCAL_KEY = 'cc-chip-erros-previa-v1'
export const isMissingTable = (e) => /does not exist|schema cache|PGRST205|42P01/i.test(String(e?.message ?? e))
async function q(p) { const { data, error } = await p; if (error) throw error; return data }

export const ONDE = [
  { value: 'whatsapp', label: 'WhatsApp' },
  { value: 'chipflow', label: 'ChipFlow' },
  { value: 'leona', label: 'Leona' },
  { value: 'outro', label: 'Outro' },
]
export const APPS = ['Watusi', 'WhatsApp Oficial Clonado', 'WhatsApp Oficial', 'WhatsApp Business']
export const ERROS = [
  'Código Não Chega',
  'Erro de Segurança',
  'Não Conecta',
  'QR Code Não Conecta',
  'Caiu em Menos de 12 Horas',
  'Desconectou',
  'Caiu para Análise',
  'Tomou Restrição',
  'Restrito na BM',
  'Caiu ao Trocar de App',
  'Outro',
]
export const ondeLabel = (v) => ONDE.find((o) => o.value === v)?.label ?? v ?? '—'

export function makeRemote() {
  return {
    local: false,
    load: () => q(supabase.from('chip_erros').select('*').order('created_at', { ascending: false }).limit(3000)),
    add: async (row) => q(supabase.from('chip_erros').insert(row).select('*').single()),
    update: (id, patch) => q(supabase.from('chip_erros').update(patch).eq('id', id)),
    remove: (id) => q(supabase.from('chip_erros').delete().eq('id', id)),
    subscribe(fn) {
      const ch = supabase.channel('chip-erros-realtime').on('postgres_changes', { event: '*', schema: 'public', table: 'chip_erros' }, fn).subscribe()
      return () => supabase.removeChannel(ch)
    },
  }
}

export function makeLocal() {
  const save = (d) => { try { localStorage.setItem(LOCAL_KEY, JSON.stringify(d)) } catch { /* sem storage */ } }
  const load = () => { try { return JSON.parse(localStorage.getItem(LOCAL_KEY)) ?? [] } catch { return [] } }
  return {
    local: true,
    async load() { return load() },
    async add(row) { const n = { id: uid(), created_at: new Date().toISOString(), resolvido: false, ...row }; save([n, ...load()]); return n },
    async update(id, patch) { save(load().map((r) => (r.id === id ? { ...r, ...patch } : r))) },
    async remove(id) { save(load().filter((r) => r.id !== id)) },
    subscribe() { return () => {} },
  }
}

export const novoStore = () => (IS_DEMO || !supabase ? makeLocal() : makeRemote())

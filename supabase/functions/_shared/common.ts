// Utilitários compartilhados pelas Edge Functions
import { createClient } from 'npm:@supabase/supabase-js@2.45.4'
import webpush from 'npm:web-push@3.6.7'

export const admin = createClient(
  Deno.env.get('SUPABASE_URL')!,
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
  { auth: { persistSession: false } },
)

export const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } })

/** Chamadas do cron precisam do header x-cron-secret.
 *  O segredo é gerado dentro do banco (tabela cron_config) — ninguém precisa digitá-lo.
 *  Se existir o secret CRON_SECRET nas Functions, ele tem prioridade. */
export async function checkCron(req: Request) {
  const got = req.headers.get('x-cron-secret')
  if (!got) return false
  const env = Deno.env.get('CRON_SECRET')
  if (env) return got === env
  const { data } = await admin.from('cron_config').select('secret').eq('id', 1).single()
  return !!data?.secret && data.secret === got
}

export async function getSettings() {
  const { data } = await admin.from('settings').select('*').eq('id', 1).single()
  return data
}

// ---------------------------------------------------------------- push
const VAPID_PUBLIC = Deno.env.get('VAPID_PUBLIC_KEY')
const VAPID_PRIVATE = Deno.env.get('VAPID_PRIVATE_KEY')
if (VAPID_PUBLIC && VAPID_PRIVATE) {
  webpush.setVapidDetails(Deno.env.get('VAPID_SUBJECT') ?? 'mailto:alertas@example.com', VAPID_PUBLIC, VAPID_PRIVATE)
}

export async function sendPushAll(payload: { title: string; body: string; tag?: string; url?: string; urgent?: boolean }) {
  if (!VAPID_PUBLIC || !VAPID_PRIVATE) return
  const { data: subs } = await admin.from('push_subscriptions').select('*')
  await Promise.all((subs ?? []).map(async (s) => {
    try {
      await webpush.sendNotification(
        { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
        JSON.stringify(payload),
        { urgency: payload.urgent ? 'high' : 'normal', TTL: 3600 },
      )
    } catch (e) {
      // inscrição expirada → remove
      if (e?.statusCode === 404 || e?.statusCode === 410) {
        await admin.from('push_subscriptions').delete().eq('endpoint', s.endpoint)
      }
    }
  }))
}

// ---------------------------------------------------------------- canais extras
export async function sendTelegram(chatId: string, text: string) {
  const token = Deno.env.get('TELEGRAM_BOT_TOKEN')
  if (!token || !chatId) return
  await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: chatId, text, parse_mode: 'HTML', disable_web_page_preview: true }),
  })
}

export async function sendEmail(to: string, subject: string, html: string) {
  const key = Deno.env.get('RESEND_API_KEY')
  const from = Deno.env.get('ALERT_EMAIL_FROM') ?? 'Central de Contingência <onboarding@resend.dev>'
  if (!key || !to) return
  await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from, to: to.split(',').map((x) => x.trim()).filter(Boolean), subject, html }),
  })
}

/**
 * Mensagem em grupo de WhatsApp usando um número que NÃO é de contingência.
 * Funciona com qualquer API que aceite POST JSON (Evolution API, Z-API, Leona etc.).
 * Configure WHATSAPP_ALERT_URL e, se precisar, WHATSAPP_ALERT_TOKEN.
 * O corpo enviado é { group, text } — ajuste aqui se sua API usar outro formato.
 */
export async function sendWhatsAppGroup(group: string, text: string) {
  const url = Deno.env.get('WHATSAPP_ALERT_URL')
  if (!url || !group) return
  const token = Deno.env.get('WHATSAPP_ALERT_TOKEN')
  await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}`, apikey: token } : {}) },
    body: JSON.stringify({ group, number: group, text }),
  })
}

/** Envia para todos os canais extras ligados nas configurações */
export async function broadcast(settings: any, subject: string, text: string, html?: string) {
  const jobs: Promise<unknown>[] = []
  if (settings?.alert_telegram) jobs.push(sendTelegram(settings.telegram_chat_id, html ?? text))
  if (settings?.alert_email) jobs.push(sendEmail(settings.alert_email_to, subject, (html ?? text).replace(/\n/g, '<br>')))
  if (settings?.alert_whatsapp) jobs.push(sendWhatsAppGroup(settings.whatsapp_group_id, text.replace(/<[^>]+>/g, '')))
  await Promise.allSettled(jobs)
}

export const digits = (s: string) => (s ?? '').replace(/\D/g, '')

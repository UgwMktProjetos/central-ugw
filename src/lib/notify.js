// Notificações: service worker, push (VAPID), notificação local e som de alerta.

let swReg = null

export async function registerSW() {
  if (!('serviceWorker' in navigator)) return null
  try {
    swReg = await navigator.serviceWorker.register('/sw.js')
    return swReg
  } catch { return null }
}

export const notifSupported = () => 'Notification' in window
export const notifPermission = () => (notifSupported() ? Notification.permission : 'unsupported')

function urlB64ToUint8Array(base64) {
  const pad = '='.repeat((4 - (base64.length % 4)) % 4)
  const raw = atob((base64 + pad).replace(/-/g, '+').replace(/_/g, '/'))
  return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)))
}

/** Pede permissão e inscreve no push do servidor (se houver VAPID configurado) */
export async function enableNotifications(saveSubscription) {
  if (!notifSupported()) throw new Error('Este navegador não suporta notificações. No iPhone, instale o app na tela inicial primeiro.')
  const perm = await Notification.requestPermission()
  if (perm !== 'granted') throw new Error('Permissão de notificação negada.')
  const vapid = import.meta.env.VITE_VAPID_PUBLIC_KEY
  const reg = swReg ?? (await navigator.serviceWorker?.ready)
  if (vapid && reg?.pushManager) {
    let sub = await reg.pushManager.getSubscription()
    if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlB64ToUint8Array(vapid) })
    await saveSubscription?.(sub)
    return 'push'
  }
  return 'local'
}

export async function showLocalNotification(title, body, tag, url = '/') {
  if (notifPermission() !== 'granted') return
  const opts = { body, tag, renotify: true, icon: '/icon-192.png', badge: '/icon-192.png', vibrate: [300, 100, 300, 100, 300], data: { url } }
  try {
    const reg = swReg ?? (await navigator.serviceWorker?.getRegistration())
    if (reg) return reg.showNotification(title, opts)
  } catch { /* fallback abaixo */ }
  try { new Notification(title, opts) } catch { /* ignore */ }
}

let ctx = null
/** Sirene curta (3 bipes) — toca com o app aberto */
export function playAlertSound(kind = 'alert') {
  try {
    ctx = ctx ?? new (window.AudioContext || window.webkitAudioContext)()
    if (ctx.state === 'suspended') ctx.resume()
    const t0 = ctx.currentTime
    const notes = kind === 'soft' ? [660] : [880, 660, 880, 660]
    notes.forEach((f, i) => {
      const o = ctx.createOscillator(); const g = ctx.createGain()
      o.type = 'square'; o.frequency.value = f
      g.gain.setValueAtTime(0.0001, t0 + i * 0.18)
      g.gain.exponentialRampToValueAtTime(0.25, t0 + i * 0.18 + 0.02)
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + i * 0.18 + 0.16)
      o.connect(g).connect(ctx.destination)
      o.start(t0 + i * 0.18); o.stop(t0 + i * 0.18 + 0.17)
    })
    navigator.vibrate?.([300, 100, 300])
  } catch { /* sem áudio */ }
}

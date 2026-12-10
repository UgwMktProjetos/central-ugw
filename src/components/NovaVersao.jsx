// Atualização automática: a cada poucos minutos (e quando a janela volta ao foco) vê se saiu uma versão nova da Central.
// Se saiu: com a janela escondida, recarrega sozinho; com a janela na frente, mostra uma faixa e recarrega
// assim que a pessoa sair da janela (ou na hora, clicando em "Atualizar agora").
import { useEffect, useState } from 'react'

const INTERVALO = 3 * 60_000
const scriptAtual = () => document.querySelector('script[type="module"][src*="assets/index-"]')?.getAttribute('src')?.split('/').pop() ?? null

async function versaoNoAr() {
  const r = await fetch(`./index.html?v=${Date.now()}`, { cache: 'no-store' })
  if (!r.ok) return null
  return (await r.text()).match(/assets\/(index-[\w-]+\.js)/)?.[1] ?? null
}

export default function NovaVersao() {
  const [nova, setNova] = useState(false)

  useEffect(() => {
    const atual = scriptAtual()
    if (!atual) return // rodando em desenvolvimento: nada a fazer
    let vivo = true
    const checar = async () => {
      try {
        const v = await versaoNoAr()
        if (!vivo || !v || v === atual) return
        if (document.hidden) window.location.reload()
        else setNova(true)
      } catch { /* sem internet: tenta depois */ }
    }
    const aoMudar = () => { if (document.hidden) { if (nova) window.location.reload() } else checar() }
    const t = setInterval(checar, INTERVALO)
    document.addEventListener('visibilitychange', aoMudar)
    window.addEventListener('focus', checar)
    checar()
    return () => { vivo = false; clearInterval(t); document.removeEventListener('visibilitychange', aoMudar); window.removeEventListener('focus', checar) }
  }, [nova])

  if (!nova) return null
  return (
    <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-[60] flex items-center gap-3 rounded-2xl bg-white text-black px-4 py-2.5 shadow-2xl ring-1 ring-black/10 text-sm max-w-[95vw]">
      <span>🔄 Saiu uma versão nova da Central.</span>
      <button onClick={() => window.location.reload()} className="rounded-lg bg-black text-white px-3 py-1.5 font-semibold hover:bg-neutral-800">Atualizar agora</button>
    </div>
  )
}

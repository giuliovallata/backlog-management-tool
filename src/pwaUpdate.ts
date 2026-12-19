import { registerSW } from 'virtual:pwa-register'

let update: ((reloadPage?: boolean) => Promise<void>) | null = null
let available = false
export function pwaUpdateAvailable(): boolean { return available }
export function initPwaUpdates(): void {
  update = registerSW({ immediate:true, onNeedRefresh() {
    available = true
    window.dispatchEvent(new Event('pwa-update-available'))
  } })
}
export async function activatePwaUpdate(): Promise<void> {
  if (!update) throw new Error('Aggiornamento non ancora pronto')
  await update(true)
  available = false
}

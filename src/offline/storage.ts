import { emptySnapshot, type Snapshot, type SyncOperation } from './model'

export type OfflineDocument = {
  schema: 1; scope: string; ownerId: string; initialized: boolean;
  confirmed: Snapshot; view: Snapshot; operations: SyncOperation[];
  lastSyncAt: string | null
}

const databaseName = 'backlog-management-offline'
const storeName = 'workspaces'

export function workspaceScope(projectUrl: string, ownerId: string): string {
  return `${globalThis.location?.origin ?? 'unknown'}|${new URL(projectUrl).origin}|${ownerId}`
}

export function newDocument(scope: string, ownerId: string): OfflineDocument {
  return { schema: 1, scope, ownerId, initialized: false, confirmed: emptySnapshot(),
    view: emptySnapshot(), operations: [], lastSyncAt: null }
}

function openDatabase(): Promise<IDBDatabase> {
  if (!globalThis.indexedDB) return Promise.reject(new Error('Archivio locale non disponibile su questo dispositivo'))
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(databaseName, 1)
    request.onupgradeneeded = () => {
      const database = request.result
      if (!database.objectStoreNames.contains(storeName)) database.createObjectStore(storeName, { keyPath: 'scope' })
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('Apertura archivio locale non riuscita'))
    request.onblocked = () => reject(new Error('Chiudi le altre schede dell’app per aggiornare l’archivio locale'))
  })
}

export async function readDocument(scope: string): Promise<OfflineDocument | null> {
  const database = await openDatabase()
  try {
    return await new Promise((resolve, reject) => {
      const request = database.transaction(storeName, 'readonly').objectStore(storeName).get(scope)
      request.onsuccess = () => {
        const document = request.result as OfflineDocument | undefined
        if (document && document.schema !== 1) reject(new Error('Versione archivio locale non supportata'))
        else resolve(document ?? null)
      }
      request.onerror = () => reject(request.error ?? new Error('Lettura archivio locale non riuscita'))
    })
  } finally { database.close() }
}

// Read and write stay inside one IndexedDB transaction. A successful UI action
// means both its projection and operation queue are durable on this device.
export async function changeDocument(
  scope: string, ownerId: string, change: (document: OfflineDocument) => OfflineDocument
): Promise<OfflineDocument> {
  const database = await openDatabase()
  try {
    return await new Promise((resolve, reject) => {
      const transaction = database.transaction(storeName, 'readwrite')
      const store = transaction.objectStore(storeName)
      const request = store.get(scope)
      let updated: OfflineDocument | null = null
      request.onsuccess = () => {
        try {
          const current = (request.result as OfflineDocument | undefined) ?? newDocument(scope, ownerId)
          if (current.schema !== 1 || current.ownerId !== ownerId) throw new Error('Archivio locale di un altro account')
          updated = change(structuredClone(current))
          if (updated.scope !== scope || updated.ownerId !== ownerId || updated.schema !== 1) throw new Error('Archivio locale non valido')
          store.put(updated)
        } catch (cause) { transaction.abort(); reject(cause) }
      }
      request.onerror = () => reject(request.error ?? new Error('Lettura archivio locale non riuscita'))
      transaction.oncomplete = () => resolve(updated as OfflineDocument)
      transaction.onerror = () => reject(transaction.error ?? new Error('Salvataggio locale non riuscito'))
      transaction.onabort = () => reject(transaction.error ?? new Error('Salvataggio locale interrotto'))
    })
  } finally { database.close() }
}

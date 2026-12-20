/**
 * Project folder: one folder on disk that holds the mission .dat files.
 * Uses the File System Access API (Chromium browsers: Chrome, Edge, Opera…).
 * The chosen folder is remembered in IndexedDB between visits; the browser
 * asks for permission again the first time it is used in a new session.
 */

type FileHandleLike = {
  kind: 'file'
  name: string
  getFile: () => Promise<File>
  createWritable: () => Promise<{
    write: (data: Blob) => Promise<void>
    close: () => Promise<void>
  }>
}

export type DirHandle = {
  kind: 'directory'
  name: string
  values: () => AsyncIterable<FileHandleLike | { kind: 'directory'; name: string }>
  getFileHandle: (
    name: string,
    opts?: { create?: boolean },
  ) => Promise<FileHandleLike>
  queryPermission?: (d: { mode: 'read' | 'readwrite' }) => Promise<string>
  requestPermission?: (d: { mode: 'read' | 'readwrite' }) => Promise<string>
}

type DirPickerWindow = Window & {
  showDirectoryPicker?: (opts?: {
    id?: string
    mode?: 'read' | 'readwrite'
    startIn?: DirHandle
  }) => Promise<DirHandle>
}

const DB_NAME = 'cf-mission-editor'
const STORE = 'handles'
const KEY = 'project-folder'

function isFramed(): boolean {
  try {
    return window.self !== window.top
  } catch {
    return true
  }
}

/** True where the browser can pick a folder and write into it. */
export function projectFolderSupported(): boolean {
  if (typeof window === 'undefined') return false
  return !!(window as DirPickerWindow).showDirectoryPicker && !isFramed()
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1)
    req.onupgradeneeded = () => req.result.createObjectStore(STORE)
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

async function dbGet(): Promise<DirHandle | null> {
  try {
    const db = await openDb()
    return await new Promise((resolve) => {
      const r = db.transaction(STORE).objectStore(STORE).get(KEY)
      r.onsuccess = () => resolve((r.result as DirHandle) ?? null)
      r.onerror = () => resolve(null)
    })
  } catch {
    return null
  }
}

async function dbSet(handle: DirHandle | null): Promise<void> {
  try {
    const db = await openDb()
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE, 'readwrite')
      const s = tx.objectStore(STORE)
      if (handle) s.put(handle, KEY)
      else s.delete(KEY)
      tx.oncomplete = () => resolve()
      tx.onerror = () => resolve()
    })
  } catch {
    /* remembering the folder is a convenience only */
  }
}

/** The remembered folder (without asking for permission), or null. */
export async function loadRememberedFolder(): Promise<DirHandle | null> {
  if (!projectFolderSupported()) return null
  return dbGet()
}

/**
 * Opens the system folder picker (must be called from a click) and remembers
 * the choice. Returns null if cancelled.
 */
export async function chooseProjectFolder(
  startIn?: DirHandle | null,
): Promise<DirHandle | null> {
  const w = window as DirPickerWindow
  if (!w.showDirectoryPicker) return null
  try {
    const dir = await w.showDirectoryPicker({
      id: 'cf-project',
      mode: 'readwrite',
      ...(startIn ? { startIn } : {}),
    })
    await dbSet(dir)
    return dir
  } catch {
    return null
  }
}

export async function forgetProjectFolder(): Promise<void> {
  await dbSet(null)
}

/**
 * Makes sure we may read and write the folder; a remembered handle needs a
 * fresh permission grant after the browser was restarted (must be called from
 * a click in that case).
 */
export async function ensureFolderAccess(dir: DirHandle): Promise<boolean> {
  try {
    const opts = { mode: 'readwrite' as const }
    if (!dir.queryPermission) return true
    if ((await dir.queryPermission(opts)) === 'granted') return true
    if (!dir.requestPermission) return false
    return (await dir.requestPermission(opts)) === 'granted'
  } catch {
    return false
  }
}

/** True when the folder can be written right now, without asking the user. */
export async function hasFolderAccess(dir: DirHandle): Promise<boolean> {
  try {
    if (!dir.queryPermission) return true
    return (await dir.queryPermission({ mode: 'readwrite' })) === 'granted'
  } catch {
    return false
  }
}

export type FolderDat = { name: string; size: number; modified: number }

/** The .dat / .txt files directly inside the folder, newest first. */
export async function listFolderDats(dir: DirHandle): Promise<FolderDat[]> {
  const out: FolderDat[] = []
  for await (const entry of dir.values()) {
    if (entry.kind !== 'file' || !/\.(dat|txt)$/i.test(entry.name)) continue
    try {
      const f = await (entry as FileHandleLike).getFile()
      out.push({ name: entry.name, size: f.size, modified: f.lastModified })
    } catch {
      /* unreadable file: skip */
    }
  }
  return out.sort((a, b) => b.modified - a.modified)
}

export async function readFolderFile(
  dir: DirHandle,
  name: string,
): Promise<File> {
  return (await dir.getFileHandle(name)).getFile()
}

export async function writeFolderFile(
  dir: DirHandle,
  name: string,
  blob: Blob,
): Promise<void> {
  const fh = await dir.getFileHandle(name, { create: true })
  const w = await fh.createWritable()
  await w.write(blob)
  await w.close()
}

/**
 * Key for matching a map with its mission file: case, spaces/brackets and
 * leading zeros are ignored ("Mission (01).png" ~ "mission_1.dat").
 */
export function pairKey(fileName: string): string {
  return fileName
    .replace(/\.[^.]+$/, '')
    .toLowerCase()
    .replace(/\d+/g, (d) => String(parseInt(d, 10)))
    .replace(/[^a-z0-9]+/g, '')
}

/**
 * The pairing key of the map picture shared by several game modes:
 * "Remix Mission (07).dat" and "Original Mission (07).dat" both use "Mission (07).png".
 */
export function sharedKey(fileName: string): string {
  return pairKey(fileName.replace(/^[a-z]+ (?=mission\b)/i, ''))
}

/** The pairing key of the Original mission's own picture: "Remix Mission (01).dat" -> "Original Mission (01).png". */
export function originalKey(fileName: string): string {
  return 'original' + sharedKey(fileName)
}

/**
 * A .dat without a picture of its own takes the shared one ("Mission (NN).png"),
 * else the Original mission's ("Original Mission (NN).png": the Remix missions are
 * copies of the Original ones, TheHooligan76). The shared picture then is not
 * listed again on its own.
 */
function attachShared<T extends { key?: string; label: string; dat?: unknown; png?: unknown }>(
  list: T[],
  keyOf: (e: T) => string,
): T[] {
  const pngOnly = new Map<string, T>()
  const withPng = new Map<string, T>()
  for (const e of list) if (e.png && !e.dat) pngOnly.set(keyOf(e), e)
  for (const e of list) if (e.png) withPng.set(keyOf(e), e)
  const used = new Set<T>()
  for (const e of list) {
    if (!e.dat || e.png) continue
    const shared = pngOnly.get(sharedKey(e.label))
    if (shared) {
      e.png = shared.png
      used.add(shared)
      continue
    }
    const original = withPng.get(originalKey(e.label))
    if (original && original !== e) e.png = original.png // the Original mission keeps its own entry
  }
  return list.filter((e) => !used.has(e))
}

/** Several files → one entry per mission (map .png + mission .dat, same name). */
export type MissionPair = { label: string; dat?: File; png?: File }

export function groupPairs(files: File[]): MissionPair[] {
  const by = new Map<string, MissionPair>()
  for (const f of files) {
    const isPng = /\.png$/i.test(f.name)
    const isDat = /\.(dat|txt)$/i.test(f.name)
    if (!isPng && !isDat) continue
    const k = pairKey(f.name)
    const e = by.get(k) ?? { label: f.name.replace(/\.[^.]+$/, '') }
    if (isPng) e.png = f
    else {
      e.dat = f
      e.label = f.name.replace(/\.[^.]+$/, '')
    }
    by.set(k, e)
  }
  return attachShared([...by.values()], (e) => pairKey(e.label)).sort((a, b) =>
    a.label.localeCompare(b.label, undefined, { numeric: true }),
  )
}

/** One mission of the project folder: its map and/or its .dat (same name). */
export type FolderMission = {
  key: string
  label: string
  png?: string
  dat?: string
  /** Newest change of its files. */
  modified: number
}

/**
 * The missions directly inside the folder, a map .png and a mission .dat with
 * the same name (see pairKey) counted as one, in natural name order.
 */
export async function listFolderMissions(
  dir: DirHandle,
): Promise<FolderMission[]> {
  const by = new Map<string, FolderMission>()
  for await (const entry of dir.values()) {
    if (entry.kind !== 'file') continue
    const isPng = /\.png$/i.test(entry.name)
    const isDat = /\.(dat|txt)$/i.test(entry.name)
    if (!isPng && !isDat) continue
    let modified = 0
    try {
      modified = (await (entry as FileHandleLike).getFile()).lastModified
    } catch {
      continue // unreadable file: skip
    }
    const key = pairKey(entry.name)
    const m = by.get(key) ?? {
      key,
      label: entry.name.replace(/\.[^.]+$/, ''),
      modified: 0,
    }
    if (isPng) {
      if (!m.png) m.png = entry.name
    } else if (!m.dat || /\.dat$/i.test(entry.name)) {
      m.dat = entry.name
      m.label = entry.name.replace(/\.[^.]+$/, '')
    }
    m.modified = Math.max(m.modified, modified)
    by.set(key, m)
  }
  return attachShared([...by.values()], (e) => e.key).sort((a, b) =>
    a.label.localeCompare(b.label, undefined, { numeric: true }),
  )
}

/**
 * Finds the file in the folder that pairs with `fileName` (other extension):
 * the same name, or for a .dat like "Remix Mission (07).dat" the shared map
 * "Mission (07).png". A shared map with several .dat files has no single partner.
 */
export async function findPartnerInFolder(
  dir: DirHandle,
  fileName: string,
  ext: RegExp,
): Promise<File | null> {
  const key = pairKey(fileName)
  const shared = sharedKey(fileName)
  const original = originalKey(fileName)
  let sharedHit: FileHandleLike | null = null
  let originalHit: FileHandleLike | null = null
  const viaShared: FileHandleLike[] = []
  for await (const entry of dir.values()) {
    if (entry.kind !== 'file' || !ext.test(entry.name)) continue
    const k = pairKey(entry.name)
    if (k === key) return (entry as FileHandleLike).getFile()
    if (shared !== key && k === shared) sharedHit = entry as FileHandleLike // .dat -> shared map
    if (original !== key && k === original && /\.png$/i.test(entry.name)) originalHit = entry as FileHandleLike // Remix .dat -> the Original's map
    if (sharedKey(entry.name) === key && k !== key) viaShared.push(entry as FileHandleLike) // shared map -> .dat
  }
  if (sharedHit) return sharedHit.getFile()
  if (originalHit) return originalHit.getFile()
  if (viaShared.length === 1) return viaShared[0].getFile()
  return null
}

/** Keeps the name inside the folder: no path separators, .dat extension. */
export function safeDatName(name: string): string {
  const base = name.replace(/[\\/:*?"<>|]+/g, '_').trim() || 'mission'
  return /\.(dat|txt)$/i.test(base) ? base : `${base}.dat`
}

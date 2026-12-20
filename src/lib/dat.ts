export type DatEntry = { name: string; x: number; y: number }

/** Name of the special line holding a timed mission's limit (`MM:SS`). */
export const TIMED_KEY = 'TIMED_MISSION'

/** Name of the special line holding the team's helicopter drop-off point. */
export const DROPOFF_KEY = 'TEAM_DROPOFF'

export type Point = { x: number; y: number }

/** Game languages, in the order their text blocks are written. */
export const LANGUAGES = [
  { code: 'ENG', label: 'English' },
  { code: 'FRA', label: 'Français' },
  { code: 'ESP', label: 'Español' },
  { code: 'DEU', label: 'Deutsch' },
  { code: 'ITA', label: 'Italiano' },
  { code: 'POR', label: 'Português' },
  { code: 'FIN', label: 'Finnish' },
] as const

export type LangCode = (typeof LANGUAGES)[number]['code']

/** Mission number, name and briefing for one language. */
export type MissionText = { number: string; name: string; briefing: string }
export type MissionTexts = Partial<Record<LangCode, MissionText>>

const LANG_CODES = new Set<string>(LANGUAGES.map((l) => l.code))
const FIELD_TAGS = {
  number: '<Mission number>',
  name: '<Mission name>',
  briefing: '<Mission briefing>',
} as const

export function hasText(t: MissionText | undefined): t is MissionText {
  return !!t && !!(t.number.trim() || t.name.trim() || t.briefing.trim())
}

/** Languages that have any text, in file order. */
export function filledLanguages(texts: MissionTexts): LangCode[] {
  return LANGUAGES.map((l) => l.code).filter((c) => hasText(texts[c]))
}

/**
 * One block per language that has text, e.g.
 * `<ENG>` / `<Mission number>…` / `<Mission name>…` / `<Mission briefing>` /
 * briefing lines / `</ENG>`.
 */
export function serializeTexts(texts: MissionTexts): string[] {
  const lines: string[] = []
  for (const code of filledLanguages(texts)) {
    const t = texts[code]!
    lines.push(
      `<${code}>`,
      `${FIELD_TAGS.number}${oneLine(t.number)}`,
      `${FIELD_TAGS.name}${oneLine(t.name)}`,
      FIELD_TAGS.briefing,
    )
    if (t.briefing)
      lines.push(...t.briefing.replace(/\r\n?/g, '\n').split('\n'))
    lines.push(`</${code}>`)
  }
  return lines
}

const oneLine = (s: string) => s.replace(/[\r\n]+/g, ' ').trim()

/** Weapons the squad has when the mission starts (`weapons ; grenade:4 bazooka:2 decoy:2 molotov:2`). */
export type Weapons = { grenade: number; bazooka: number; decoy: number; molotov: number }
export const WEAPON_LIST: { key: keyof Weapons; label: string }[] = [
  { key: 'grenade', label: 'GRENADE' },
  { key: 'bazooka', label: 'BAZOOKA' },
  { key: 'decoy', label: 'DECOY' },
  { key: 'molotov', label: 'MOLOTOV' },
]
/** The game's own amounts when a .dat has no weapons row. */
export const DEFAULT_WEAPONS: Weapons = { grenade: 4, bazooka: 2, decoy: 2, molotov: 2 }
/** Names in a weapons row and the weapon each one sets (law = bazooka, napalm = molotov). */
const WEAPON_NAMES: Record<string, keyof Weapons> = {
  grenade: 'grenade', gren: 'grenade', law: 'bazooka', bazooka: 'bazooka', decoy: 'decoy', molotov: 'molotov', napalm: 'molotov',
}
const isWeaponsRow = (line: string) => /^weapons\s*;/i.test(line.trim())

/** Starting weapons from a .dat's kept rows (defaults for whatever the row leaves out). */
export function readWeapons(extras: string[]): Weapons {
  const w = { ...DEFAULT_WEAPONS }
  for (const line of extras.filter(isWeaponsRow)) {
    for (const tok of line.split(';')[1].trim().split(/\s+/)) {
      const [k, v] = tok.split(':')
      const key = WEAPON_NAMES[k?.toLowerCase()]
      if (key && v !== undefined) w[key] = Math.max(0, parseInt(v, 10) || 0)
    }
  }
  return w
}

/**
 * The kept rows with the weapons row set to `w`. Other entries of the row (e.g. `rifle:5 aid:1`) stay;
 * with only the default amounts and nothing else the row is left out.
 */
export function withWeapons(extras: string[], w: Weapons): string[] {
  const others: string[] = []
  for (const line of extras.filter(isWeaponsRow)) {
    for (const tok of line.split(';')[1].trim().split(/\s+/)) {
      if (tok && !WEAPON_NAMES[tok.split(':')[0].toLowerCase()]) others.push(tok)
    }
  }
  const rest = extras.filter((l) => !isWeaponsRow(l))
  const changed = WEAPON_LIST.some(({ key }) => w[key] !== DEFAULT_WEAPONS[key])
  if (!changed && !others.length) return rest
  const own = WEAPON_LIST.map(({ key }) => `${key}:${w[key]}`)
  return [`weapons ; ${[...others, ...own].join(' ')}`, ...rest]
}

/** Time limit in whole seconds, or null for an untimed mission. */
export type TimeLimit = number | null

export function formatTime(totalSeconds: number): string {
  const m = Math.floor(totalSeconds / 60)
  const s = totalSeconds % 60
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}

/**
 * One entry per line: `resource_name ; X:Y`. A timed mission starts with a
 * `TIMED_MISSION ; MM:SS` line; the team drop-off point is written as
 * `TEAM_DROPOFF ; X:Y` before the resources. Language text blocks
 * (`<ENG>` … `</ENG>`) go on top of everything.
 */
export function serializeDat(
  entries: DatEntry[],
  timeLimit: TimeLimit = null,
  dropOff: Point | null = null,
  texts: MissionTexts = {},
  extras: string[] = [],
): string {
  const lines = entries.map((e) => `${e.name} ; ${e.x}:${e.y}`)
  // Lines the editor doesn't know (e.g. `coords ; pixels`, `weapons ; rifle:5`) are kept as they are
  lines.unshift(...extras)
  if (dropOff) lines.unshift(`${DROPOFF_KEY} ; ${dropOff.x}:${dropOff.y}`)
  if (timeLimit != null)
    lines.unshift(`${TIMED_KEY} ; ${formatTime(timeLimit)}`)
  lines.unshift(...serializeTexts(texts))
  return lines.join('\n') + '\n'
}

export function parseDat(text: string): {
  entries: DatEntry[]
  errors: number[]
  timeLimit: TimeLimit
  dropOff: Point | null
  texts: MissionTexts
  extras: string[]
} {
  const entries: DatEntry[] = []
  const errors: number[] = []
  let timeLimit: TimeLimit = null
  let dropOff: Point | null = null
  const texts: MissionTexts = {}
  const extras: string[] = []
  /** Language block being read, and the field its lines go to. */
  let block: {
    code: LangCode
    field: keyof MissionText | null
    briefing: string[]
  } | null = null
  text.split(/\r?\n/).forEach((line, i) => {
    const trimmed = line.trim()
    if (block) {
      if (trimmed.toUpperCase() === `</${block.code}>`) {
        texts[block.code]!.briefing = block.briefing.join('\n')
        block = null
        return
      }
      const t = texts[block.code]!
      const field = (Object.keys(FIELD_TAGS) as (keyof MissionText)[]).find(
        (f) =>
          line
            .trimStart()
            .toLowerCase()
            .startsWith(FIELD_TAGS[f].toLowerCase()),
      )
      if (field) {
        const rest = line.trimStart().slice(FIELD_TAGS[field].length)
        block.field = field
        if (field === 'briefing') {
          block.briefing = rest.trim() ? [rest] : []
        } else {
          t[field] = rest.trim()
        }
        return
      }
      if (block.field === 'briefing') block.briefing.push(line)
      else if (block.field && trimmed) t[block.field] += ` ${trimmed}`
      return
    }
    const open = /^<([A-Za-z]{3})>$/.exec(trimmed)
    if (open && LANG_CODES.has(open[1].toUpperCase())) {
      const code = open[1].toUpperCase() as LangCode
      texts[code] = { number: '', name: '', briefing: '' }
      block = { code, field: null, briefing: [] }
      return
    }
    if (!trimmed || trimmed.startsWith('#') || trimmed.startsWith('//')) return
    const m = /^(.+?)\s*;\s*(-?\d+)\s*:\s*(-?\d+)\s*$/.exec(trimmed)
    if (!m) {
      // `key ; value` lines the game uses but the editor doesn't edit: keep them
      if (/^[A-Za-z_]+\s*;/.test(trimmed)) extras.push(trimmed)
      else errors.push(i + 1)
      return
    }
    const name = m[1].trim()
    if (name.toUpperCase() === TIMED_KEY) {
      timeLimit = Math.max(0, Number(m[2]) * 60 + Number(m[3]))
      return
    }
    if (name.toUpperCase() === DROPOFF_KEY) {
      dropOff = { x: Math.max(0, Number(m[2])), y: Math.max(0, Number(m[3])) }
      return
    }
    entries.push({ name: name === 'camo_soldier' ? 'soldier' : name, x: Number(m[2]), y: Number(m[3]) }) // no camo soldiers any more (TheHooligan76)
  })
  // An unclosed block at the end of the file still keeps its text.
  const open = block as { code: LangCode; briefing: string[] } | null
  if (open) texts[open.code]!.briefing = open.briefing.join('\n')
  return { entries, errors, timeLimit, dropOff, texts, extras }
}

export function baseName(fileName: string): string {
  return fileName.replace(/\.[^.]+$/, '') || 'mission'
}

type Writable = {
  write: (data: Blob) => Promise<void>
  close: () => Promise<void>
}
export type SaveHandle = {
  name: string
  createWritable: () => Promise<Writable>
}

type SavePickerWindow = Window & {
  showSaveFilePicker?: (opts: {
    suggestedName?: string
    types?: Array<{ description: string; accept: Record<string, string[]> }>
  }) => Promise<SaveHandle>
}

export type FileType = { description: string; mime: string; ext: string }

export function isFramed(): boolean {
  if (typeof window === 'undefined') return false
  try {
    return window.self !== window.top
  } catch {
    return true
  }
}

/**
 * 'available'  – the browser can show a system "Save as" dialog here
 * 'framed'     – it could, but we're inside an embedding frame that blocks it
 * 'unsupported'– the browser has no save dialog API (Firefox, Safari)
 */
export function savePickerSupport(): 'available' | 'framed' | 'unsupported' {
  if (typeof window === 'undefined') return 'unsupported'
  if (!(window as SavePickerWindow).showSaveFilePicker) return 'unsupported'
  return isFramed() ? 'framed' : 'available'
}

/**
 * Opens the system "Save as" dialog. Must be called directly from a click.
 * Returns the chosen file handle, 'cancelled', or 'unavailable' when the
 * dialog can't be shown (no API, or blocked by the page / frame).
 */
export async function pickSaveFile(
  suggestedName: string,
  type: FileType,
): Promise<SaveHandle | 'cancelled' | 'unavailable'> {
  const w = window as SavePickerWindow
  if (!w.showSaveFilePicker) return 'unavailable'
  try {
    return await w.showSaveFilePicker({
      suggestedName,
      types: [
        { description: type.description, accept: { [type.mime]: [type.ext] } },
      ],
    })
  } catch (err) {
    if ((err as DOMException)?.name === 'AbortError') return 'cancelled'
    return 'unavailable'
  }
}

export async function writeToHandle(handle: SaveHandle, blob: Blob) {
  const writable = await handle.createWritable()
  await writable.write(blob)
  await writable.close()
}

/** Saves `blob` to the browser's downloads folder under `fileName`. */
export function downloadFile(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = fileName
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function readFileAsText(file: File): Promise<string> {
  return file.text()
}

export function readFileAsDataURL(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(String(r.result))
    r.onerror = () => reject(r.error)
    r.readAsDataURL(file)
  })
}

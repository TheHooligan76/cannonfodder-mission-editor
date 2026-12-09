export type Resource = {
  id: string
  name: string
  src: string
  custom?: boolean
}

const BUILT_IN: Array<[string, string]> = [
  ['01_soldier', 'soldier'],
  ['02_unlimited_soldier', 'unlimited_soldier'],
  ['03_camo_soldier', 'camo_soldier'],
  ['04_car', 'car'],
  ['05_mine', 'mine'],
  ['06_tank', 'tank'],
  ['07_cannon', 'cannon'],
  ['08_helicopter', 'helicopter'],
  ['09_snowman', 'snowman'],
  ['10_snowmobile', 'snowmobile'],
  ['11_grenade_box', 'grenade_box'],
]

export const DEFAULT_RESOURCES: Resource[] = BUILT_IN.map(([file, name]) => ({
  id: file,
  name,
  src: `/resources/${file}.png`,
}))

/** Names may not contain the .dat separators or line breaks. */
export function sanitizeName(raw: string): string {
  return raw
    .replace(/[;:\r\n]/g, '')
    .trim()
    .replace(/\s+/g, '_')
}

/** "11_jeep.png" -> "jeep" */
export function nameFromFile(fileName: string): string {
  const base = fileName.replace(/\.[^.]+$/, '').replace(/^\d+[_\-\s]*/, '')
  return sanitizeName(base) || 'resource'
}

const NAMES_KEY = 'cfme.resourceNames'
const CUSTOM_KEY = 'cfme.customResources'

export function loadResources(): Resource[] {
  let names: Record<string, string> = {}
  let custom: Resource[] = []
  try {
    names = JSON.parse(localStorage.getItem(NAMES_KEY) || '{}')
    custom = JSON.parse(localStorage.getItem(CUSTOM_KEY) || '[]')
  } catch {
    // ignore corrupt storage
  }
  return [
    ...DEFAULT_RESOURCES.map((r) => ({ ...r, name: names[r.id] || r.name })),
    ...custom.map((r) => ({ ...r, custom: true })),
  ]
}

export function persistResources(resources: Resource[]) {
  const names: Record<string, string> = {}
  for (const r of resources) if (!r.custom) names[r.id] = r.name
  try {
    localStorage.setItem(NAMES_KEY, JSON.stringify(names))
    localStorage.setItem(
      CUSTOM_KEY,
      JSON.stringify(resources.filter((r) => r.custom)),
    )
  } catch {
    // storage full or unavailable; names still apply for this session
  }
}

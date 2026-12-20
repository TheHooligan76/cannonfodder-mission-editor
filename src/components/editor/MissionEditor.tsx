import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import type React from 'react'
import { toast } from 'sonner'
import {
  FileDown,
  FileUp,
  ChevronLeft,
  ChevronRight,
  FolderOpen,
  Grid3x3,
  Languages,
  Helicopter,
  ImageDown,
  ImageUp,
  Magnet,
  Maximize,
  Minus,
  Plus,
  Timer,
  Trash2,
  X,
} from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { cn } from '@/lib/utils'
import {
  DEFAULT_RESOURCES,
  loadResources,
  nameFromFile,
  persistResources,
  sanitizeName,
} from '@/lib/resources'
import type { Resource } from '@/lib/resources'
import {
  baseName,
  parseDat,
  downloadFile,
  pickSaveFile,
  readFileAsDataURL,
  savePickerSupport,
  serializeDat,
  writeToHandle,
} from '@/lib/dat'
import type { FileType, MissionTexts, Point, Weapons } from '@/lib/dat'
import { DEFAULT_WEAPONS, WEAPON_LIST, filledLanguages, readWeapons, withWeapons } from '@/lib/dat'
import { MissionTextDialog } from './MissionTextDialog'
import { FileRequester } from './FileRequester'
import { ProjectFolderDialog } from './ProjectFolderDialog'
import {
  chooseProjectFolder,
  ensureFolderAccess,
  findPartnerInFolder,
  hasFolderAccess,
  groupPairs,
  pairKey,
  forgetProjectFolder,
  loadRememberedFolder,
  projectFolderSupported,
  readFolderFile,
  safeDatName,
  writeFolderFile,
} from '@/lib/projectFolder'
import type { DirHandle, FolderMission } from '@/lib/projectFolder'
import type { RequesterConfig } from './FileRequester'

const GRID = 10
const MIN_ZOOM = 0.25
const MAX_ZOOM = 8
const DRAG_TYPE = 'application/x-cf-resource'
// A resource picture can be any size (an added PNG may be 1536 px wide). On the map an icon is at most ICON_MAX px
// on its longer side, like the built-in 256 px pictures, so a big picture does not cover the map.
const ICON_MAX = 256
/**
 * The rows of a .dat the editor does not edit (coords, SQUAD, weapons, path …), as they are in the file on disk now,
 * or null when it has none. Saving takes them from there, so a row added to the file elsewhere after it was loaded
 * here (e.g. a `path` row) is not lost when the editor writes the file.
 */
async function diskExtras(dir: DirHandle, name: string): Promise<string[] | null> {
  try {
    return parseDat(await (await readFolderFile(dir, name)).text()).extras
  } catch {
    return null
  }
}
const iconDims = (img: HTMLImageElement) => {
  const k = Math.min(1, ICON_MAX / Math.max(img.naturalWidth, img.naturalHeight, 1))
  return { w: img.naturalWidth * k, h: img.naturalHeight * k }
}

type MapState = {
  url: string
  fileName: string
  width: number
  height: number
  img: HTMLImageElement
}

type Placement = {
  uid: number
  resourceId: string | null
  /** Used when the resource is unknown (e.g. loaded from a .dat file). */
  name: string
  x: number
  y: number
}

type Menu =
  | { kind: 'resource'; id: string; x: number; y: number }
  | { kind: 'placement'; uid: number; x: number; y: number }
  | { kind: 'drop'; x: number; y: number }

const DAT_TYPE: FileType = {
  description: 'Mission data',
  mime: 'text/plain',
  ext: '.dat',
}
const PNG_TYPE: FileType = {
  description: 'PNG image',
  mime: 'image/png',
  ext: '.png',
}

/** Message prefix for handing the current work to a new top-level tab. */
const HANDOFF = 'cf-editor-handoff'
type HandoffState = {
  resources: Resource[]
  map: { blob: Blob; fileName: string } | null
  placements: Placement[]
  iconScale: number
  zoom: number
  datName: string | null
  timed?: boolean
  timeLimit?: number
  dropOff?: Point | null
  texts?: MissionTexts
  weapons?: Weapons
}

const clampZoom = (z: number) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z))

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('Could not load image'))
    img.src = src
  })
}

/** What the page header shows next to the Mission Editor tab. */
export type ProjectInfo = {
  /** Project folder name (Chrome tells pages only the name, not the full path). */
  folder: string | null
  /** The .dat being edited, if any. */
  file: string | null
  /** Time of the last autosave of that .dat (ms), if any. */
  autosavedAt: number | null
}

export function MissionEditor({
  active = true,
  onDirtyChange,
  onProjectInfo,
}: {
  /** False while another editor tab is shown; keyboard shortcuts are ignored then. */
  active?: boolean
  /** Reports whether the mission has changes that are not saved to a .dat file. */
  onDirtyChange?: (dirty: boolean) => void
  /** Reports the project folder, the open .dat and its last autosave. */
  onProjectInfo?: (info: ProjectInfo) => void
} = {}) {
  const [resources, setResources] = useState<Resource[]>(DEFAULT_RESOURCES)
  const [dims, setDims] = useState<Record<string, { w: number; h: number }>>({})
  const [map, setMap] = useState<MapState | null>(null)
  const [placements, setPlacements] = useState<Placement[]>([])
  const [selected, setSelected] = useState<number | null>(null)
  const [zoom, setZoom] = useState(1)
  const [iconScale, setIconScale] = useState(0.25)
  const [showGrid, setShowGrid] = useState(true)
  const [snapOn, setSnapOn] = useState(true)
  const [cursor, setCursor] = useState<{ x: number; y: number } | null>(null)
  const [menu, setMenu] = useState<Menu | null>(null)
  const [renaming, setRenaming] = useState<Resource | null>(null)
  const [renameValue, setRenameValue] = useState('')
  const [datName, setDatName] = useState<string | null>(null)
  const [timed, setTimed] = useState(false)
  /** Mission time limit in seconds (used when `timed`). */
  const [timeLimit, setTimeLimit] = useState(300)
  const [requester, setRequester] = useState<RequesterConfig | null>(null)
  /** Project folder holding the .dat files (Chromium browsers only). */
  const [projectDir, setProjectDir] = useState<DirHandle | null>(null)
  /** The project folder's mission list, opened by IMPORT PNG ('png') or LOAD .DAT ('dat'). */
  const [folderDialog, setFolderDialog] = useState<'png' | 'dat' | null>(null)
  /** When the open .dat was last autosaved into the project folder. */
  const [autosavedAt, setAutosavedAt] = useState<number | null>(null)
  const folderOk = projectFolderSupported()
  useEffect(() => {
    let alive = true
    void loadRememberedFolder().then((d) => alive && d && setProjectDir(d))
    return () => {
      alive = false
    }
  }, [])
  const pickProjectFolder = useCallback(async () => {
    const dir = await chooseProjectFolder(projectDir)
    if (!dir) return
    setProjectDir(dir)
    toast.success(`Project folder: ${dir.name}`)
  }, [projectDir])
  const clearProjectFolder = useCallback(async () => {
    await forgetProjectFolder()
    setProjectDir(null)
    toast.message('Project folder cleared')
  }, [])
  /** Where the helicopter drops the team off (map pixels, marker centre). */
  const [dropOff, setDropOff] = useState<Point | null>(null)
  /** True while the next click on the map sets the drop-off point. */
  const [pickingDrop, setPickingDrop] = useState(false)
  /** Mission number, name and briefing per game language. */
  const [texts, setTexts] = useState<MissionTexts>({})
  /** Unknown `key ; value` lines of the loaded .dat, written back unchanged. */
  const extrasRef = useRef<string[]>([])
  /** Weapons the squad starts the mission with (the .dat's `weapons` row). */
  const [weapons, setWeapons] = useState<Weapons>(DEFAULT_WEAPONS)
  const [editingTexts, setEditingTexts] = useState(false)
  const textLangs = filledLanguages(texts)

  const activeRef = useRef(active)
  useEffect(() => {
    activeRef.current = active
  }, [active])

  // ---- Unsaved work: the mission is dirty when its .dat content differs from
  // what was last loaded or saved (null = take the current content as saved).
  const missionSig = useMemo(
    () =>
      JSON.stringify([
        placements.map((p) => [p.resourceId ?? p.name, p.x, p.y]),
        timed ? timeLimit : null,
        dropOff,
        texts,
        weapons,
      ]),
    [placements, timed, timeLimit, dropOff, texts, weapons],
  )
  const savedSig = useRef<string | null>(null)
  const [savedVersion, setSavedVersion] = useState(0)
  const markSaved = useCallback(() => {
    savedSig.current = null
    setSavedVersion((v) => v + 1)
  }, [])
  useEffect(() => {
    if (savedSig.current === null) savedSig.current = missionSig
    onDirtyChange?.(missionSig !== savedSig.current)
  }, [missionSig, savedVersion, onDirtyChange])

  const viewportRef = useRef<HTMLDivElement>(null)
  const contentRef = useRef<HTMLDivElement>(null)
  const resInput = useRef<HTMLInputElement>(null)
  const imgCache = useRef(new Map<string, HTMLImageElement>())
  const uidRef = useRef(1)
  const zoomAnchor = useRef<{
    px: number
    py: number
    cx: number
    cy: number
  } | null>(null)
  const dragRef = useRef<{
    uid: number | 'drop'
    dx: number
    dy: number
  } | null>(null)
  const panRef = useRef<{
    x: number
    y: number
    sl: number
    st: number
  } | null>(null)
  const spaceDown = useRef(false)

  const resourceById = useCallback(
    (id: string | null) =>
      id ? resources.find((r) => r.id === id) : undefined,
    [resources],
  )

  // ---- Load persisted resource names / custom resources (client only)
  const [hydrated, setHydrated] = useState(false)
  useEffect(() => {
    // localStorage only exists in the browser, so it is read after hydration.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setResources(loadResources())
    setHydrated(true)
  }, [])
  useEffect(() => {
    if (hydrated) persistResources(resources)
  }, [resources, hydrated])

  // ---- Load resource images to know their natural size
  useEffect(() => {
    for (const r of resources) {
      if (imgCache.current.has(r.src)) {
        const img = imgCache.current.get(r.src)!
        if (img.complete && img.naturalWidth && !dims[r.id]) {
          setDims((d) => ({
            ...d,
            [r.id]: iconDims(img),
          }))
        }
        continue
      }
      const img = new Image()
      imgCache.current.set(r.src, img)
      img.onload = () =>
        setDims((d) => ({
          ...d,
          [r.id]: iconDims(img),
        }))
      img.src = r.src
    }
  }, [resources, dims])

  // ---- Coordinate helpers
  const toMap = useCallback(
    (clientX: number, clientY: number) => {
      const rect = contentRef.current?.getBoundingClientRect()
      if (!rect) return { x: 0, y: 0 }
      return {
        x: (clientX - rect.left) / zoom,
        y: (clientY - rect.top) / zoom,
      }
    },
    [zoom],
  )

  const snapPoint = useCallback(
    (x: number, y: number) => {
      const s = (v: number) =>
        snapOn ? Math.round(v / GRID) * GRID : Math.round(v)
      let sx = s(x)
      let sy = s(y)
      if (map) {
        const maxX = snapOn
          ? Math.floor((map.width - 1) / GRID) * GRID
          : map.width - 1
        const maxY = snapOn
          ? Math.floor((map.height - 1) / GRID) * GRID
          : map.height - 1
        sx = Math.min(maxX, sx)
        sy = Math.min(maxY, sy)
      }
      return { x: Math.max(0, sx), y: Math.max(0, sy) }
    },
    [snapOn, map],
  )

  // ---- Zoom
  const zoomTo = useCallback(
    (next: number, clientX?: number, clientY?: number) => {
      const z = clampZoom(next)
      const vp = viewportRef.current
      if (vp && contentRef.current) {
        const vr = vp.getBoundingClientRect()
        const cx = clientX ?? vr.left + vr.width / 2
        const cy = clientY ?? vr.top + vr.height / 2
        const p = toMap(cx, cy)
        zoomAnchor.current = { px: p.x, py: p.y, cx, cy }
      }
      setZoom(z)
    },
    [toMap],
  )

  useLayoutEffect(() => {
    const a = zoomAnchor.current
    const vp = viewportRef.current
    const content = contentRef.current
    if (!a || !vp || !content) return
    zoomAnchor.current = null
    const rect = content.getBoundingClientRect()
    vp.scrollLeft += rect.left + a.px * zoom - a.cx
    vp.scrollTop += rect.top + a.py * zoom - a.cy
  }, [zoom])

  const fitZoom = useCallback(() => {
    const vp = viewportRef.current
    if (!vp || !map) return
    const z = Math.min(
      (vp.clientWidth - 48) / map.width,
      (vp.clientHeight - 48) / map.height,
    )
    setZoom(clampZoom(z))
  }, [map])

  // Mouse wheel zoom (needs a non-passive listener)
  useEffect(() => {
    const vp = viewportRef.current
    if (!vp) return
    const onWheel = (e: WheelEvent) => {
      if (!map) return
      e.preventDefault()
      const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15
      zoomTo(zoom * factor, e.clientX, e.clientY)
    }
    vp.addEventListener('wheel', onWheel, { passive: false })
    return () => vp.removeEventListener('wheel', onWheel)
  }, [zoom, zoomTo, map])

  // ---- Import / export
  const importPng = useCallback(async (file: File) => {
    if (!/png$/i.test(file.type) && !/\.png$/i.test(file.name)) {
      toast.error('Please choose a PNG file')
      return
    }
    const url = URL.createObjectURL(file)
    try {
      const img = await loadImage(url)
      setMap((old) => {
        if (old) URL.revokeObjectURL(old.url)
        return {
          url,
          fileName: file.name,
          width: img.naturalWidth,
          height: img.naturalHeight,
          img,
        }
      })
      setSelected(null)
      requestAnimationFrame(() => {
        const vp = viewportRef.current
        if (!vp) return
        const z = Math.min(
          (vp.clientWidth - 48) / img.naturalWidth,
          (vp.clientHeight - 48) / img.naturalHeight,
        )
        setZoom(clampZoom(Math.min(z, 2)))
      })
      toast.success(
        `Loaded ${file.name} (${img.naturalWidth}×${img.naturalHeight})`,
      )
    } catch {
      URL.revokeObjectURL(url)
      toast.error('Could not read that PNG')
    }
  }, [])

  const loadDat = useCallback(
    async (file: File, confirmed = false) => {
      const text = await file.text()
      const {
        entries,
        errors,
        timeLimit: loadedTime,
        dropOff: loadedDrop,
        texts: loadedTexts,
        extras: loadedExtras,
      } = parseDat(text)
      const loadedLangs = filledLanguages(loadedTexts)
      if (!entries.length && !loadedDrop && !loadedLangs.length) {
        toast.error('No entries found in that .dat file')
        return false
      }
      if (
        placements.length &&
        !confirmed &&
        !window.confirm(
          `Replace the ${placements.length} resources currently on the map?`,
        )
      )
        return false
      const byName = new Map(resources.map((r) => [r.name.toLowerCase(), r]))
      let unknown = 0
      const next: Placement[] = entries.map((e) => {
        const r = byName.get(e.name.toLowerCase())
        if (!r) unknown++
        return {
          uid: uidRef.current++,
          resourceId: r?.id ?? null,
          name: e.name,
          x: e.x,
          y: e.y,
        }
      })
      setPlacements(next)
      setSelected(null)
      setDatName(file.name)
      setAutosavedAt(null)
      setTimed(loadedTime != null)
      if (loadedTime != null) setTimeLimit(loadedTime)
      setDropOff(loadedDrop)
      setPickingDrop(false)
      setTexts(loadedTexts)
      extrasRef.current = loadedExtras
      setWeapons(readWeapons(loadedExtras))
      markSaved()
      let msg = `Loaded ${next.length} resources from ${file.name}`
      if (loadedDrop) msg += ` · team drop-off ${loadedDrop.x}:${loadedDrop.y}`
      if (loadedLangs.length) msg += ` · text in ${loadedLangs.join(', ')}`
      if (unknown) msg += ` · ${unknown} with unknown names`
      if (errors.length)
        msg += ` · skipped line ${errors.slice(0, 5).join(', ')}`
      toast.success(msg)
      return true
    },
    [placements.length, resources, markSaved],
  )

  /**
   * Imports a PNG map and, when a project folder is set and holds a .dat with
   * the same name (map.png → map.dat), loads that mission straight away.
   */
  const importPngAuto = useCallback(
    async (file: File, picked?: File) => {
      setMissionSet([])
      await importPng(file)
      try {
        if (picked) {
          // .dat chosen / dropped together with the PNG
          await loadDat(picked)
          return
        }
        if (!projectDir) return
        if (!(await ensureFolderAccess(projectDir))) return
        const dat = await findPartnerInFolder(projectDir, file.name, /\.(dat|txt)$/i)
        if (dat) await loadDat(dat)
      } catch {
        /* no matching .dat in the project folder: just the map */
      }
    },
    [importPng, loadDat, projectDir],
  )

  /**
   * Loads a .dat and, when its PNG map (same name) was picked together with it
   * or sits in the project folder, imports that map too.
   */
  const loadDatAuto = useCallback(
    async (file: File, pngPicked?: File, confirmed = false) => {
      setMissionSet([])
      const ok = await loadDat(file, confirmed)
      if (ok === false) return
      let png = pngPicked
      if (!png && projectDir) {
        try {
          if (await ensureFolderAccess(projectDir))
            png =
              (await findPartnerInFolder(projectDir, file.name, /\.png$/i)) ??
              undefined
        } catch {
          /* no matching PNG in the project folder */
        }
      }
      if (png) await importPng(png)
    },
    [loadDat, importPng, projectDir],
  )

  // ---- Several missions at once (several files chosen, or a project folder):
  // ‹ › next to TEAM DROP-OFF step through them.
  type SetItem = {
    label: string
    open: () => Promise<{ dat?: File; png?: File }>
    /** Latest autosaved content, so coming back to this mission shows it. */
    snap?: File
  }
  const [missionSet, setMissionSet] = useState<SetItem[]>([])
  const [setIdx, setSetIdx] = useState(0)

  const openSetItem = useCallback(
    async (items: SetItem[], i: number) => {
      const it = items[i]
      if (!it) return
      try {
        const opened = await it.open()
        const dat = it.snap ?? opened.dat
        const png = opened.png
        if (dat) {
          const ok = await loadDat(dat, true)
          if (ok === false) return
        }
        else {
          // Map without a .dat yet: start empty; autosave names it after the map
          setPlacements([])
          setSelected(null)
          setDropOff(null)
          setTexts({})
          extrasRef.current = []
          setWeapons(DEFAULT_WEAPONS)
          setTimed(false)
          setDatName(null)
          setAutosavedAt(null)
          markSaved()
        }
        if (png) await importPng(png)
        setMissionSet(items)
        setSetIdx(i)
      } catch {
        toast.error(`Could not open ${it.label}`)
      }
    },
    [loadDat, importPng, markSaved],
  )

  const loadMany = useCallback(
    async (files: File[]) => {
      const pairs = groupPairs(files)
      if (!pairs.length) return
      // Maps picked without their .dat (or the reverse): the companion file
      // with the same name is taken from the project folder.
      const dir =
        projectDir && (await hasFolderAccess(projectDir)) ? projectDir : null
      await openSetItem(
        pairs.map((p) => ({
          label: p.label,
          open: async () => {
            if (!dir || (p.dat && p.png)) return p
            try {
              const dat =
                p.dat ??
                (p.png
                  ? ((await findPartnerInFolder(dir, p.png.name, /\.(dat|txt)$/i)) ??
                    undefined)
                  : undefined)
              const png =
                p.png ??
                (p.dat
                  ? ((await findPartnerInFolder(dir, p.dat.name, /\.png$/i)) ??
                    undefined)
                  : undefined)
              return { dat, png }
            } catch {
              return p
            }
          },
        })),
        0,
      )
    },
    [openSetItem, projectDir],
  )

  /** The .dat text of the mission as it is now. */
  const buildDatText = useCallback(
    () =>
      serializeDat(
        placements.map((p) => ({
          name: resourceById(p.resourceId)?.name ?? p.name,
          x: p.x,
          y: p.y,
        })),
        timed ? timeLimit : null,
        dropOff,
        texts,
        withWeapons(extrasRef.current, weapons),
      ),
    [placements, resourceById, timed, timeLimit, dropOff, texts, weapons],
  )

  /** Writes the current mission into the project folder (and remembers it for the ‹ › set). */
  const autosaveToFolder = useCallback(async (): Promise<boolean> => {
    if (!projectDir) return false
    const fileName = safeDatName(
      datName ?? missionSet[setIdx]?.label ?? 'mission',
    )
    const ex = await diskExtras(projectDir, fileName)
    if (ex) extrasRef.current = ex
    const text = buildDatText()
    await writeFolderFile(
      projectDir,
      fileName,
      new Blob([text], { type: 'text/plain' }),
    )
    const cur = missionSet[setIdx]
    if (cur) cur.snap = new File([text], fileName, { type: 'text/plain' })
    setDatName(fileName)
    setAutosavedAt(Date.now())
    markSaved()
    return true
  }, [projectDir, buildDatText, datName, missionSet, setIdx, markSaved])

  // The page header shows the project folder, the open .dat and its last autosave.
  useEffect(() => {
    onProjectInfo?.({
      folder: projectDir?.name ?? null,
      file: datName,
      autosavedAt,
    })
  }, [projectDir, datName, autosavedAt, onProjectInfo])

  // Real autosave: a moment after the last change, straight into the project
  // folder (only while the browser already allows writing there).
  useEffect(() => {
    if (!projectDir || !datName) return
    if (savedSig.current === null || missionSig === savedSig.current) return
    if (timed && timeLimit <= 0) return
    const t = window.setTimeout(() => {
      void (async () => {
        try {
          if (!(await hasFolderAccess(projectDir))) return
          // Quiet: the page header shows the autosave time instead of a toast
          await autosaveToFolder()
        } catch {
          /* the next change (or ‹ ›) tries again */
        }
      })()
    }, 1500)
    return () => window.clearTimeout(t)
  }, [missionSig, projectDir, datName, timed, timeLimit, autosaveToFolder])

  const stepSet = useCallback(
    async (d: number) => {
      const n = missionSet.length
      if (n < 2) return
      if (savedSig.current !== null && missionSig !== savedSig.current) {
        // Autosave the mission being left
        if (timed && timeLimit <= 0) {
          toast.error('Set a time above 00:00 for the timed mission first')
          return
        }
        try {
          if (projectDir && (await ensureFolderAccess(projectDir))) {
            await autosaveToFolder()
            toast.success(`Autosaved ${projectDir.name}/${datName ?? ''}`)
          } else {
            // No project folder: the browser can only download the file
            const text = buildDatText()
            const fileName = safeDatName(
              datName ?? missionSet[setIdx]?.label ?? 'mission',
            )
            downloadFile(new Blob([text], { type: 'text/plain' }), fileName)
            const cur = missionSet[setIdx]
            if (cur)
              cur.snap = new File([text], fileName, { type: 'text/plain' })
            toast.success(`Autosaved ${fileName} (downloaded)`)
            markSaved()
          }
        } catch {
          toast.error('Autosave failed — mission not changed')
          return
        }
      }
      await openSetItem(missionSet, (setIdx + d + n) % n)
    },
    [
      missionSet,
      setIdx,
      missionSig,
      timed,
      timeLimit,
      datName,
      projectDir,
      markSaved,
      openSetItem,
      autosaveToFolder,
      buildDatText,
    ],
  )

  // ---- Open the editor in its own tab (where the system save dialog works),
  // handing the current work over via postMessage.
  const latest = useRef({
    resources,
    map,
    placements,
    iconScale,
    zoom,
    datName,
    timed,
    timeLimit,
    dropOff,
    texts,
    weapons,
  })
  useEffect(() => {
    latest.current = {
      resources,
      map,
      placements,
      iconScale,
      zoom,
      datName,
      timed,
      timeLimit,
      dropOff,
      texts,
      weapons,
    }
  })

  const openInOwnTab = useCallback(() => {
    const url = new URL(window.location.href)
    url.hash = 'handoff'
    const w = window.open(url.toString(), '_blank')
    if (!w) {
      toast.error('The new tab was blocked — allow pop-ups for this site')
      return
    }
    const onMessage = async (e: MessageEvent) => {
      if (
        e.source !== w ||
        e.origin !== window.location.origin ||
        e.data?.type !== `${HANDOFF}:ready`
      )
        return
      window.removeEventListener('message', onMessage)
      const s = latest.current
      const state: HandoffState = {
        resources: s.resources,
        map: s.map
          ? {
              blob: await fetch(s.map.url).then((r) => r.blob()),
              fileName: s.map.fileName,
            }
          : null,
        placements: s.placements,
        iconScale: s.iconScale,
        zoom: s.zoom,
        datName: s.datName,
        timed: s.timed,
        timeLimit: s.timeLimit,
        dropOff: s.dropOff,
        texts: s.texts,
        weapons: s.weapons,
      }
      w.postMessage({ type: `${HANDOFF}:state`, state }, window.location.origin)
    }
    window.addEventListener('message', onMessage)
    setTimeout(() => window.removeEventListener('message', onMessage), 60_000)
    setRequester(null)
    toast.success(
      'Opened the editor in a new tab with your work — save from there',
    )
  }, [])

  // Receiving side: a tab opened by openInOwnTab asks its opener for the work.
  useEffect(() => {
    const opener = window.opener as Window | null
    if (window.location.hash !== '#handoff' || !opener) return
    const onMessage = (e: MessageEvent) => {
      if (
        e.source !== opener ||
        e.origin !== window.location.origin ||
        e.data?.type !== `${HANDOFF}:state`
      )
        return
      window.removeEventListener('message', onMessage)
      history.replaceState(
        null,
        '',
        window.location.pathname + window.location.search,
      )
      const s = e.data.state as HandoffState
      setResources(s.resources)
      setPlacements(s.placements)
      uidRef.current = Math.max(0, ...s.placements.map((p) => p.uid)) + 1
      setIconScale(s.iconScale)
      setDatName(s.datName)
      setTimed(!!s.timed)
      if (typeof s.timeLimit === 'number') setTimeLimit(s.timeLimit)
      setDropOff(s.dropOff ?? null)
      setTexts(s.texts ?? {})
      setWeapons(s.weapons ?? DEFAULT_WEAPONS)
      if (s.map) {
        const { blob, fileName } = s.map
        const url = URL.createObjectURL(blob)
        loadImage(url)
          .then((img) => {
            setMap({
              url,
              fileName,
              width: img.naturalWidth,
              height: img.naturalHeight,
              img,
            })
            setZoom(clampZoom(s.zoom))
          })
          .catch(() => URL.revokeObjectURL(url))
      }
      toast.success('Your work was carried over from the preview')
    }
    window.addEventListener('message', onMessage)
    opener.postMessage({ type: `${HANDOFF}:ready` }, window.location.origin)
    return () => window.removeEventListener('message', onMessage)
  }, [])

  /**
   * Opens the system "Save as" dialog straight away where the browser allows
   * it; otherwise shows the in-app save requester, which downloads the file.
   */
  const saveAs = useCallback(
    async (opts: {
      kind: 'png' | 'dat'
      title: string
      description: string
      suggestedName: string
      type: FileType
      makeBlob: () => Promise<Blob>
      onSaved: (fileName: string) => void
    }) => {
      if (savePickerSupport() === 'available') {
        // Called directly from the button click, so the dialog is allowed.
        const handle = await pickSaveFile(opts.suggestedName, opts.type)
        if (handle === 'cancelled') return
        if (handle !== 'unavailable') {
          try {
            await writeToHandle(handle, await opts.makeBlob())
            opts.onSaved(handle.name || opts.suggestedName)
          } catch {
            toast.error('Could not write the file')
          }
          return
        }
      }
      setRequester({
        mode: 'save',
        kind: opts.kind,
        title: opts.title,
        description: opts.description,
        suggestedName: opts.suggestedName,
        onOpenInOwnTab:
          savePickerSupport() === 'framed' ? openInOwnTab : undefined,
        onSave: async (fileName) => {
          try {
            downloadFile(await opts.makeBlob(), fileName)
          } catch {
            toast.error('Could not create the file')
            return false
          }
          opts.onSaved(fileName)
          return true
        },
      })
    },
    [openInOwnTab],
  )

  const saveDat = useCallback((toFolder = true) => {
    if (!placements.length && !dropOff && !textLangs.length) {
      toast.error('Nothing to save yet — drag resources onto the map')
      return
    }
    if (timed && timeLimit <= 0) {
      toast.error('Set a time above 00:00 for the timed mission')
      return
    }
    const text = serializeDat(
      placements.map((p) => ({
        name: resourceById(p.resourceId)?.name ?? p.name,
        x: p.x,
        y: p.y,
      })),
      timed ? timeLimit : null,
      dropOff,
      texts,
      withWeapons(extrasRef.current, weapons),
    )
    const count = placements.length
    if (projectDir && toFolder) {
      // Straight into the project folder (same name as the loaded file, so it overwrites it)
      const fileName = safeDatName(
        datName ?? (map ? baseName(map.fileName) : 'mission'),
      )
      void (async () => {
        if (!(await ensureFolderAccess(projectDir))) {
          toast.error('No permission to write to the project folder')
          return
        }
        try {
          const ex = await diskExtras(projectDir, fileName)
          if (ex) extrasRef.current = ex
          await writeFolderFile(
            projectDir,
            fileName,
            new Blob([buildDatText()], { type: 'text/plain' }),
          )
          setDatName(fileName)
          markSaved()
          toast.success(
            `Saved ${count} resources to ${projectDir.name}/${fileName}`,
          )
        } catch {
          toast.error('Could not write to the project folder')
        }
      })()
      return
    }
    void saveAs({
      kind: 'dat',
      title: 'Save .DAT',
      description: `Save ${count} placed resource${count === 1 ? '' : 's'}${dropOff ? ', the team drop-off point' : ''}${textLangs.length ? `, mission text (${textLangs.join(', ')})` : ''} as a text file (resource_name ; X:Y per line).`,
      suggestedName: map
        ? `${baseName(map.fileName)}.dat`
        : (datName ?? 'mission.dat'),
      type: DAT_TYPE,
      makeBlob: async () => new Blob([text], { type: 'text/plain' }),
      onSaved: (fileName) => {
        setDatName(fileName)
        markSaved()
        toast.success(`Saved ${count} resources to ${fileName}`)
      },
    })
  }, [
    placements,
    map,
    datName,
    resourceById,
    saveAs,
    timed,
    timeLimit,
    dropOff,
    texts,
    textLangs,
    markSaved,
    projectDir,
    buildDatText,
  ])

  const savePng = useCallback(() => {
    if (!map) {
      toast.error('Import a PNG map first')
      return
    }
    const makeBlob = async () => {
      const canvas = document.createElement('canvas')
      canvas.width = map.width
      canvas.height = map.height
      const ctx = canvas.getContext('2d')!
      ctx.imageSmoothingEnabled = false
      ctx.drawImage(map.img, 0, 0)
      for (const p of placements) {
        const r = resourceById(p.resourceId)
        const img = r ? imgCache.current.get(r.src) : undefined
        if (r && img && img.naturalWidth) {
          ctx.drawImage(
            img,
            p.x,
            p.y,
            iconDims(img).w * iconScale,
            iconDims(img).h * iconScale,
          )
        } else {
          ctx.strokeStyle = '#ff4040'
          ctx.lineWidth = 2
          ctx.strokeRect(p.x, p.y, GRID * 2, GRID * 2)
          ctx.fillStyle = '#ff4040'
          ctx.font = '10px monospace'
          ctx.fillText(p.name, p.x, p.y - 2)
        }
      }
      if (dropOff) drawDropOff(ctx, dropOff)
      const blob = await new Promise<Blob | null>((res) =>
        canvas.toBlob(res, 'image/png'),
      )
      if (!blob) throw new Error('Could not render PNG')
      return blob
    }
    void saveAs({
      kind: 'png',
      title: 'Save PNG',
      description: `Save the map (${map.width}×${map.height} px) with all placed resources drawn on it.`,
      suggestedName: `${baseName(map.fileName)}_mission.png`,
      type: PNG_TYPE,
      makeBlob,
      onSaved: (fileName) => toast.success(`Saved map image to ${fileName}`),
    })
  }, [map, placements, iconScale, resourceById, saveAs, dropOff])

  const addResources = useCallback(async (files: FileList) => {
    const added: Resource[] = []
    for (const [i, file] of Array.from(files).entries()) {
      if (!file.type.startsWith('image/')) continue
      const src = await readFileAsDataURL(file)
      added.push({
        id: `custom_${Date.now()}_${i}`,
        name: nameFromFile(file.name),
        src,
        custom: true,
      })
    }
    if (!added.length) return
    setResources((rs) => {
      const taken = new Set(rs.map((r) => r.name.toLowerCase()))
      const unique = added.map((r) => {
        let name = r.name
        let n = 2
        while (taken.has(name.toLowerCase())) name = `${r.name}_${n++}`
        taken.add(name.toLowerCase())
        return { ...r, name }
      })
      return [...rs, ...unique]
    })
    toast.success(
      `Added ${added.length} resource${added.length > 1 ? 's' : ''}`,
    )
  }, [])

  /** The file chooser for a map outside the project folder (also used where folders aren't supported). */
  const requestImportPng = useCallback(() => {
    setRequester({
      mode: 'load',
      kind: 'png',
      title: 'Import PNG',
      description: 'Choose the PNG map to place resources on.',
      warning: map
        ? `Replaces the current map (${map.fileName}). Placed resources are kept.`
        : undefined,
      onLoad: (file, extra) => importPngAuto(file, extra),
      onLoadMany: loadMany,
    })
  }, [map, importPngAuto, loadMany])

  /** The file chooser for a .dat outside the project folder. */
  const requestLoadDat = useCallback(() => {
    setRequester({
      mode: 'load',
      kind: 'dat',
      title: 'Load .DAT',
      description: 'Choose a mission .dat file (resource_name ; X:Y per line).',
      warning: placements.length
        ? `Loading replaces the ${placements.length} resource${placements.length === 1 ? '' : 's'} currently on the map.`
        : undefined,
      onLoad: (file, extra) => loadDatAuto(file, extra, true),
      onLoadMany: loadMany,
    })
  }, [placements.length, loadDatAuto, loadMany])

  /**
   * IMPORT PNG and LOAD .DAT open the project folder's mission list. Without a
   * project folder the system folder picker comes first, and the chosen folder
   * becomes the project folder (remembered for the next visit).
   */
  const openFromFolder = useCallback(
    async (kind: 'png' | 'dat') => {
      if (!folderOk) {
        if (kind === 'png') requestImportPng()
        else requestLoadDat()
        return
      }
      let dir = projectDir
      if (dir && !(await ensureFolderAccess(dir))) {
        toast.error('No permission for the project folder, please choose it again')
        dir = null
      }
      if (!dir) {
        dir = await chooseProjectFolder(projectDir)
        if (!dir) return
        setProjectDir(dir)
        toast.success(`Project folder: ${dir.name}`)
      }
      setFolderDialog(kind)
    },
    [folderOk, projectDir, requestImportPng, requestLoadDat],
  )
  const openImportPng = useCallback(() => void openFromFolder('png'), [openFromFolder])
  const openLoadDat = useCallback(() => openFromFolder('dat'), [openFromFolder])

  /**
   * Opens missions picked in the project folder list: one row opens that
   * mission and ‹ › steps through the whole folder; several ticked rows are
   * opened as a set. A map always comes with its .dat (same name) and back.
   */
  const loadFromProjectFolder = useCallback(
    async (picked: FolderMission[], all: FolderMission[]) => {
      if (!projectDir || !picked.length) return
      const dir = projectDir
      setFolderDialog(null)
      // Save the mission being left first, so nothing typed in the last moment is lost
      if (datName && savedSig.current !== null && missionSig !== savedSig.current) {
        try {
          if (await hasFolderAccess(dir)) await autosaveToFolder()
        } catch {
          toast.error(`Could not autosave ${datName}`)
          return
        }
      }
      const list = picked.length > 1 ? picked : all
      const start =
        picked.length > 1 ? 0 : Math.max(0, all.findIndex((m) => m.key === picked[0].key))
      const items: SetItem[] = list.map((m) => ({
        label: m.label,
        open: async () => ({
          dat: m.dat ? await readFolderFile(dir, m.dat) : undefined,
          png: m.png ? await readFolderFile(dir, m.png) : undefined,
        }),
      }))
      await openSetItem(items, start)
    },
    [projectDir, openSetItem, datName, missionSig, autosaveToFolder],
  )

  // ---- Placement editing
  const deletePlacement = useCallback((uid: number) => {
    setPlacements((ps) => ps.filter((p) => p.uid !== uid))
    setSelected((s) => (s === uid ? null : s))
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!activeRef.current) return
      const t = e.target as HTMLElement
      if (t.closest('input, textarea, select, [role="dialog"]')) return
      if (e.code === 'Space') {
        if (t.closest('button, a')) return
        spaceDown.current = e.type === 'keydown'
        if (e.type === 'keydown') e.preventDefault()
        return
      }
      if (e.type !== 'keydown') return
      if (e.key === 'Escape') {
        setSelected(null)
        setMenu(null)
        setPickingDrop(false)
        return
      }
      if (selected == null) return
      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault()
        deletePlacement(selected)
        return
      }
      const step = e.shiftKey ? 1 : GRID
      const delta: Record<string, [number, number]> = {
        ArrowLeft: [-step, 0],
        ArrowRight: [step, 0],
        ArrowUp: [0, -step],
        ArrowDown: [0, step],
      }
      const d = delta[e.key]
      if (!d) return
      e.preventDefault()
      setPlacements((ps) =>
        ps.map((p) =>
          p.uid === selected
            ? {
                ...p,
                x: Math.max(
                  0,
                  Math.min((map?.width ?? Infinity) - 1, p.x + d[0]),
                ),
                y: Math.max(
                  0,
                  Math.min((map?.height ?? Infinity) - 1, p.y + d[1]),
                ),
              }
            : p,
        ),
      )
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener('keyup', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('keyup', onKey)
    }
  }, [selected, deletePlacement, map])

  // Close context menu on any outside click / scroll
  useEffect(() => {
    if (!menu) return
    const close = () => setMenu(null)
    window.addEventListener('pointerdown', close)
    window.addEventListener('resize', close)
    return () => {
      window.removeEventListener('pointerdown', close)
      window.removeEventListener('resize', close)
    }
  }, [menu])

  // ---- Drag & drop from palette (and files from the desktop)
  const onDragOver = (e: React.DragEvent) => {
    e.preventDefault()
    e.dataTransfer.dropEffect = 'copy'
    if (map) {
      const p = toMap(e.clientX, e.clientY)
      setCursor(snapPoint(p.x, p.y))
    }
  }

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault()
    const id = e.dataTransfer.getData(DRAG_TYPE)
    if (id) {
      if (!map) {
        toast.error('Import a PNG map first')
        return
      }
      const r = resourceById(id)
      if (!r) return
      const raw = toMap(e.clientX, e.clientY)
      if (raw.x < 0 || raw.y < 0 || raw.x > map.width || raw.y > map.height) {
        return
      }
      const p = snapPoint(raw.x, raw.y)
      const uid = uidRef.current++
      setPlacements((ps) => [
        ...ps,
        { uid, resourceId: r.id, name: r.name, ...p },
      ])
      setSelected(uid)
      return
    }
    const dropped = Array.from(e.dataTransfer.files)
    if (
      new Set(
        dropped
          .filter((f) => /\.(png|dat|txt)$/i.test(f.name))
          .map((f) => pairKey(f.name)),
      ).size > 1
    ) {
      void loadMany(dropped)
      return
    }
    const file =
      dropped.find((f) => !/\.(dat|txt)$/i.test(f.name)) ?? dropped[0]
    if (!file) return
    if (/\.dat$|\.txt$/i.test(file.name)) {
      const png = dropped.find(
        (f) => /\.png$/i.test(f.name) && pairKey(f.name) === pairKey(file.name),
      )
      void loadDatAuto(file, png)
    } else {
      const dat = dropped.find(
        (f) =>
          /\.(dat|txt)$/i.test(f.name) && pairKey(f.name) === pairKey(file.name),
      )
      void importPngAuto(file, dat)
    }
  }

  // ---- Pointer: move placements & pan
  const onPlacementPointerDown = (e: React.PointerEvent, p: Placement) => {
    if (e.button !== 0 || spaceDown.current || pickingDrop) return
    e.stopPropagation()
    setMenu(null)
    setSelected(p.uid)
    const m = toMap(e.clientX, e.clientY)
    dragRef.current = { uid: p.uid, dx: m.x - p.x, dy: m.y - p.y }
    viewportRef.current?.setPointerCapture(e.pointerId)
  }

  const onViewportPointerDown = (e: React.PointerEvent) => {
    if (e.button === 1 || (e.button === 0 && spaceDown.current)) {
      e.preventDefault()
      const vp = viewportRef.current!
      panRef.current = {
        x: e.clientX,
        y: e.clientY,
        sl: vp.scrollLeft,
        st: vp.scrollTop,
      }
      vp.setPointerCapture(e.pointerId)
      return
    }
    if (e.button !== 0) return
    setSelected(null)
    if (pickingDrop && map) {
      const m = toMap(e.clientX, e.clientY)
      if (m.x < 0 || m.y < 0 || m.x > map.width || m.y > map.height) return
      const p = snapPoint(m.x, m.y)
      setDropOff(p)
      setPickingDrop(false)
      toast.success(`Team drop-off set at ${p.x}:${p.y}`)
    }
  }

  const onDropPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0 || spaceDown.current || !dropOff) return
    if (pickingDrop) return
    e.stopPropagation()
    setMenu(null)
    setSelected(null)
    const m = toMap(e.clientX, e.clientY)
    dragRef.current = { uid: 'drop', dx: m.x - dropOff.x, dy: m.y - dropOff.y }
    viewportRef.current?.setPointerCapture(e.pointerId)
  }

  const toggleDropPicking = () => {
    if (!map) {
      toast.error('Import a PNG map first')
      return
    }
    setMenu(null)
    setPickingDrop((v) => !v)
  }

  const onViewportPointerMove = (e: React.PointerEvent) => {
    const vp = viewportRef.current
    if (panRef.current && vp) {
      vp.scrollLeft = panRef.current.sl - (e.clientX - panRef.current.x)
      vp.scrollTop = panRef.current.st - (e.clientY - panRef.current.y)
      return
    }
    if (!map) return
    const m = toMap(e.clientX, e.clientY)
    if (m.x >= 0 && m.y >= 0 && m.x <= map.width && m.y <= map.height) {
      setCursor(snapPoint(m.x, m.y))
    } else setCursor(null)
    const d = dragRef.current
    if (d) {
      const p = snapPoint(m.x - d.dx, m.y - d.dy)
      if (d.uid === 'drop') {
        setDropOff((o) => (o && o.x === p.x && o.y === p.y ? o : p))
        return
      }
      setPlacements((ps) =>
        ps.map((q) =>
          q.uid === d.uid && (q.x !== p.x || q.y !== p.y) ? { ...q, ...p } : q,
        ),
      )
    }
  }

  const endPointer = (e: React.PointerEvent) => {
    dragRef.current = null
    panRef.current = null
    const vp = viewportRef.current
    if (vp?.hasPointerCapture(e.pointerId))
      vp.releasePointerCapture(e.pointerId)
  }

  // ---- Rename
  const openRename = (r: Resource) => {
    setRenaming(r)
    setRenameValue(r.name)
    setMenu(null)
  }

  const commitRename = () => {
    if (!renaming) return
    const name = sanitizeName(renameValue)
    if (!name) {
      toast.error('Name cannot be empty')
      return
    }
    const clash = resources.find(
      (r) =>
        r.id !== renaming.id && r.name.toLowerCase() === name.toLowerCase(),
    )
    if (clash) {
      toast.error(`"${name}" is already used by another resource`)
      return
    }
    setResources((rs) =>
      rs.map((r) => (r.id === renaming.id ? { ...r, name } : r)),
    )
    setRenaming(null)
    toast.success(`Renamed to ${name}`)
  }

  const deleteResource = (id: string) => {
    const r = resourceById(id)
    setMenu(null)
    if (!r?.custom) return
    const used = placements.filter((p) => p.resourceId === id).length
    if (
      used &&
      !window.confirm(
        `Remove "${r.name}" and its ${used} placements from the map?`,
      )
    )
      return
    setResources((rs) => rs.filter((x) => x.id !== id))
    setPlacements((ps) => ps.filter((p) => p.resourceId !== id))
  }

  // ---- Render
  const gridPx = GRID * zoom
  const gridVisible = showGrid && gridPx >= 4
  const selectedPlacement = placements.find((p) => p.uid === selected)
  const selectedName = selectedPlacement
    ? (resourceById(selectedPlacement.resourceId)?.name ??
      selectedPlacement.name)
    : null

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden bg-background text-foreground">
      <div className="flex min-h-0 flex-1 gap-4 p-4 sm:gap-6 sm:p-6">
        {/* Resource palette */}
        <aside className="flex w-44 shrink-0 flex-col rounded-[2rem] border-2 border-border bg-sidebar py-4 sm:w-52">
          <div className="px-4 pb-3">
            <h2 className="font-display text-[10px] uppercase tracking-wider text-primary">
              Resources
            </h2>
            <p className="mt-1 text-[11px] leading-snug text-muted-foreground">
              Drag onto map · right-click to rename
            </p>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-3">
            <ul className="grid grid-cols-2 gap-2">
              {resources.map((r) => (
                <li key={r.id}>
                  <div
                    draggable
                    onDragStart={(e) => {
                      e.dataTransfer.setData(DRAG_TYPE, r.id)
                      e.dataTransfer.effectAllowed = 'copy'
                      const img = e.currentTarget.querySelector('img')
                      if (img) e.dataTransfer.setDragImage(img, 0, 0)
                    }}
                    onContextMenu={(e) => {
                      e.preventDefault()
                      setMenu({
                        kind: 'resource',
                        id: r.id,
                        x: e.clientX,
                        y: e.clientY,
                      })
                    }}
                    onDoubleClick={() => openRename(r)}
                    title={`${r.name} — drag to the map, right-click to rename`}
                    className="group flex cursor-grab flex-col items-center gap-1 rounded-lg border border-border bg-background/40 p-1.5 transition-colors hover:border-primary hover:bg-accent active:cursor-grabbing motion-reduce:transition-none"
                  >
                    <div className="flex aspect-square w-full items-center justify-center">
                      <img
                        src={r.src}
                        alt={r.name}
                        draggable={false}
                        className="pixelated max-h-full max-w-full object-contain"
                      />
                    </div>
                    <span className="w-full truncate text-center text-[10px] text-foreground/90">
                      {r.name}
                    </span>
                  </div>
                </li>
              ))}
              <li>
                <button
                  type="button"
                  onClick={() => resInput.current?.click()}
                  className="flex aspect-[83/100] w-full flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-border text-muted-foreground transition-colors hover:border-primary hover:text-primary motion-reduce:transition-none"
                >
                  <Plus className="size-5" />
                  <span className="px-1 text-center text-[10px] leading-tight">
                    Add custom item
                  </span>
                </button>
              </li>
            </ul>
          </div>
        </aside>

        {/* Main area */}
        <main className="flex min-w-0 flex-1 flex-col gap-3">
          {/* Toolbar */}
          <div className="flex flex-wrap items-center gap-2">
            <Button onClick={openImportPng}>
              <ImageUp /> IMPORT PNG
            </Button>
            <Button variant="secondary" onClick={savePng} disabled={!map}>
              <ImageDown /> SAVE PNG
            </Button>
            <Button variant="secondary" onClick={() => saveDat()}>
              <FileDown /> SAVE .DAT
            </Button>
            <Button variant="secondary" onClick={() => void openLoadDat()}>
              <FileUp /> LOAD .DAT
            </Button>
            {folderOk && (
              <div className="flex items-center gap-1">
                <Button
                  variant={projectDir ? 'outline' : 'secondary'}
                  onClick={() => void pickProjectFolder()}
                  title={
                    projectDir
                      ? 'Change the project folder (LOAD/SAVE .DAT use it)'
                      : 'Choose a project folder for loading and saving .dat files'
                  }
                >
                  <FolderOpen />
                  {projectDir ? projectDir.name : 'PROJECT FOLDER'}
                </Button>
                {projectDir && (
                  <>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => saveDat(false)}
                      title="Save the .dat somewhere else (system save dialog)"
                    >
                      SAVE AS…
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => void clearProjectFolder()}
                      title="Stop using the project folder"
                    >
                      ✕
                    </Button>
                  </>
                )}
              </div>
            )}
            <div className="flex h-9 items-center gap-2 rounded-md border border-border px-3">
              <Checkbox
                id="timed-mission"
                checked={timed}
                onCheckedChange={(c) => setTimed(c === true)}
              />
              <label
                htmlFor="timed-mission"
                className="flex cursor-pointer items-center gap-1.5 text-sm font-medium select-none"
              >
                <Timer className="size-4" /> TIMED MISSION
              </label>
              {timed && (
                <div
                  className="flex items-center gap-1"
                  role="group"
                  aria-label="Time to complete the mission"
                >
                  <Input
                    type="number"
                    inputMode="numeric"
                    min={0}
                    max={999}
                    value={Math.floor(timeLimit / 60)}
                    onChange={(e) => {
                      const m = Math.min(
                        999,
                        Math.max(0, Math.floor(Number(e.target.value) || 0)),
                      )
                      setTimeLimit((t) => m * 60 + (t % 60))
                    }}
                    className="h-7 w-16 px-2 text-right tabular-nums"
                    aria-label="Minutes"
                    title="Minutes"
                  />
                  <span className="text-sm text-muted-foreground">:</span>
                  <Input
                    type="number"
                    inputMode="numeric"
                    min={0}
                    max={59}
                    value={String(timeLimit % 60).padStart(2, '0')}
                    onChange={(e) => {
                      const sec = Math.min(
                        59,
                        Math.max(0, Math.floor(Number(e.target.value) || 0)),
                      )
                      setTimeLimit((t) => Math.floor(t / 60) * 60 + sec)
                    }}
                    className="h-7 w-14 px-2 text-right tabular-nums"
                    aria-label="Seconds"
                    title="Seconds"
                  />
                  <span className="text-xs text-muted-foreground">min:sec</span>
                </div>
              )}
            </div>
            <div className="flex flex-col items-start gap-1">
              <Button
                variant="secondary"
                onClick={() => setEditingTexts(true)}
                title="Mission number, name and briefing for each game language"
              >
                <Languages /> MISSION TEXT
                {textLangs.length > 0 && (
                  <span className="font-mono text-xs opacity-80">
                    {textLangs.join(' ')}
                  </span>
                )}
              </Button>
              {/* Weapons the squad has when the mission starts (TheHooligan76) */}
              <div
                className="flex flex-nowrap items-center gap-3 rounded-md border border-border px-2 py-1"
                role="group"
                aria-label="Weapons at the start of the mission"
              >
                {WEAPON_LIST.map(({ key, label }) => (
                  <div key={key} className="flex items-center gap-1">
                    <span
                      className={`text-xs font-medium ${weapons[key] !== DEFAULT_WEAPONS[key] ? '' : 'opacity-70'}`}
                      title={`Default ${DEFAULT_WEAPONS[key]}`}
                    >
                      {label}
                    </span>
                    <Button
                      variant="outline"
                      size="icon-sm"
                      className="size-6"
                      onClick={() => setWeapons((w) => ({ ...w, [key]: Math.max(0, w[key] - 1) }))}
                      disabled={weapons[key] <= 0}
                      aria-label={`Fewer ${label}`}
                    >
                      −
                    </Button>
                    <span className="w-6 text-center text-sm tabular-nums">{weapons[key]}</span>
                    <Button
                      variant="outline"
                      size="icon-sm"
                      className="size-6"
                      onClick={() => setWeapons((w) => ({ ...w, [key]: Math.min(99, w[key] + 1) }))}
                      aria-label={`More ${label}`}
                    >
                      +
                    </Button>
                  </div>
                ))}
              </div>
            </div>
            <div className="flex h-9 items-center gap-1">
              <Button
                variant={pickingDrop ? 'default' : 'secondary'}
                aria-pressed={pickingDrop}
                onClick={toggleDropPicking}
                disabled={!map}
                title={
                  pickingDrop
                    ? 'Click on the map to set the drop point (Esc to cancel)'
                    : 'Set where the helicopter drops off the team'
                }
              >
                <Helicopter /> TEAM DROP-OFF
                {dropOff && !pickingDrop && (
                  <span className="tabular-nums opacity-80">
                    {dropOff.x}:{dropOff.y}
                  </span>
                )}
              </Button>
              {missionSet.length > 1 && (
                <div className="ml-1 flex items-center gap-1">
                  <Button
                    variant="outline"
                    size="icon-sm"
                    onClick={() => void stepSet(-1)}
                    aria-label="Previous mission"
                    title="Previous mission"
                  >
                    <ChevronLeft />
                  </Button>
                  <span
                    className="max-w-40 truncate px-1 text-xs tabular-nums"
                    title={missionSet[setIdx]?.label}
                  >
                    {setIdx + 1}/{missionSet.length} {missionSet[setIdx]?.label}
                  </span>
                  <Button
                    variant="outline"
                    size="icon-sm"
                    onClick={() => void stepSet(1)}
                    aria-label="Next mission"
                    title="Next mission"
                  >
                    <ChevronRight />
                  </Button>
                </div>
              )}
              {dropOff && (
                <Button
                  variant="ghost"
                  size="icon-sm"
                  onClick={() => {
                    setDropOff(null)
                    setPickingDrop(false)
                  }}
                  aria-label="Remove team drop-off point"
                  title="Remove team drop-off point"
                >
                  <X />
                </Button>
              )}
            </div>

            <div className="ml-auto flex flex-wrap items-center gap-2">
              <Button
                variant={showGrid ? 'outline' : 'ghost'}
                size="sm"
                aria-pressed={showGrid}
                onClick={() => setShowGrid((g) => !g)}
                title="Show 10×10 grid"
              >
                <Grid3x3 /> Grid
              </Button>
              <Button
                variant={snapOn ? 'outline' : 'ghost'}
                size="sm"
                aria-pressed={snapOn}
                onClick={() => setSnapOn((s) => !s)}
                title="Snap to 10×10 grid"
              >
                <Magnet /> Snap
              </Button>
              <label className="flex items-center gap-2 text-xs text-muted-foreground">
                Icon
                <input
                  type="range"
                  min={10}
                  max={150}
                  step={5}
                  value={Math.round(iconScale * 100)}
                  onChange={(e) => setIconScale(Number(e.target.value) / 100)}
                  className="w-20 accent-[var(--primary)]"
                  aria-label="Icon size on map"
                />
                <span className="w-9 tabular-nums">
                  {Math.round(iconScale * 100)}%
                </span>
              </label>
              <div className="flex items-center gap-1 rounded-md border border-border px-1">
                <Button
                  variant="ghost"
                  size="icon-sm"
                  onClick={() => zoomTo(zoom / 1.25)}
                  aria-label="Zoom out"
                  disabled={!map}
                >
                  <Minus />
                </Button>
                <input
                  type="range"
                  min={Math.log(MIN_ZOOM)}
                  max={Math.log(MAX_ZOOM)}
                  step={0.01}
                  value={Math.log(zoom)}
                  onChange={(e) => zoomTo(Math.exp(Number(e.target.value)))}
                  className="w-24 accent-[var(--primary)] sm:w-32"
                  aria-label="Zoom"
                  disabled={!map}
                />
                <Button
                  variant="ghost"
                  size="icon-sm"
                  onClick={() => zoomTo(zoom * 1.25)}
                  aria-label="Zoom in"
                  disabled={!map}
                >
                  <Plus />
                </Button>
                <button
                  type="button"
                  className="w-12 text-center text-xs tabular-nums text-muted-foreground hover:text-foreground"
                  onClick={() => zoomTo(1)}
                  title="Reset to 100%"
                  disabled={!map}
                >
                  {Math.round(zoom * 100)}%
                </button>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  onClick={fitZoom}
                  aria-label="Fit map to view"
                  disabled={!map}
                >
                  <Maximize />
                </Button>
              </div>
            </div>
          </div>

          {/* Map viewport */}
          <div
            ref={viewportRef}
            className={cn(
              'relative min-h-0 flex-1 overflow-auto rounded-[2rem] border-2 border-border bg-[oklch(0.16_0.015_120)]',
              pickingDrop && 'cursor-crosshair border-primary',
            )}
            onDragOver={onDragOver}
            onDrop={onDrop}
            onPointerDown={onViewportPointerDown}
            onPointerMove={onViewportPointerMove}
            onPointerUp={endPointer}
            onPointerCancel={endPointer}
            onPointerLeave={() => !dragRef.current && setCursor(null)}
            onAuxClick={(e) => e.button === 1 && e.preventDefault()}
          >
            {map ? (
              <div className="flex min-h-full min-w-full w-max items-center justify-center p-6">
                <div
                  ref={contentRef}
                  className="relative shrink-0 shadow-2xl ring-1 ring-black/60"
                  style={{ width: map.width * zoom, height: map.height * zoom }}
                >
                  <img
                    src={map.url}
                    alt={map.fileName}
                    draggable={false}
                    className="pixelated absolute inset-0 h-full w-full select-none"
                  />
                  {gridVisible && (
                    <div
                      aria-hidden
                      className="pointer-events-none absolute inset-0"
                      style={{
                        backgroundImage: [
                          'linear-gradient(to right, rgba(255,230,140,0.35) 1px, transparent 1px)',
                          'linear-gradient(to bottom, rgba(255,230,140,0.35) 1px, transparent 1px)',
                          'linear-gradient(to right, rgba(255,255,255,0.14) 1px, transparent 1px)',
                          'linear-gradient(to bottom, rgba(255,255,255,0.14) 1px, transparent 1px)',
                        ].join(','),
                        backgroundSize: `${gridPx * 10}px ${gridPx * 10}px, ${gridPx * 10}px ${gridPx * 10}px, ${gridPx}px ${gridPx}px, ${gridPx}px ${gridPx}px`,
                      }}
                    />
                  )}
                  {cursor && (
                    <div
                      aria-hidden
                      className="pointer-events-none absolute border border-primary/80 bg-primary/20"
                      style={{
                        left: cursor.x * zoom,
                        top: cursor.y * zoom,
                        width: Math.max(4, gridPx),
                        height: Math.max(4, gridPx),
                      }}
                    />
                  )}
                  {placements.map((p) => {
                    const r = resourceById(p.resourceId)
                    const d = r ? dims[r.id] : undefined
                    const name = r?.name ?? p.name
                    const isSel = p.uid === selected
                    return (
                      <div
                        key={p.uid}
                        className={cn(
                          'absolute cursor-move select-none',
                          isSel && 'z-10',
                        )}
                        style={{ left: p.x * zoom, top: p.y * zoom }}
                        title={`${name} ; ${p.x}:${p.y}`}
                        onPointerDown={(e) => onPlacementPointerDown(e, p)}
                        onContextMenu={(e) => {
                          e.preventDefault()
                          e.stopPropagation()
                          setSelected(p.uid)
                          setMenu({
                            kind: 'placement',
                            uid: p.uid,
                            x: e.clientX,
                            y: e.clientY,
                          })
                        }}
                      >
                        {r ? (
                          <img
                            src={r.src}
                            alt={name}
                            draggable={false}
                            className={cn(
                              'pixelated block max-w-none',
                              isSel &&
                                'outline-2 outline-offset-1 outline-primary',
                            )}
                            style={
                              d
                                ? {
                                    width: d.w * iconScale * zoom,
                                    height: d.h * iconScale * zoom,
                                  }
                                : { width: 20 * zoom }
                            }
                          />
                        ) : (
                          <div
                            className={cn(
                              'border-2 border-dashed border-destructive bg-destructive/20 px-1 text-[10px] text-white',
                              isSel &&
                                'outline-2 outline-offset-1 outline-primary',
                            )}
                            style={{
                              minWidth: GRID * 2 * zoom,
                              minHeight: GRID * 2 * zoom,
                            }}
                          >
                            {name}
                          </div>
                        )}
                        <span
                          aria-hidden
                          className="pointer-events-none absolute -left-[3px] -top-[3px] size-[6px] rounded-full bg-destructive ring-1 ring-black"
                        />
                      </div>
                    )
                  })}
                  {dropOff && (
                    <div
                      className={cn(
                        'absolute z-20 -translate-x-1/2 -translate-y-1/2 select-none',
                        pickingDrop ? 'pointer-events-none' : 'cursor-move',
                      )}
                      style={{ left: dropOff.x * zoom, top: dropOff.y * zoom }}
                      title={`Team drop-off ; ${dropOff.x}:${dropOff.y} — drag to move, right-click to remove`}
                      onPointerDown={onDropPointerDown}
                      onContextMenu={(e) => {
                        e.preventDefault()
                        e.stopPropagation()
                        setMenu({ kind: 'drop', x: e.clientX, y: e.clientY })
                      }}
                    >
                      <div className="relative flex size-9 items-center justify-center rounded-full border-2 border-dashed border-primary bg-black/55 text-primary shadow-lg">
                        <Helicopter className="size-5" aria-hidden />
                        <span
                          aria-hidden
                          className="absolute left-1/2 top-1/2 size-[6px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-primary ring-1 ring-black"
                        />
                      </div>
                      <span className="pointer-events-none absolute left-1/2 top-full mt-0.5 -translate-x-1/2 whitespace-nowrap rounded bg-black/70 px-1 font-display text-[8px] leading-relaxed text-primary">
                        DROP-OFF
                      </span>
                    </div>
                  )}
                  {pickingDrop && (
                    <div className="pointer-events-none absolute left-1/2 top-2 z-30 -translate-x-1/2 rounded-md bg-black/75 px-3 py-1.5 text-xs text-primary shadow">
                      Click to set the team drop-off point · Esc to cancel
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <button
                type="button"
                onClick={openImportPng}
                className="absolute inset-0 m-auto flex h-fit w-fit flex-col items-center gap-4 rounded-2xl border-2 border-dashed border-border px-10 py-12 text-center text-muted-foreground transition-colors hover:border-primary hover:text-foreground motion-reduce:transition-none"
              >
                <ImageUp className="size-10 text-primary" />
                <span className="font-display text-xs text-primary">
                  IMPORT PNG MAP
                </span>
                <span className="max-w-xs text-sm">
                  Click or drop a PNG here. The map is divided into a 10×10
                  pixel grid, with X=0 Y=0 at the top-left corner.
                </span>
              </button>
            )}
          </div>

          {/* Status bar */}
          <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-muted-foreground tabular-nums">
            <span>
              Map:{' '}
              <span className="text-foreground">
                {map ? `${map.fileName} · ${map.width}×${map.height}` : 'none'}
              </span>
            </span>
            <span>
              Cursor:{' '}
              <span className="text-foreground">
                {cursor ? `X:${cursor.x} Y:${cursor.y}` : '—'}
              </span>
            </span>
            <span>
              Placed:{' '}
              <span className="text-foreground">{placements.length}</span>
            </span>
            <span>
              Drop-off:{' '}
              <span className="text-foreground">
                {dropOff ? `X:${dropOff.x} Y:${dropOff.y}` : '—'}
              </span>
            </span>
            {selectedPlacement && (
              <span className="flex items-center gap-2">
                Selected:{' '}
                <span className="text-primary">
                  {selectedName} ; {selectedPlacement.x}:{selectedPlacement.y}
                </span>
                <button
                  type="button"
                  className="text-muted-foreground hover:text-destructive"
                  onClick={() => deletePlacement(selectedPlacement.uid)}
                  aria-label="Delete selected"
                >
                  <Trash2 className="size-3.5" />
                </button>
              </span>
            )}
            <span className="ml-auto hidden lg:inline">
              Wheel: zoom · Space/middle-drag: pan · Arrows: nudge · Del: remove
            </span>
          </div>
        </main>
      </div>

      {/* Hidden file inputs */}
      <input
        ref={resInput}
        type="file"
        accept="image/png,image/*"
        multiple
        className="hidden"
        onChange={(e) => {
          if (e.target.files?.length) addResources(e.target.files)
          e.target.value = ''
        }}
      />

      {/* Context menu */}
      {menu && (
        <div
          role="menu"
          className="fixed z-50 min-w-40 rounded-md border border-border bg-popover p-1 text-sm text-popover-foreground shadow-xl"
          style={{
            left: Math.min(menu.x, window.innerWidth - 180),
            top: Math.min(menu.y, window.innerHeight - 120),
          }}
          onPointerDown={(e) => e.stopPropagation()}
          onContextMenu={(e) => e.preventDefault()}
        >
          {menu.kind === 'drop' ? (
            <MenuItem
              destructive
              onClick={() => {
                setDropOff(null)
                setMenu(null)
              }}
            >
              Remove team drop-off
            </MenuItem>
          ) : (
            (() => {
              const resource =
                menu.kind === 'resource'
                  ? resourceById(menu.id)
                  : resourceById(
                      placements.find((p) => p.uid === menu.uid)?.resourceId ??
                        null,
                    )
              return (
                <>
                  {resource && (
                    <MenuItem onClick={() => openRename(resource)}>
                      Rename “{resource.name}”…
                    </MenuItem>
                  )}
                  {menu.kind === 'placement' && (
                    <MenuItem
                      destructive
                      onClick={() => {
                        deletePlacement(menu.uid)
                        setMenu(null)
                      }}
                    >
                      Remove from map
                    </MenuItem>
                  )}
                  {menu.kind === 'resource' && resource?.custom && (
                    <MenuItem
                      destructive
                      onClick={() => deleteResource(resource.id)}
                    >
                      Delete resource
                    </MenuItem>
                  )}
                </>
              )
            })()
          )}
        </div>
      )}

      <FileRequester config={requester} onClose={() => setRequester(null)} />
      <ProjectFolderDialog
        dir={projectDir}
        open={folderDialog !== null}
        title={
          folderDialog === 'png'
            ? 'Import PNG: choose a map'
            : 'Load .DAT: choose a mission'
        }
        warning={
          placements.length
            ? `Opening a mission replaces the ${placements.length} resource${placements.length === 1 ? '' : 's'} currently on the map${datName ? ` (${datName} is autosaved first)` : ''}.`
            : undefined
        }
        onOpen={(picked, all) => void loadFromProjectFolder(picked, all)}
        onChangeFolder={() => void pickProjectFolder()}
        onBrowse={() => {
          const kind = folderDialog
          setFolderDialog(null)
          if (kind === 'png') requestImportPng()
          else requestLoadDat()
        }}
        onClose={() => setFolderDialog(null)}
      />

      {editingTexts && (
        <MissionTextDialog
          open
          texts={texts}
          onClose={() => setEditingTexts(false)}
          onApply={(t) => {
            setTexts(t)
            setEditingTexts(false)
          }}
        />
      )}

      {/* Rename dialog */}
      <Dialog open={!!renaming} onOpenChange={(o) => !o && setRenaming(null)}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Rename resource</DialogTitle>
            <DialogDescription>
              This name is written to the .dat file as the resource_name. Spaces
              become underscores; “;” and “:” are not allowed.
            </DialogDescription>
          </DialogHeader>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              commitRename()
            }}
            className="flex flex-col gap-4"
          >
            <div className="flex items-center gap-3">
              {renaming && (
                <img
                  src={renaming.src}
                  alt=""
                  className="pixelated size-14 rounded border border-border object-contain"
                />
              )}
              <Input
                autoFocus
                value={renameValue}
                onChange={(e) => setRenameValue(e.target.value)}
                aria-label="Resource name"
              />
            </div>
            <DialogFooter>
              <Button
                type="button"
                variant="ghost"
                onClick={() => setRenaming(null)}
              >
                Cancel
              </Button>
              <Button type="submit">Save name</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}

function MenuItem({
  children,
  onClick,
  destructive,
}: {
  children: React.ReactNode
  onClick: () => void
  destructive?: boolean
}) {
  return (
    <button
      type="button"
      role="menuitem"
      onClick={onClick}
      className={cn(
        'block w-full rounded-sm px-3 py-1.5 text-left hover:bg-accent focus-visible:bg-accent focus-visible:outline-none',
        destructive && 'text-destructive-foreground hover:bg-destructive/30',
      )}
    >
      {children}
    </button>
  )
}

/** Draws the team drop-off marker (a target ring centred on the point). */
function drawDropOff(ctx: CanvasRenderingContext2D, p: Point) {
  ctx.save()
  ctx.lineWidth = 2
  ctx.strokeStyle = '#000'
  ctx.beginPath()
  ctx.arc(p.x, p.y, 12, 0, Math.PI * 2)
  ctx.stroke()
  ctx.strokeStyle = '#ffd84a'
  ctx.setLineDash([4, 3])
  ctx.beginPath()
  ctx.arc(p.x, p.y, 11, 0, Math.PI * 2)
  ctx.stroke()
  ctx.setLineDash([])
  ctx.beginPath()
  ctx.moveTo(p.x - 16, p.y)
  ctx.lineTo(p.x - 6, p.y)
  ctx.moveTo(p.x + 6, p.y)
  ctx.lineTo(p.x + 16, p.y)
  ctx.moveTo(p.x, p.y - 16)
  ctx.lineTo(p.x, p.y - 6)
  ctx.moveTo(p.x, p.y + 6)
  ctx.lineTo(p.x, p.y + 16)
  ctx.stroke()
  ctx.fillStyle = '#ffd84a'
  ctx.beginPath()
  ctx.arc(p.x, p.y, 2, 0, Math.PI * 2)
  ctx.fill()
  ctx.font = 'bold 10px monospace'
  ctx.textAlign = 'center'
  ctx.lineWidth = 3
  ctx.strokeStyle = '#000'
  ctx.strokeText('DROP-OFF', p.x, p.y + 28)
  ctx.fillText('DROP-OFF', p.x, p.y + 28)
  ctx.restore()
}

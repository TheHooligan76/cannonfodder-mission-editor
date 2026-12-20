import { useCallback, useEffect, useRef, useState } from 'react'
import { Map as MapIcon, Crosshair, FolderOpen } from 'lucide-react'

import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { MissionEditor } from '@/components/editor/MissionEditor'
import type { ProjectInfo } from '@/components/editor/MissionEditor'

type EditorTab = 'map' | 'mission'

const TAB_KEY = 'cf-editor-tab'
/** Message the embedded Map Editor posts when its unsaved state changes. */
const MAP_DIRTY = 'cf-map-dirty'
const MAP_EDITOR_SRC = '/map-editor/index.html'

/**
 * Page shell: title, the Map Editor / Mission Editor tabs, and the
 * unsaved-work warning when the tab or browser is closed. Both editors stay
 * mounted while hidden, so switching tabs never loses work.
 */
export function EditorShell() {
  const [tab, setTab] = useState<EditorTab>('mission')
  // The Map Editor is loaded the first time its tab is opened, then kept.
  const [mapLoaded, setMapLoaded] = useState(false)
  const [missionDirty, setMissionDirty] = useState(false)
  const [mapDirty, setMapDirty] = useState(false)
  const [project, setProject] = useState<ProjectInfo>({
    folder: null,
    file: null,
    autosavedAt: null,
  })
  const frameRef = useRef<HTMLIFrameElement>(null)

  // Restore the last used tab (browser only). A hand-off from a framed
  // preview always carries mission work, so it opens the Mission Editor.
  useEffect(() => {
    if (window.location.hash === '#handoff') return
    const saved = localStorage.getItem(TAB_KEY)
    if (saved === 'map' || saved === 'mission') {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setTab(saved)
      if (saved === 'map') setMapLoaded(true)
    }
  }, [])

  const changeTab = useCallback((value: string) => {
    const next: EditorTab = value === 'map' ? 'map' : 'mission'
    setTab(next)
    if (next === 'map') setMapLoaded(true)
    try {
      localStorage.setItem(TAB_KEY, next)
    } catch {
      // Storage can be unavailable (private mode); the tab just isn't remembered.
    }
  }, [])

  // Unsaved state reported by the embedded Map Editor.
  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (
        e.origin !== window.location.origin ||
        e.source !== frameRef.current?.contentWindow ||
        e.data?.type !== MAP_DIRTY
      )
        return
      setMapDirty(!!e.data.dirty)
    }
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [])

  // Warn before the tab or browser closes while either editor has unsaved work.
  const dirty = missionDirty || mapDirty
  useEffect(() => {
    if (!dirty) return
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      // Older browsers need returnValue set to show the prompt.
      e.returnValue = ''
    }
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => window.removeEventListener('beforeunload', onBeforeUnload)
  }, [dirty])

  return (
    <Tabs
      value={tab}
      onValueChange={changeTab}
      className="flex h-dvh flex-col gap-0 overflow-hidden bg-background text-foreground"
    >
      <header className="flex flex-wrap items-center gap-x-6 gap-y-2 border-b border-border bg-card px-4 py-3 sm:px-6">
        <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
          <h1 className="font-display text-sm leading-relaxed text-primary sm:text-base">
            Killin&apos; Fieldz Mission/Map Editor
          </h1>
          <p className="text-sm text-muted-foreground">
            by Mikko &quot;The Hooligan&quot; Virtanen
          </p>
        </div>
        <TabsList aria-label="Editor" className="h-9">
          <TabsTrigger value="map" className="px-3">
            <MapIcon aria-hidden />
            Map Editor
            {mapDirty && <UnsavedDot />}
          </TabsTrigger>
          <TabsTrigger value="mission" className="px-3">
            <Crosshair aria-hidden />
            Mission Editor
            {missionDirty && <UnsavedDot />}
          </TabsTrigger>
        </TabsList>
        <ProjectPath info={project} />
      </header>

      <TabsContent
        value="map"
        forceMount
        className="min-h-0 data-[state=inactive]:hidden"
      >
        {mapLoaded ? (
          <iframe
            ref={frameRef}
            src={MAP_EDITOR_SRC}
            title="Map Editor"
            className="block h-full w-full border-0"
          />
        ) : null}
      </TabsContent>
      <TabsContent
        value="mission"
        forceMount
        className="min-h-0 data-[state=inactive]:hidden"
      >
        <MissionEditor
          active={tab === 'mission'}
          onDirtyChange={setMissionDirty}
          onProjectInfo={setProject}
        />
      </TabsContent>
    </Tabs>
  )
}

function UnsavedDot() {
  return (
    <>
      <span
        aria-hidden
        title="Unsaved changes"
        className="size-1.5 rounded-full bg-primary"
      />
      <span className="sr-only">(unsaved changes)</span>
    </>
  )
}

/**
 * Project folder, the open .dat and its last autosave, next to the tabs.
 * Browsers give pages only the folder's name, not its full path on disk.
 */
function ProjectPath({ info }: { info: ProjectInfo }) {
  if (!info.folder) {
    return (
      <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <FolderOpen aria-hidden className="size-4" />
        No project folder: IMPORT PNG or LOAD .DAT sets one
      </p>
    )
  }
  const time = info.autosavedAt
    ? new Date(info.autosavedAt).toLocaleTimeString()
    : null
  return (
    <p
      className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground"
      title="Project folder (the browser shows only its name, not the full path)"
    >
      <FolderOpen aria-hidden className="size-4 shrink-0 text-primary" />
      <span className="truncate text-foreground">
        {info.folder}
        {info.file ? ` \\ ${info.file}` : ''}
      </span>
      {info.file && (
        <span className="shrink-0">
          {time ? `· autosaved ${time}` : '· autosave on'}
        </span>
      )}
    </p>
  )
}

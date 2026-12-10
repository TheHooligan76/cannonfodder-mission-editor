import { useEffect, useRef, useState } from 'react'
import {
  ExternalLink,
  FileText,
  FolderOpen,
  Image as ImageIcon,
  Save,
} from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { cn } from '@/lib/utils'
import { savePickerSupport } from '@/lib/dat'
import { pairKey } from '@/lib/projectFolder'

export type FileKind = 'png' | 'dat'

export type RequesterConfig =
  | {
      mode: 'load'
      kind: FileKind
      title: string
      description: string
      /** Optional warning shown above the buttons (e.g. "replaces 12 resources"). */
      warning?: string
      /** `extra` is the partner file picked together with it (map.png ↔ map.dat, same name). */
      onLoad: (file: File, extra?: File) => Promise<void> | void
      /** Several missions/maps picked at once (different names): load them as a set. */
      onLoadMany?: (files: File[]) => Promise<void> | void
    }
  | {
      mode: 'save'
      kind: FileKind
      title: string
      description: string
      suggestedName: string
      /** Downloads the file; returns false if it couldn't be saved. */
      onSave: (fileName: string) => Promise<boolean>
      /** Shown when embedded in a frame that blocks the system save dialog. */
      onOpenInOwnTab?: () => void
    }

const KIND = {
  png: { ext: '.png', accept: 'image/png,.png,.dat,.txt',
    label: 'PNG image (*.png), optionally with its .dat', },
  dat: {
    ext: '.dat',
    accept: '.dat,.txt,text/plain,image/png,.png',
    label: 'Mission data (*.dat), optionally with its .png map',
  },
} as const

function formatSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

type Preview =
  | { type: 'png'; url: string; w: number; h: number }
  | { type: 'dat'; lines: string[]; count: number }
  | { type: 'error'; message: string }

const ids = new WeakMap<RequesterConfig, number>()
let nextId = 1
function requestId(config: RequesterConfig) {
  let id = ids.get(config)
  if (id == null) {
    id = nextId++
    ids.set(config, id)
  }
  return id
}

export function FileRequester({
  config,
  onClose,
}: {
  config: RequesterConfig | null
  onClose: () => void
}) {
  // Remount the body for every new request so its state starts fresh
  return config ? (
    <RequesterDialog
      key={requestId(config)}
      config={config}
      onClose={onClose}
    />
  ) : null
}

function RequesterDialog({
  config,
  onClose,
}: {
  config: RequesterConfig
  onClose: () => void
}) {
  const [file, setFile] = useState<File | null>(null)
  /** A .dat chosen together with the PNG map. */
  const [datFile, setDatFile] = useState<File | null>(null)
  const [preview, setPreview] = useState<Preview | null>(null)
  const [name, setName] = useState(
    config.mode === 'save' ? config.suggestedName : '',
  )
  const [busy, setBusy] = useState(false)
  const [dragOver, setDragOver] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)

  // Build a preview of the chosen file
  useEffect(() => {
    if (!file) return
    let cancelled = false
    let url: string | null = null
    if (config.kind === 'png') {
      url = URL.createObjectURL(file)
      const img = new Image()
      img.onload = () =>
        !cancelled &&
        setPreview({
          type: 'png',
          url: url!,
          w: img.naturalWidth,
          h: img.naturalHeight,
        })
      img.onerror = () =>
        !cancelled &&
        setPreview({ type: 'error', message: 'Not a readable PNG image' })
      img.src = url
    } else {
      file.text().then((text) => {
        if (cancelled) return
        const lines = text
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter((l) => l && !l.startsWith('#') && !l.startsWith('//'))
        setPreview({
          type: 'dat',
          lines: lines.slice(0, 6),
          count: lines.length,
        })
      })
    }
    return () => {
      cancelled = true
      if (url) URL.revokeObjectURL(url)
    }
  }, [file, config])

  const kind = KIND[config.kind]
  const support = savePickerSupport()

  const pick = (files: FileList | File[] | null | undefined) => {
    const list = Array.from(files ?? [])
    if (!list.length) return
    if (
      config.mode === 'load' &&
      config.onLoadMany &&
      new Set(
        list
          .filter((x) => /\.(png|dat|txt)$/i.test(x.name))
          .map((x) => pairKey(x.name)),
      ).size > 1
    ) {
      const onLoadMany = config.onLoadMany
      onClose()
      void onLoadMany(list)
      return
    }
    // The main file is the kind this requester loads; a same-named partner
    // (map.png <-> map.dat) picked together with it is passed along too.
    const isMain = (x: File) =>
      config.kind === 'png'
        ? /\.png$/i.test(x.name)
        : /\.(dat|txt)$/i.test(x.name)
    const f = list.find(isMain) ?? list[0]
    const key = pairKey(f.name)
    const partner =
      list.find(
        (x) =>
          x !== f &&
          !isMain(x) &&
          /\.(png|dat|txt)$/i.test(x.name) &&
          pairKey(x.name) === key,
      ) ?? null
    setPreview(null)
    setFile(f)
    setDatFile(partner)
  }

  const submit = async () => {
    if (busy) return
    setBusy(true)
    try {
      if (config.mode === 'load') {
        if (!file) return
        await config.onLoad(file, datFile ?? undefined)
        onClose()
      } else {
        let n = name.trim().replace(/[\\/:*?"<>|]/g, '_')
        if (!n) return
        if (!n.toLowerCase().endsWith(kind.ext)) n += kind.ext
        const ok = await config.onSave(n)
        if (ok) onClose()
      }
    } finally {
      setBusy(false)
    }
  }

  const canSubmit =
    config.mode === 'load'
      ? !!file && preview?.type !== 'error'
      : name.trim().length > 0

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            {config.mode === 'load' ? (
              <FolderOpen className="size-5 text-primary" />
            ) : (
              <Save className="size-5 text-primary" />
            )}
            {config.title}
          </DialogTitle>
          <DialogDescription>{config.description}</DialogDescription>
        </DialogHeader>

        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault()
            void submit()
          }}
        >
          {config.mode === 'load' ? (
            <>
              <button
                type="button"
                onClick={() => inputRef.current?.click()}
                onDragOver={(e) => {
                  e.preventDefault()
                  setDragOver(true)
                }}
                onDragLeave={() => setDragOver(false)}
                onDrop={(e) => {
                  e.preventDefault()
                  setDragOver(false)
                  pick(e.dataTransfer.files)
                }}
                className={cn(
                  'flex min-h-28 flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed border-border px-4 py-6 text-center text-sm text-muted-foreground transition-colors hover:border-primary hover:text-foreground focus-visible:border-primary focus-visible:outline-none motion-reduce:transition-none',
                  dragOver && 'border-primary bg-primary/10 text-foreground',
                )}
              >
                <FolderOpen className="size-8 text-primary" />
                <span>
                  <span className="font-medium text-foreground">Browse…</span>{' '}
                  or drop a {kind.ext} file here
                  {' (add its '}
                  {config.kind === 'png' ? '.dat' : '.png'}
                  {' to load both)'}
                </span>
                <span className="text-xs">{kind.label}</span>
              </button>
              <input
                ref={inputRef}
                type="file"
                accept={kind.accept}
                multiple
                className="hidden"
                onChange={(e) => {
                  pick(e.target.files)
                  e.target.value = ''
                }}
              />

              {file && (
                <div className="flex gap-3 rounded-lg border border-border bg-muted/40 p-3 text-sm">
                  {preview?.type === 'png' ? (
                    <img
                      src={preview.url}
                      alt=""
                      className="pixelated size-20 shrink-0 rounded border border-border bg-background object-contain"
                    />
                  ) : config.kind === 'png' ? (
                    <ImageIcon className="size-8 shrink-0 text-muted-foreground" />
                  ) : (
                    <FileText className="size-8 shrink-0 text-muted-foreground" />
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-medium" title={file.name}>
                      {file.name}
                    </div>
                    <div className="text-xs text-muted-foreground">
                      {formatSize(file.size)}
                      {file.lastModified
                        ? ` · ${new Date(file.lastModified).toLocaleString()}`
                        : ''}
                      {preview?.type === 'png' &&
                        ` · ${preview.w}×${preview.h} px`}
                      {preview?.type === 'dat' &&
                        ` · ${preview.count} line${preview.count === 1 ? '' : 's'}`}
                    </div>
                    {datFile && (
                      <div className="mt-1 text-xs text-foreground">
                        + {datFile.name} will be loaded too
                      </div>
                    )}
                    {preview?.type === 'dat' && preview.lines.length > 0 && (
                      <pre className="mt-2 max-h-28 overflow-auto rounded bg-background p-2 font-mono text-xs text-muted-foreground">
                        {preview.lines.join('\n')}
                        {preview.count > preview.lines.length ? '\n…' : ''}
                      </pre>
                    )}
                    {preview?.type === 'error' && (
                      <div className="mt-1 text-xs text-destructive-foreground">
                        {preview.message}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {config.warning && file && (
                <p className="text-sm text-muted-foreground">
                  {config.warning}
                </p>
              )}
            </>
          ) : (
            <div className="flex flex-col gap-2">
              <Label htmlFor="requester-file-name">File name</Label>
              <Input
                id="requester-file-name"
                autoFocus
                value={name}
                onChange={(e) => setName(e.target.value)}
                onFocus={(e) => {
                  // Select the name without the extension, like a desktop save dialog
                  const v = e.target.value
                  const dot = v.lastIndexOf('.')
                  e.target.setSelectionRange(0, dot > 0 ? dot : v.length)
                }}
              />
              <p className="text-xs text-muted-foreground">
                Type: {kind.label}. Saved to your browser’s downloads folder.
              </p>
              {support === 'framed' ? (
                <div className="flex flex-col gap-2 rounded-lg border border-border bg-muted/40 p-3 text-sm text-muted-foreground">
                  <p>
                    This preview runs inside another page, which blocks the
                    system “Save as” dialog. Open the editor in its own tab to
                    choose the folder — your map and resources come along.
                  </p>
                  {config.onOpenInOwnTab && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="self-start"
                      onClick={config.onOpenInOwnTab}
                    >
                      <ExternalLink /> Open in own tab
                    </Button>
                  )}
                </div>
              ) : (
                <p className="rounded-lg border border-border bg-muted/40 p-3 text-sm text-muted-foreground">
                  This browser doesn’t let websites open a “Save as” dialog
                  (only Chrome and Edge do). To be asked where to save, turn on
                  “Always ask where to save files” in your browser’s download
                  settings.
                </p>
              )}
            </div>
          )}

          <DialogFooter>
            <Button
              type="button"
              variant="ghost"
              onClick={onClose}
              disabled={busy}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={!canSubmit || busy}>
              {config.mode === 'load' ? 'Load' : 'Save'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

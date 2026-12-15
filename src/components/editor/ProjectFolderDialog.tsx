import { useEffect, useState } from 'react'
import { FileText, FolderOpen, Image as ImageIcon } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { listFolderMissions } from '@/lib/projectFolder'
import type { DirHandle, FolderMission } from '@/lib/projectFolder'

/**
 * The missions of the project folder (map .png and mission .dat with the same
 * name are one row). Clicking a row opens that mission; ticking several and
 * "Open selected" opens them as a set (‹ › steps through them). A map always
 * comes with its .dat and a .dat with its map.
 */
export function ProjectFolderDialog({
  dir,
  open,
  title,
  warning,
  onOpen,
  onChangeFolder,
  onBrowse,
  onClose,
}: {
  dir: DirHandle | null
  open: boolean
  title: string
  warning?: string
  /** `picked` is what to open; `all` is every mission of the folder. */
  onOpen: (picked: FolderMission[], all: FolderMission[]) => void
  /** Chooses another project folder (system folder picker). */
  onChangeFolder: () => void
  /** Falls back to the ordinary file chooser (a file outside the folder). */
  onBrowse: () => void
  onClose: () => void
}) {
  const [missions, setMissions] = useState<FolderMission[] | null>(null)
  const [error, setError] = useState('')
  const [ticked, setTicked] = useState<Set<string>>(new Set())

  useEffect(() => {
    if (!open || !dir) return
    let cancelled = false
    /* eslint-disable react-hooks/set-state-in-effect */
    setMissions(null)
    setTicked(new Set())
    /* eslint-enable react-hooks/set-state-in-effect */
    listFolderMissions(dir)
      .then((m) => {
        if (cancelled) return
        setMissions(m)
        setError('')
      })
      .catch(() => {
        if (!cancelled) setError('Could not read the project folder')
      })
    return () => {
      cancelled = true
    }
  }, [open, dir])

  const toggle = (key: string) =>
    setTicked((t) => {
      const n = new Set(t)
      if (n.has(key)) n.delete(key)
      else n.add(key)
      return n
    })
  const all = missions ?? []
  const picked = all.filter((m) => ticked.has(m.key))
  const allTicked = all.length > 0 && picked.length === all.length

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription className="flex items-center gap-1">
            <FolderOpen className="inline size-4 shrink-0" />
            <span className="truncate" title={dir?.name ?? ''}>
              Project folder: {dir?.name ?? ''}
            </span>
          </DialogDescription>
        </DialogHeader>
        {warning && (
          <p className="rounded-md border border-border bg-muted px-3 py-2 text-sm">
            {warning}
          </p>
        )}
        {all.length > 1 && (
          <label className="flex items-center gap-2 text-sm text-muted-foreground">
            <Checkbox
              checked={allTicked}
              onCheckedChange={(c) =>
                setTicked(c === true ? new Set(all.map((m) => m.key)) : new Set())
              }
            />
            Select all
          </label>
        )}
        <div className="max-h-80 overflow-y-auto rounded-md border border-border">
          {error && <p className="p-3 text-sm text-destructive">{error}</p>}
          {!error && missions === null && (
            <p className="p-3 text-sm text-muted-foreground">Reading…</p>
          )}
          {missions?.length === 0 && (
            <p className="p-3 text-sm text-muted-foreground">
              No .png maps or .dat files in this folder.
            </p>
          )}
          {all.map((m) => (
            <div
              key={m.key}
              className="flex items-center gap-2 border-b border-border px-3 py-1.5 text-sm last:border-b-0 hover:bg-accent"
            >
              <Checkbox
                checked={ticked.has(m.key)}
                onCheckedChange={() => toggle(m.key)}
                aria-label={`Select ${m.label}`}
              />
              <button
                type="button"
                onClick={() => onOpen([m], all)}
                className="flex min-w-0 flex-1 items-center gap-2 py-0.5 text-left"
                title={[m.png, m.dat].filter(Boolean).join(' + ')}
              >
                <span className="min-w-0 flex-1 truncate">{m.label}</span>
                <span
                  className={m.png ? 'text-primary' : 'text-muted-foreground/40'}
                  title={m.png ?? 'No map'}
                >
                  <ImageIcon className="size-4" aria-label={m.png ? 'map' : 'no map'} />
                </span>
                <span
                  className={m.dat ? 'text-primary' : 'text-muted-foreground/40'}
                  title={m.dat ?? 'No .dat yet'}
                >
                  <FileText className="size-4" aria-label={m.dat ? '.dat' : 'no .dat'} />
                </span>
                <span className="w-20 shrink-0 text-right text-xs text-muted-foreground">
                  {m.modified ? new Date(m.modified).toLocaleDateString() : ''}
                </span>
              </button>
            </div>
          ))}
        </div>
        <DialogFooter className="flex-wrap gap-2">
          <Button variant="ghost" onClick={onChangeFolder}>
            <FolderOpen /> Change folder…
          </Button>
          <Button variant="ghost" onClick={onBrowse}>
            Other file…
          </Button>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={!picked.length} onClick={() => onOpen(picked, all)}>
            Open selected{picked.length ? ` (${picked.length})` : ''}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

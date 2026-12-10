import { useEffect, useState } from 'react'
import { FileText, FolderOpen } from 'lucide-react'

import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { listFolderDats } from '@/lib/projectFolder'
import type { DirHandle, FolderDat } from '@/lib/projectFolder'

/** Lists the .dat files of the project folder; clicking one loads it. */
export function ProjectFolderDialog({
  dir,
  open,
  warning,
  onPick,
  onBrowse,
  onClose,
}: {
  dir: DirHandle | null
  open: boolean
  warning?: string
  /** `all` is every .dat in the folder, so ‹ › can step through them. */
  onPick: (name: string, all: FolderDat[]) => void
  /** Falls back to the ordinary file chooser (a file outside the folder). */
  onBrowse: () => void
  onClose: () => void
}) {
  const [files, setFiles] = useState<FolderDat[] | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!open || !dir) return
    let cancelled = false
    listFolderDats(dir)
      .then((f) => {
        if (cancelled) return
        setFiles(f)
        setError('')
      })
      .catch(() => {
        if (!cancelled) setError('Could not read the project folder')
      })
    return () => {
      cancelled = true
    }
  }, [open, dir])

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Load .DAT from project folder</DialogTitle>
          <DialogDescription>
            <FolderOpen className="mr-1 inline size-4" />
            {dir?.name ?? ''}
          </DialogDescription>
        </DialogHeader>
        {warning && (
          <p className="rounded-md border border-border bg-muted px-3 py-2 text-sm">
            {warning}
          </p>
        )}
        <div className="max-h-72 overflow-y-auto rounded-md border border-border">
          {error && <p className="p-3 text-sm text-destructive">{error}</p>}
          {!error && files === null && (
            <p className="p-3 text-sm text-muted-foreground">Reading…</p>
          )}
          {files?.length === 0 && (
            <p className="p-3 text-sm text-muted-foreground">
              No .dat files in this folder yet.
            </p>
          )}
          {files?.map((f) => (
            <button
              key={f.name}
              type="button"
              onClick={() => onPick(f.name, files)}
              className="flex w-full items-center gap-2 border-b border-border px-3 py-2 text-left text-sm last:border-b-0 hover:bg-accent"
            >
              <FileText className="size-4 shrink-0" />
              <span className="min-w-0 flex-1 truncate">{f.name}</span>
              <span className="shrink-0 text-xs text-muted-foreground">
                {new Date(f.modified).toLocaleDateString()}
              </span>
            </button>
          ))}
        </div>
        <DialogFooter>
          <Button variant="secondary" onClick={onBrowse}>
            Browse other file…
          </Button>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

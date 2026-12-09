import { useRef, useState } from 'react'
import { Copy, Eraser, Plus } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { cn } from '@/lib/utils'
import { LANGUAGES, hasText, serializeTexts } from '@/lib/dat'
import type { LangCode, MissionText, MissionTexts } from '@/lib/dat'

/** Game token replaced with the number of soldiers alive. */
const RECRUITS = '<#RECRUITS>'

/**
 * A language without text starts with the recruits token in its briefing as
 * real, editable text (not a placeholder), so it survives typing.
 */
const EMPTY: MissionText = { number: '', name: '', briefing: RECRUITS }

/**
 * Lists the game languages; picking one edits its mission number, name and
 * briefing. Edits are applied to the mission when "Done" is pressed.
 * Mount it only while open so the draft starts from the current texts.
 */
export function MissionTextDialog({
  open,
  texts,
  onClose,
  onApply,
}: {
  open: boolean
  texts: MissionTexts
  onClose: () => void
  onApply: (texts: MissionTexts) => void
}) {
  const [draft, setDraft] = useState<MissionTexts>(texts)
  const [lang, setLang] = useState<LangCode>('ENG')
  const briefingRef = useRef<HTMLTextAreaElement>(null)

  const current = draft[lang] ?? EMPTY
  const update = (patch: Partial<MissionText>) =>
    setDraft((d) => ({ ...d, [lang]: { ...(d[lang] ?? EMPTY), ...patch } }))

  const copySource = LANGUAGES.find(
    (l) => l.code !== lang && hasText(draft[l.code]),
  )
  /** Inserts the recruits token at the briefing's cursor (or replaces the selection). */
  const insertRecruits = () => {
    const el = briefingRef.current
    const text = current.briefing
    const start = el?.selectionStart ?? text.length
    const end = el?.selectionEnd ?? text.length
    update({ briefing: text.slice(0, start) + RECRUITS + text.slice(end) })
    const caret = start + RECRUITS.length
    requestAnimationFrame(() => {
      if (!el) return
      el.focus()
      el.setSelectionRange(caret, caret)
    })
  }

  const preview = serializeTexts({ [lang]: current }).join('\n')

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Mission text</DialogTitle>
          <DialogDescription>
            Pick a language and type its mission number, name and briefing. Each
            language with text is saved at the top of the .dat file as a{' '}
            <code>&lt;ENG&gt; … &lt;/ENG&gt;</code> block.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-4 sm:flex-row">
          {/* Language lister */}
          <ul
            role="listbox"
            aria-label="Language"
            className="flex shrink-0 flex-row flex-wrap gap-1 rounded-md border border-border bg-muted/40 p-1 sm:w-44 sm:flex-col"
          >
            {LANGUAGES.map((l) => {
              const filled = hasText(draft[l.code])
              const active = l.code === lang
              return (
                <li key={l.code} role="none">
                  <button
                    type="button"
                    role="option"
                    aria-selected={active}
                    onClick={() => setLang(l.code)}
                    className={cn(
                      'flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-sm transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none',
                      active
                        ? 'bg-primary text-primary-foreground'
                        : 'hover:bg-accent hover:text-accent-foreground',
                    )}
                  >
                    <span className="w-8 font-mono text-xs opacity-80">
                      {l.code}
                    </span>
                    <span className="flex-1 truncate">{l.label}</span>
                    <span
                      className={cn(
                        'size-2 rounded-full',
                        filled
                          ? 'bg-current'
                          : 'border border-current opacity-40',
                      )}
                      aria-label={filled ? 'has text' : 'empty'}
                    />
                  </button>
                </li>
              )
            })}
          </ul>

          {/* Fields for the chosen language */}
          <div className="flex min-w-0 flex-1 flex-col gap-3">
            <div className="grid gap-3 sm:grid-cols-[10rem_1fr]">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="mt-number">Mission number</Label>
                <Input
                  id="mt-number"
                  value={current.number}
                  onChange={(e) => update({ number: e.target.value })}
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="mt-name">Mission name</Label>
                <Input
                  id="mt-name"
                  value={current.name}
                  onChange={(e) => update({ name: e.target.value })}
                />
              </div>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="mt-briefing">Mission briefing</Label>
              <Textarea
                ref={briefingRef}
                id="mt-briefing"
                value={current.briefing}
                onChange={(e) => update({ briefing: e.target.value })}
                rows={10}
                spellCheck={false}
                className="min-h-48 font-mono text-sm"
              />
            </div>
            <div className="flex flex-wrap gap-2">
              {copySource && !hasText(draft[lang]) && (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => update({ ...draft[copySource.code]! })}
                >
                  <Copy /> Copy from {copySource.label}
                </Button>
              )}
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={insertRecruits}
              >
                <Plus /> Add {RECRUITS}
              </Button>
              {hasText(draft[lang]) && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() =>
                    setDraft((d) => {
                      const next = { ...d }
                      delete next[lang]
                      return next
                    })
                  }
                >
                  <Eraser /> Clear {lang}
                </Button>
              )}
            </div>
            <details className="text-sm">
              <summary className="cursor-pointer text-muted-foreground">
                Preview in .dat
              </summary>
              <pre className="mt-2 max-h-48 overflow-auto rounded-md border border-border bg-muted/40 p-2 font-mono text-xs whitespace-pre">
                {hasText(draft[lang]) ? preview : '(empty — not saved)'}
              </pre>
            </details>
          </div>
        </div>

        <DialogFooter>
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="button" onClick={() => onApply(draft)}>
            Done
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

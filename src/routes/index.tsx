import { createFileRoute } from '@tanstack/react-router'

import { EditorShell } from '@/components/editor/EditorShell'

export const Route = createFileRoute('/')({
  component: EditorShell,
})

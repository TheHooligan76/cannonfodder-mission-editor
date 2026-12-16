import { defineConfig } from 'vite'
import { tanstackStart } from '@tanstack/react-start/plugin/vite'
import viteReact from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import netlify from '@netlify/vite-plugin-tanstack-start'

// StartEditor.bat sets CF_LOCAL=1: running on this computer only, without
// Netlify's local emulation (its edge-functions server needs a matching Deno).
// The editor runs entirely in the browser, so nothing is lost; Netlify builds
// and `netlify dev` still use the plugin.
const local = process.env.CF_LOCAL === '1'

const config = defineConfig({
  resolve: { tsconfigPaths: true },
  plugins: [
    tailwindcss(),
    ...(local ? [] : [netlify()]),
    tanstackStart(),
    viteReact(),
  ],
})

export default config

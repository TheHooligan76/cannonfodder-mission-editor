# AGENTS.md

This document describes the project for developers and AI agents working on this codebase.

## Project Overview

Killin' Fieldz Mission/Map Editor — a single-page, fully client-side app with two tabs: a **Map Editor** (tile-based map painting, exported as PNG) and a **Mission Editor** (placing game resources on a PNG map and saving them as a text `.dat` file, `resource_name ; X:Y` per line). No backend, no database; resource renames, custom resource images and the last used tab persist in `localStorage`.

### Editor architecture

- `src/components/editor/EditorShell.tsx` – page shell: title, the Map Editor / Mission Editor tabs (both stay mounted while hidden, so switching never loses work) and the `beforeunload` warning while either editor has unsaved work. The Mission Editor reports dirty state through `onDirtyChange`; the Map Editor posts `{type: 'cf-map-dirty', dirty}` messages.
- `public/map-editor/` – the Map Editor as a standalone page embedded in an iframe: `index.html` (markup/styles), `editor.js` (plain browser script) and `data.js` (tile sheets, original maps, structures). It is excluded from ESLint/Prettier.
  - Clear ground: per tileset, tiles whose pixels (almost) all use the colours of a few base ground tiles (`GROUND` in `editor.js`). Huts/cabins can only be placed on clear ground (Shift overrides when placing by hand); random generation only places huts there.
  - Map selection: Ctrl+click/drag toggles tiles, Shift+drag selects a rectangle (Ctrl+Shift adds), dragging a selected tile moves the selection (vacated cells become ground). Right-click on a selection opens a menu with "Add to Structures".
  - Tile palette selection works the same way (`palS` in `editor.js`): Ctrl+click/drag, Shift+drag rectangle, right-click → "Add to Structures" (tiles keep their palette layout; hidden structure-only tiles are skipped), and dragging a selected tile drops the whole selection on the map.
  - Custom structures (`k:'custom'`, shown with ★): saved per tileset in `localStorage` (`cf-map-custom-structures`), storing ground tiles plus overlay tile+mask per cell. Names must be unique (case-insensitive) across all structures. Only custom ones can be deleted (right-click in the Structures list, or Delete with it selected). The toolbar's Export/Import Custom Structures buttons save all of them (every tileset) to a `.json` file (`{format:'cf-map-custom-structures',version:1,sets}`) and merge one back in: identical ones are skipped, clashing names get a ` (2)` suffix, invalid entries are skipped.
  - Structure cut-outs: each structure is analysed pixel by pixel (`cutStamp`); ground-coloured material connected to its outer edge is made transparent. Partly transparent tiles go to an overlay layer (`ov`) drawn over the existing ground tile, so structures blend into any ground. Bridges and islands (Ice) are kept whole; they include the water around them.

- `src/components/editor/MissionEditor.tsx` – the whole editor UI and state: palette (left), toolbar, zoomable map viewport, status bar, context menu, rename dialog.
  - Map coordinates are image pixels, origin top-left. A placement's X:Y is the top-left corner of its icon. Snapping rounds to the 10 px grid (`GRID`).
  - The map is an `<img>` scaled by `zoom` with `image-rendering: pixelated`; the grid is a CSS gradient overlay. Placements are absolutely positioned `<img>`s.
  - Icon display size = natural image size × `iconScale` (user slider). SAVE PNG draws icons at the same scale on a canvas at native map resolution.
  - Wheel zoom keeps the point under the cursor fixed via `zoomAnchor` + `useLayoutEffect` scroll correction.
  - Placements reference resources by `resourceId`; `.dat` output uses the resource's *current* name, so renaming updates saved output. Unknown names loaded from a `.dat` are kept (`resourceId: null`) and shown as red boxes so they round-trip.
- `src/lib/resources.ts` – built-in resource list (images in `public/resources/`), name sanitising (no `;`, `:`, newlines; spaces → `_`), localStorage persistence.
- `src/lib/dat.ts` – `.dat` serialise/parse and save helpers. SAVE buttons call `pickSaveFile()` (native `showSaveFilePicker`) directly from the click; when unavailable (Firefox/Safari, or inside a cross-origin frame) the in-app `FileRequester` downloads instead, and in a frame offers "Open in own tab", which hands the current work to the new tab via `postMessage` (`HANDOFF` in MissionEditor).

To add a built-in resource: drop the PNG into `public/resources/` and add an entry to `BUILT_IN` in `src/lib/resources.ts`.

### Tech Stack

| Layer         | Technology                                          |
| ------------- | --------------------------------------------------- |
| Framework     | TanStack Start                                      |
| Frontend      | React 19, TanStack Router                           |
| Build         | Vite 8                                              |
| Styling       | Tailwind CSS 4, theme variables in `src/styles.css` |
| UI Components | shadcn/ui (Radix UI + Tailwind)                     |
| Toasts        | sonner                                              |
| Icons         | lucide-react                                        |
| Language      | TypeScript 6.0 (strict mode)                        |
| Deployment    | Netlify, via `@netlify/vite-plugin-tanstack-start`  |

## Directory Structure

```
├── public
│   └── favicon.ico
├── src
│   ├── components
│   │   ├── error-pages.tsx # Themed 404 and route error pages with home/retry actions.
│   │   └── ui          # shadcn/ui controls, overlays, feedback, forms, and tables.
│   ├── examples
│   │   └── validated-form.tsx # Unmounted form pattern with validation, pending, error, and success states.
│   ├── lib
│   │   └── utils.ts    # cn() helper for merging Tailwind classes.
│   ├── routes
│   │   ├── __root.tsx  # HTML shell, <head> metadata (siteName, siteDescription), the tooltip provider, and the toast container.
│   │   └── index.tsx   # Home route (/): placeholder page to replace.
│   ├── router.tsx      # Creates the router from the generated route tree.
│   └── styles.css      # Tailwind import, theme variables for light and dark mode, base styles.
├── components.json     # shadcn/ui config, used by `npx shadcn add`.
├── netlify.toml        # Build command, publish directory, dev server ports.
├── package.json
├── tsconfig.json
└── vite.config.ts      # Vite path aliases and Tailwind, Netlify, TanStack Start, React plugins.
```

`src/routeTree.gen.ts` is generated by the router plugin when the dev server or build runs. Don't edit it.

Shared framework skill source lives in `frameworks/tanstack-start-react/.claude/skills` in this repository, separate from the standalone starter. Consult the matching framework/Netlify skills when available in a generated app; don't assume the starter contains a `.claude` directory.

## Key Concepts

### File-Based Routing

Route files in `src/routes/` define pages and endpoints:

- `__root.tsx` wraps every page.
- `index.tsx` is `/`.
- `about.tsx` would be `/about`.
- `api.*.ts` files are server API endpoints. See the `tanstack-start-api-routes` skill.

### Theme Variables

Colors and corner radius are CSS variables in `src/styles.css` (`--background`, `--foreground`, `--primary`, `--secondary`, `--muted`, `--accent`, `--destructive`, `--border`, `--radius`, and more), with a second set under `.dark`. Tailwind exposes them as classes such as `bg-primary`, `text-muted-foreground`, and `border-border`.

Set these variables for the product before you build any page. In components, use the variable classes instead of raw colors like `bg-white` or `text-gray-600`, so the whole site changes when a variable changes.

### UI Components

Ready-made components are in `src/components/ui/`. Use them before writing your own, and restyle them through the theme variables or their variants. Add more with `npx shadcn add <name>`. Show a toast by calling `toast()` from `sonner`; the container is already mounted in `__root.tsx`. `TooltipProvider` is mounted there too, so `Tooltip` works anywhere without its own provider.

| Need               | Components                                                         |
| ------------------ | ------------------------------------------------------------------ |
| Actions and status | Button, Badge, Progress, Skeleton, Alert, Sonner                   |
| Forms              | Input, Textarea, Label, Checkbox, RadioGroup, Switch, Select, Form |
| Overlays and menus | Dialog, Sheet, Popover, DropdownMenu, Tooltip                      |
| Content and layout | Card, Tabs, Accordion, Separator, Table                            |

Use `Form` with React Hook Form and the Zod resolver. Start from `src/examples/validated-form.tsx`; it isn't mounted or connected to a backend. Its required `onSubmit` callback must reject on failure. See [the form pattern](docs/forms.md) for HTTP submission and error handling.

Use Sheet for a mobile menu and DropdownMenu for short action lists. Give Dialog and Sheet an accessible title and description. Pair Checkbox, RadioGroup, Switch, and inputs with visible labels. Reserve tables for tabular data and wrap them in their provided scroll container.

### Design Choices

Set the product's palette, heading/body fonts, and layout before building its screens. Use an explicit user design when supplied; otherwise choose defaults that fit the product. Keep Basic's placeholder until you replace it with the requested product.

- Set `--font-body` and `--font-heading` in `src/styles.css`. Use `font-display` for headings when the product needs a separate heading font.
- Use `max-w-content` for a page container and `max-w-reading` for long text. Keep consistent horizontal padding, such as `px-4 sm:px-6`, and a small repeated spacing scale, such as `gap-4`, `gap-6`, and `py-12`.
- Keep one main heading per page and a clear heading order. Use muted text for supporting copy, not essential low-contrast labels.
- Preserve focus rings. Give icon-only buttons an accessible name. Ensure actions work with a keyboard and on narrow screens.
- Use short color/opacity transitions. Add `motion-reduce:transition-none` or `motion-reduce:animate-none` when adding motion; don't make essential content depend on animation.
- Provide loading, empty, error, and success states for each data-driven screen. Skeletons should follow the shape of the content they replace.

### Routing and Server Data

Router types are registered in `src/router.tsx`, so use typed `Link` destinations and route parameters. The root route supplies the themed 404 page; the router's default error component supplies the safe retry/home page, including child-route SSR failures. Use `throw notFound()` for absent records; keep unexpected failures on the error path. See [routing conventions](src/routes/README.md).

Start with route loaders and server functions for server data. Validate server-function input with `.validator(...)`, keep secrets on the server, and handle HTTP failures before returning data. See [the data-fetching pattern](docs/data-fetching.md). Add TanStack Query only when client-side caching, mutations, or background refresh are needed.

### Browser Storage

Pages are rendered on the server first, where `window` and `localStorage` don't exist. Read `localStorage` inside `useEffect`, not during render or in a `useState` initializer, or the first render will differ from the server HTML and React will log a hydration error.

## Configuration Files

| File             | Purpose                                                                                          |
| ---------------- | ------------------------------------------------------------------------------------------------ |
| `vite.config.ts` | Vite path aliases and Tailwind, Netlify, TanStack Start, React plugins                           |
| `tsconfig.json`  | Strict TypeScript, with the `@/*` alias for `src/*`                                              |
| `netlify.toml`   | Builds with `vite build`, publishes `dist/client`, dev server on port 8888 proxying Vite on 3000 |

## Development Commands

Use Node 22.13+ on the Node 22 line, Node 24, or Node 26+. The installed lint and test tools set this minimum alongside the framework.

```bash
npm run dev        # Start the Vite dev server on port 3000
npm run build      # Production build
npm run typecheck  # Type-check with tsc; the build doesn't
npm run lint       # Check TypeScript and React Hooks rules
npm run format:check # Check formatting
npm run format     # Format project files
npm test           # Run local form, control, and error page tests
npm run preview    # Preview the production build
```

## Conventions

- Components: PascalCase. Utilities and hooks: camelCase. Route files: kebab-case.
- Import from `src` with the `@/` alias.
- TypeScript fails on unused locals and parameters, so remove what you don't use.
- Use React hooks for state.
- Run the dev server or build once to generate route types before type-checking a fresh copy.
- Run build, typecheck, lint, format:check, and tests before reporting completion. Verify changed user flows locally; a passing build doesn't prove an interaction works.

## Application Name

Set the product's name and description in `src/routes/__root.tsx`:

- `siteName` is the page title and the title shown when the link is shared.
- `siteDescription` is the meta description and the description shown when the link is shared.

Then replace the placeholder heading and text in `src/routes/index.tsx`.

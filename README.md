# Killin' Fieldz Mission/Map Editor

A browser-based map and mission editor for **Killin' Fieldz** by Mikko "The Hooligan" Virtanen.

Import a PNG map, drag soldiers, vehicles, mines and other resources onto it,
and save the mission as a plain-text `.dat` file the game can read.

## Features

- **IMPORT PNG** – load any PNG as the map (click the button or drop the file on the map area).
- **10×10 pixel grid** – resources snap to the grid; X=0 Y=0 is the top-left corner. Grid and snapping can be toggled.
- **Zoom** – mouse wheel (zooms around the cursor), zoom slider, +/- buttons, 100% and fit-to-view.
- **Resources palette** – drag a resource onto the map. Right-click (or double-click) a resource to rename it. Use **Add PNG** to add more resource images; they are remembered in the browser.
- **Editing** – drag placed resources to move them, arrow keys nudge (Shift = 1 px), Delete removes, right-click for a menu. Space+drag or middle-drag pans.
- **SAVE PNG** – exports the map with all placed resources drawn on it.
- **SAVE .DAT / LOAD .DAT** – the save dialog suggests `<map filename>.dat`.

### .dat format

Plain text, one resource per line:

```
resource_name ; X:Y
```

Example:

```
soldier ; 120:40
tank ; 300:210
helicopter ; 50:500
```

The coordinate is the top-left corner of the resource icon in map pixels.
Blank lines and lines starting with `#` or `//` are ignored when loading.

## Project folder (Chrome / Edge)

- **IMPORT PNG** and **LOAD .DAT** open the project folder's mission list. The first time,
  Chrome asks for a folder; it becomes the project folder and is remembered.
- A map and a mission with the same name (`Mission (01).png` + `Mission (01).dat`) are one row.
  Click a row to open it, or tick several and **Open selected**: each map comes with its .dat.
  **‹ ›** steps through the opened missions.
- The header shows the project folder, the open .dat and when it was last autosaved.
  Browsers tell pages only the folder's name, not its full path.
- **Autosave**: a .dat opened from the project folder is saved back a moment after every change.
- **Other file…** still opens files from anywhere; several maps picked there also get their
  .dat files from the project folder.
- Run `StartEditor.bat` to start the editor; it opens in Chrome (Firefox can't use folders).

## Tech

TanStack Start (React 19, Vite, Tailwind CSS 4), deployed on Netlify. Everything runs in the browser — no server or database is used.

## Running locally

```bash
pnpm install
pnpm dev          # http://localhost:3000
# or with Netlify emulation
netlify dev
```

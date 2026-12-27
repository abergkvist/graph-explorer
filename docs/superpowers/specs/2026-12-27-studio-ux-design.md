# Studio UX design

How the studio looks and behaves, for Tasks 8–10 of `docs/superpowers/plans/2026-12-27-phase2-studio.md` and the review in Task 11. The bar is a graph client that is clearly better to work in than Memgraph Lab and ArcadeDB Studio.

## Point of view

- **A quiet tool, with one loud signal.** The chrome stays monochrome, as `ui-core` already does ("Colour is reserved for the graph"). The one thing allowed to shout is write mode: a red frame round the app, a red Run button and a red badge. Errors use `--destructive` too, but only as text and an icon in the place they happened, never as a frame, a badge or a button.
- **Everything follows the active tab.** Each query tab has its own connection. The connection switcher, the schema, the history, the write-mode frame and the Run button all show the active tab's connection. Switching tabs can switch all of them, and that is the point: what you see is what the next ⌘↵ will hit.
- **Clicks never destroy a draft.** Clicking a label, a history entry or a saved query opens a new tab. Replacing the current draft takes a modifier (Alt-click).
- **What the others lack, and we have:** several results kept per tab and shown side by side, run selection, a connection palette that also jumps between tabs, write mode opt-in per connection, and passwords that never reach the browser.

## 1. Layout

### 1440×900, sidebar open, read connection, results in tabs

```
┌──────────────────────────────────────────────────────────────────────────────────────────────┐
│ Graph Explorer   [◉ Example: trains  relatedb  Read-only ▾]  [✎]                      [⌨] [ ] │ top bar, h-11
├───────────────────┬──────────────────────────────────────────────────────────────────────────┤
│ [Schema|Hist|Saved]│ [Query 1 ×] [Stations ×] [✎ Fix lines ×]  [+]                          │ query tabs, h-9
│ ───────────────── │ ┌──────────────────────────────────────────────────────────────────────┐ │
│ Station    12 408 │ │ 1  MATCH (s:Station)-[:NEXT]->(t)                                      │ │
│   name   String ◆ │ │ 2  RETURN s, t LIMIT 25                                                │ │ editor
│   lat    Float    │ │                                                                        │ │ 35 % (min 15 %)
│  -[:NEXT]->Station│ └──────────────────────────────────────────────────────────────────────┘ │
│          ×18 112  │                                              [Save]  [Run ⌘↵]              │
│ Line          212 │ ═════════════════════════ drag ══════════════════════════════════════════ │ resizable handle
│ Operator       31 │ [Tabs|Side by side]  [14:02 MATCH (s:Station)… ×] [14:05 MATCH (l:Line)… ×] │ result strip, h-9
│                   │ ┌──────────────────────────────────────────────────────────────────────┐ │
│                   │ │ [Graph|Table]  25 nodes, 24 relationships                              │ │ ResultView
│                   │ │ [Search nodes] (●Station) (■Line)                         [Force ▾]    │ │ (unchanged)
│                   │ │                                                                        │ │
│                   │ │                 graph canvas                                           │ │ results
│ [↻ Refresh]       │ │                                                                        │ │ 65 %
└───────────────────┴─┴──────────────────────────────────────────────────────────────────────┴─┘
   sidebar 16rem
```

`[✎]` edits the connection, `[⌨]` opens the shortcut list, `[ ]` is the empty slot for phase 3. `◆` marks a unique or indexed property (tooltip: "Unique" / "Indexed").

### 1024×700, sidebar collapsed to its icon rail, write connection, side by side

```
┏━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━┓ 2px --destructive
┃ Graph Explorer  [◉ Local Neo4j  neo4j  Write mode ▾] [✎]                   [⌨] [ ] ┃
┠────┬───────────────────────────────────────────────────────────────────────────────────┨
┃ ⛁  │ [✎ Query 1 ×] [✎ Fix lines ×] [+]                                                  ┃
┃ ⟲  │ Write mode: queries can change and delete data                                    ┃ text-destructive, h-7
┃ ☆  │ ┌───────────────────────────────────────────────────────────────────────────────┐ ┃
┃    │ │ 1  MATCH (l:Line {name: $name}) SET l.active = false                          │ ┃
┃    │ └───────────────────────────────────────────────────────────────────────────────┘ ┃
┃    │                                                   [Save] [Run ⌘↵] ← destructive  ┃
┃    │ ════════════════════════════════════════════════════════════════════════════════ ┃
┃    │ [Tabs|Side by side]                                                               ┃
┃    │ ┌─ 14:02 Local Neo4j ───────────┬─ 14:05 Local Neo4j ───────────┬─ 14:06 … ──▶   ┃ columns min 360px,
┃    │ │ MATCH (l:Line) RETURN l    [×]│ MATCH (l:Line {acti…    [×]│               ┃ scroll sideways
┃    │ │ 212 nodes, 0 relationships   │ Write committed: properties…│               ┃
┃    │ │       graph                  │      graph                  │               ┃
┗━━━━┷━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━┛
 rail 3rem: Schema / History / Saved icons; a click opens the sidebar on that panel
```

### Sizes and what is kept

| Part | Built with | Default | Min | Collapse | Kept across reloads |
|---|---|---|---|---|---|
| Sidebar | `sidebar`, `collapsible="icon"` | 16rem open | (fixed width) | ⌘B or the rail button; starts collapsed below 1280px wide, unless the user chose before | shadcn's `sidebar_state` cookie |
| Sidebar panel (Schema/History/Saved) | `tabs` | Schema | | | `localStorage` `studio.sidebarTab` |
| Editor / results split | `resizable`, vertical | 35 % / 65 % | editor 15 %, results 30 % | no | `autoSaveId="studio.split"` |
| Side-by-side columns | CSS grid, `grid-auto-columns: minmax(360px, 1fr)`, `overflow-x-auto` | equal | 360px | close a result | layout in `studio.resultLayout` |
| Query tabs and drafts | `studio.tabs` (Task 9) | | | | yes |
| Welcome banner dismissed | `studio.welcomeDismissed` | | | | yes |
| Results, graph camera, selection | React state | | | | **no**: a reload starts with empty results |

Phase 3's assistant panel goes in a third horizontal `resizable` panel to the right of the main area, opened from the top bar's empty right-hand slot.

## 2. shadcn component map

Already in `ui-core`: `badge`, `button`, `input`, `select`, `tabs`.

| View | Components |
|---|---|
| App shell | `sidebar` (rail and open), `resizable`, `sonner` (one `Toaster`), `tooltip` (one `TooltipProvider`) |
| Top bar | `button`, `badge`, `tooltip` + `kbd` |
| Connection switcher / Alt-K palette | `popover` + `command` (groups: Connections, Open tabs, Actions), `badge`, `kbd` |
| Connection form | `dialog`, `field` (label, description, error), `input`, `select` (kind, dialect), `checkbox`, `alert-dialog` (delete) |
| Password prompt | `dialog`, `field`, `input`, `checkbox`, `alert` (failed retry) |
| Schema browser | `scroll-area`, `skeleton` (loading), `empty` (no labels), `alert` (unreachable), `tooltip` (marks), `button` |
| Query tabs | `tabs` (`TabsTrigger` per tab, the close `button` as its sibling, not inside it), `tooltip` |
| Query tab | `CodeEditor`, `button` (Run with `spinner`, Save), `popover` + `input` (save name), `alert` (query error), `tooltip` + `kbd` |
| Results | `toggle-group` (Tabs / Side by side), `tabs` (result strip), `ResultView`, `empty` (no results yet), `tooltip` |
| History / Saved | `input` (filter), `scroll-area`, `empty`, `alert-dialog` (clear history), `sonner` (saved, deleted + Undo), `tooltip` |
| Shortcut list | `dialog`, `kbd` |

**Add with the CLI** (in `packages/ui-core`): `pnpm dlx shadcn@latest add sidebar resizable command popover dialog alert-dialog tooltip kbd scroll-area checkbox field alert sonner empty skeleton spinner toggle-group`. The generated `sonner.tsx` reads the theme from `next-themes`; replace that with a `theme` prop, as the studio owns the theme. Do not add `next-themes`.

## 3. Flows

### First start: from the example to one's own database

1. The studio opens on the seeded connection **Example: trains** (Relate, read-only). One tab, "Query 1", with the draft `MATCH (n) RETURN n LIMIT 25`. The sidebar shows its schema.
2. Above the editor, the welcome banner (`alert`, default variant): **"This is an example graph of trains, stored with the studio."** / **"Click a label to see its nodes, or add your own database."** Buttons: **New connection**, **Dismiss**.
3. The results area shows the empty state "Run a query" (see States). ⌘↵ runs the draft. Clicking a label in Schema opens a new tab with `MATCH (n:Station) RETURN n LIMIT 25` and runs it at once; a relationship type does the same with `MATCH p=()-[:NEXT]->() RETURN p LIMIT 25`.
4. **New connection** (banner, or the palette's "New connection…") opens the form. The user fills in name, URI, user and password, leaves "Allow writes" off, and clicks **Add connection**.
5. The dialog closes. The active tab moves to the new connection, and the sidebar loads its schema (skeleton, then labels). If it fails, the sidebar shows "Can't reach …" with **Edit connection**, so a typo is fixed in two clicks. Toast: **"Added Local Neo4j"**.
6. The banner goes away for good once the user has added a connection or dismissed it.

### Writing and running a query, with run selection

1. Alt+N opens a tab on the active connection, with focus in its editor. Completion offers labels, types and properties.
2. ⌘↵ runs the whole draft. The Run button turns into **"Running…"** with a `spinner` and is disabled; earlier results stay visible.
3. The result appears first in the strip and is shown. In side-by-side layout it becomes the rightmost column, scrolled into view.
4. Select a line and press ⇧⌘↵: only the selection runs. With nothing selected, ⇧⌘↵ runs the whole draft, like ⌘↵.
5. A failure shows under the editor (see "A query error"). Focus stays in the editor, so the user fixes it and runs again.

### Comparing two results

1. Run query A, edit it, run query B: the tab holds both (up to 4; the fifth drops the oldest).
2. Choose **Side by side** in the toggle. Each result gets a column with its own header: the time, the connection, the first line of its query (full query in a tooltip), the counts, and ×.
3. Every column has its own graph, table, search and layout, so the counts read side by side.
4. Across databases: in the same tab, choose another connection in the switcher and run the same draft. Its column says the other connection's name. Result titles show the connection whenever a tab's results come from more than one.
5. × closes a column. **Tabs** goes back to one result at a time.

### Finding and reusing an earlier query

1. Open **History** (sidebar, or the rail's history icon). It lists the active connection's runs, newest first: the time and the first line of the query. Failed runs carry a red `CircleAlert` with the error in a tooltip.
2. Type in **Filter history**: the list narrows to queries that contain the text.
3. Click an entry: it opens in a new tab and focus goes to its editor. Alt-click puts it into the active tab's draft instead.
4. To keep a query: **Save** in the tab opens a small popover, "Name" (default: the tab's title), Enter saves. Toast: **"Saved “Stations by line”"**.
5. **Saved** lists the active connection's queries first, then the others under "Other connections", each with its connection's name. Click opens it in a new tab on its own connection (or the active one, if that connection is gone).

## 4. States

| State | Where | Component | Wording |
|---|---|---|---|
| First start | above the editor | `alert` | Title "This is an example graph of trains, stored with the studio." Description "Click a label to see its nodes, or add your own database." Buttons "New connection", "Dismiss" |
| No connections (all deleted) | main area, sidebar and tabs hidden | `empty` | Title "No connections" · Description "Add a database to start querying." · Button "New connection" |
| No results yet in a tab | results area | `empty` | Title "Run a query" · Description "Write Cypher above and press `⌘↵`, or click a label in Schema." (`kbd`) |
| Unreachable database | sidebar, Schema panel | `alert` destructive | Title "Can't reach Local Neo4j" · Description: the driver's message, verbatim · Buttons "Retry", "Edit connection" |
| Password asked for | modal | `dialog` | Title "Password for Local Neo4j" · Description "neo4j at bolt://127.0.0.1:7687. Kept until the studio stops, unless you remember it." · Field "Password" · Checkbox "Remember in keychain" · Buttons "Cancel", "Connect" · A failed retry shows its message in an `alert` inside the dialog, which stays open |
| Empty schema | Schema panel | `empty` | Title "No labels yet" · Description "This database has no nodes." |
| Loading the schema | Schema panel | `skeleton` | six rows, no text |
| Loading a query | Run button | `button` + `spinner` | "Running…" |
| A query error | under the editor | `alert` destructive, `role="alert"` | The server's message, verbatim, e.g. "This connection is read-only and the query writes (CREATE). It was not sent to the database." |
| No rows | result | `ResultView` (`Message`) | "No results" (as now) |
| A cut result | result | `ResultView` strip | `cutNote`, as now, e.g. "Large result: 1,000 of 4,210 rows loaded" |
| Write mode | everywhere, see §5 | | "Write mode" · "Write mode: queries can change and delete data" |
| A committed write | result | `ResultView` strip | `writeNote`, as now, e.g. "Write committed: nodesCreated 1, propertiesSet 2" |
| Empty history / saved | panel | `empty` | "No queries run on Local Neo4j yet" / "No saved queries" + "Save a query from its tab to find it here." |
| Filter matches nothing | panel | plain text | "Nothing matches “abc”" |
| Clear history | modal | `alert-dialog` | "Clear the history of Local Neo4j?" · "This removes 37 queries." · "Clear history" / "Cancel" |
| Delete a connection | modal | `alert-dialog` | "Delete Local Neo4j?" · "Its tabs move to Example: trains. Its saved queries stay." · "Delete" / "Cancel" |
| Saved / deleted | toast | `sonner` | "Saved “name”" · "Deleted “name”" with action "Undo" (saves it again) |

## 5. Write mode

Read mode never uses red, so red means one of two things: write mode (a frame, a badge, a button) or an error (text with an icon, where it happened).

| Where | Read-only | Write mode |
|---|---|---|
| App frame | none | 2px `--destructive` top border on the whole app, for the active tab's connection |
| Switcher trigger | `badge` outline "Read-only" | `badge` destructive "Write mode" |
| Palette entries | dialect only | `badge` destructive "Write" after the name |
| Query tab | title | `PenLine` icon in `text-destructive` before the title; tooltip "Local Neo4j, write mode" |
| Above the editor | nothing | one line, h-7, `text-destructive`, no background: "Write mode: queries can change and delete data" |
| Run button | default variant | `destructive` variant, same label "Run ⌘↵" |
| Result | as now | `writeNote` strip after a write; the column/strip title has the `PenLine` icon |
| Form | "Allow writes on this connection" off | on, with the description "Queries from the editor can create, change and delete data." Relate: no checkbox, the line "Relate stores are read-only." |

The line under the top bar from the plan is dropped: one line, next to the editor, is where the user looks before running.

## 6. Keyboard

| Keys (macOS) | Keys (Windows, Linux) | Does |
|---|---|---|
| ⌘↵ | Ctrl+Enter | Run the draft (in the editor) |
| ⇧⌘↵ | Shift+Ctrl+Enter | Run the selection, or the draft if nothing is selected |
| ⌥N | Alt+N | New tab on the active connection, focus in its editor |
| ⌥W | Alt+W | Close the active tab |
| ⌃1 … ⌃9 | Alt+1 … Alt+9 | Go to tab 1–9, focus in its editor |
| ⌥K | Alt+K | Open the palette: connections, open tabs, actions |
| ⌘B | Ctrl+B | Show or hide the sidebar (shadcn's own binding) |
| Esc | Esc | Close a popover, dialog or the palette; focus returns where it was |

**Why ⌃1–9 on macOS, not ⌥1–9:** on Swedish and German Mac layouts, Option+digit types `@ $ | [ ] { }`, which Cypher needs (`-[:T]->`, `$param`, `{name: …}`). Capturing ⌥8 would make `[` impossible to type in the editor. ⌥N/⌥W/⌥K type rare characters and stay. On Linux, Chrome keeps Alt+1–8 for its own tabs; the palette (Alt+K, then type a tab's name) is the way there.

**Discovery:** every button with a shortcut has a `tooltip` that shows it with `kbd` (Run, New tab, Close tab, switcher, sidebar). The palette's entries show theirs on the right. The top bar's `⌨` button opens the shortcut list (`dialog`, this table, for the platform in use).

**Focus order** (Tab): top bar (switcher, edit, shortcuts) → sidebar (panel tabs, filter, list) → query tabs → editor → Save, Run → result layout toggle, result strip → `ResultView` (its header, toolbar, canvas or table). In the editor, Tab accepts a completion and otherwise leaves the editor. Shortcuts to jump: ⌃/Alt+digit returns to an editor from anywhere; ⌥K reaches the switcher; after choosing in the palette, focus returns to the active editor. Opening a tab from the sidebar puts focus in its editor. The sidebar is an `aside`, the editor a `section` labelled "Query", the results a `section` labelled "Results", so screen readers can jump by landmark.

## 7. Density and type

No new tokens and no new colours: `--destructive` is the only accent, as above. Fonts are `ui-core`'s system sans and `ui-monospace`.

| Part | Size |
|---|---|
| Chrome text (top bar, tabs, buttons) | `text-sm` (14px), buttons `size="sm"` (h-8) |
| Top bar | h-11, as `ResultView`'s header (`min-h-11`), so the two read as one system |
| Query tabs / result strip | h-9, `text-sm`, titles truncate at 16rem with a tooltip |
| Sidebar rows | shadcn `SidebarMenuButton size="sm"` (h-7), `text-sm`; counts and types `text-xs text-muted-foreground tabular-nums`, right-aligned |
| Editor | 13px mono, line height 1.5, line numbers on: the studio's `styles.css` sets `.studio-editor .cm-editor { font-size: 13px }`, so the MCP view keeps 12px |
| Table | `DataTable` as now (`text-sm`, `px-3 py-2`) |
| Notes and errors | `text-xs`, as in `ResultView` and `QueryPanel` |
| Radius | `--radius` (0.5rem) for dialogs and popovers; tabs and strips square to their edges |

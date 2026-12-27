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
| App frame | none | 2px `--destructive` frame round the whole app, for the active tab's connection |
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

## 8. Phase 3: assistant

How the assistant and the drawer look and behave, for Tasks 6–8 of `docs/superpowers/plans/2026-12-27-phase3-studio-ai.md` and the review in its Task 9. It starts from the wireframe the user saw on 2026-12-27, with one change the user made: the left sidebar becomes a drawer. Points the user has not yet confirmed are marked **(to confirm)**.

The assistant follows §"Point of view": it is quiet, it follows the active tab, and it never destroys a draft. It also never runs anything in the user's editor. Its queries reach a tab only when the user clicks.

### 8.1 Layout

The drawer replaces §1's icon rail. It is shadcn `Sidebar` with `collapsible="offcanvas"`: open, it is 16rem as before; closed, it is gone, with no rail. It pushes the main area; it does not cover it. The assistant is a panel to the right of the main area, in a horizontal `resizable` group of two panels, `main` and `assistant`. The drawer stays outside that group, as shadcn's `Sidebar` does.

#### 1440×900, drawer open, read connection, assistant open

```
┌──────────────────────────────────────────────────────────────────────────────────────────────┐
│ [▤] Graph Explorer  [◉ Example: trains  relatedb  Read-only ▾] [✎]       [⌨] [✦ Assistant]  │ top bar, h-11
├───────────────────┬───────────────────────────────────────────┬──────────────────────────────┤
│ [Schema|Hist|Saved]│ [Query 1 ×] [Stations ×] [+]             │ Assistant · claude-sonnet-…  │ panel header, h-9
│ ───────────────── │ ┌───────────────────────────────────────┐ │          [New chat] [⚙] [×]  │
│ Station    12 408 │ │ 1  MATCH (s:Station)-[:NEXT]->(t)      │ │ ──────────────────────────── │
│   name   String ◆ │ │ 2  RETURN s, t LIMIT 25                │ │      Which stations have the │ person: Bubble, end
│   lat    Float    │ └───────────────────────────────────────┘ │      most connections?       │
│ Line          212 │                 [Plan] [Save] [Run ⌘↵]    │ ▸ Read the schema · 3 labels │ Tool, collapsed
│ Operator       31 │ ════════════════ drag ════════════════════ │ ▸ Query failed: MATCH (s:St… │ Tool, error icon
│                   │ [Tabs|Side by side] [14:02 MATCH (s… ×]   │ ▸ Queried: MATCH (s:Station… │
│                   │ ┌───────────────────────────────────────┐ │   · 10 rows                  │
│                   │ │ [Graph|Table] 25 nodes, 24 rel…       │ │ Odenplan and T-Centralen     │ Message, Markdown
│                   │ │                                       │ │ have the most …              │
│                   │ │        graph (●Odenplan selected)     │ │ ┌ Suggested query ────[⧉] ┐  │ Code Block
│                   │ │                                       │ │ │ MATCH (s:Station)-[r]-() │  │
│                   │ │                                       │ │ │ RETURN s, count(r) …     │  │
│                   │ │                                       │ │ └──────────────────────────┘  │
│                   │ │                                       │ │ 10 rows, 0 relationships     │ summary, text-xs
│                   │ │                                       │ │ [Open in new tab] [Replace draft]│
│                   │ │                                       │ │ ──────────────────────────── │
│                   │ │                                       │ │ [Query 1 ×] [● Odenplan ×]   │ context chips
│                   │ │                                       │ │ ┌──────────────────────────┐ │
│                   │ │                                       │ │ │ Ask about this graph…    │ │ Prompt Input
│ [↻ Refresh]       │ └───────────────────────────────────────┘ │ └ 3 of 20 tool calls  [■] ┘ │ streaming: Stop
└───────────────────┴───────────────────────────────────────────┴──────────────────────────────┘
   drawer 16rem        main, the rest (min 40 %)                     assistant 28 %, ≈ 331px
```

`[▤]` is the drawer toggle (lucide `PanelLeft`, tooltip "Show or hide the sidebar ⌘B"). `[✦ Assistant]` sits in phase 2's empty right-hand slot (lucide `Sparkles`, tooltip "Assistant ⌥I"); it is pressed (`aria-pressed`) while the panel is open. `[Plan]` is "Explain the plan" (§8.3, flow 3).

#### 1024×700, drawer closed, write connection, assistant open

```
┏━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━┓ 2px --destructive, the app's
┃ [▤] Graph Explorer [◉ Local Neo4j  neo4j  Write mode ▾] [✎]        [⌨] [✦ Assistant] ┃
┠───────────────────────────────────────────────────┬───────────────────────────────────┨
┃ [✎ Query 1 ×] [✎ Fix lines ×] [+]                  │ Assistant · llama3.1   [New chat][⚙][×]┃
┃ Write mode: queries can change and delete data     │ The assistant only reads. It      ┃ text-xs muted, not red
┃ ┌───────────────────────────────────────────────┐  │ suggests changes; you run them.   ┃
┃ │ 1  MATCH (l:Line {name: $name})               │  │ ─────────────────────────────────  ┃
┃ └───────────────────────────────────────────────┘  │        Close the line "Röda".     ┃
┃ ┃ This connection … (query error)  [Explain]    │  │ ▸ Queried: MATCH (l:Line … · 1 row┃
┃                          [Plan] [Save] [Run ⌘↵]    │ ┌ Suggested query ─────────[⧉] ┐ ┃
┃ ═══════════════════════════════════════════════════│ │ MATCH (l:Line {name: "Röda"})│ ┃
┃ [Tabs|Side by side]                                │ │ SET l.active = false         │ ┃
┃ ┌───────────────────────────────────────────────┐  │ └──────────────────────────────┘ ┃
┃ │ graph                                         │  │ ⚠ Not run: this query changes    ┃ text-xs, TriangleAlert
┃ │                                               │  │ data. Open it in a tab to run it.┃
┃ │                                               │  │ [Open in new tab]                ┃ no Replace draft
┃ └───────────────────────────────────────────────┘  │ [Query 1 ×]                       ┃
┃                                                    │ [Ask about this graph…      ] [↵]┃
┗━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━┷━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━┛
   main ≈ 704px                                          assistant at its min, 320px
```

#### Sizes and what is kept

| Part | Built with | Default | Min / max | Toggle | Kept across reloads |
|---|---|---|---|---|---|
| Drawer | `sidebar`, `collapsible="offcanvas"` | 16rem open | (fixed width) | ⌘B / Ctrl+B, `[▤]` | shadcn's `sidebar_state` cookie, as in phase 2 |
| Drawer at start | `sidebarStartsOpen()` | open from 1280px wide, unless the user chose before | | | |
| Drawer and assistant together | | Opening the assistant in a window under 1280px wide closes the drawer **(to confirm)**. ⌘B opens it again, and the main area gets narrower. | | | |
| Main / assistant split | `resizable`, horizontal, `useDefaultLayout({ id: "studio.assistant" })` | assistant 28 % | assistant min `320px` **(to confirm: the brief said 20 %, which is 205px at 1024)**, max 45 %; main min 40 % | ⌥I / Alt+I, `[✦ Assistant]`, the panel's `[×]` | the split: `studio.assistant`; open or closed: `localStorage` `studio.assistantOpen` |
| Chat thread | React state, one per connection | | | | **no**, see §8.6 |

Closing the panel unmounts it, so the main area takes the full width. A chat that is streaming keeps streaming while the panel is closed **(to confirm)**: the chat lives above the panel, in `App`. Esc inside the panel does not close it; it closes a popover inside it, as everywhere.

#### Keyboard additions to §6

| Keys (macOS) | Keys (Windows, Linux) | Does |
|---|---|---|
| ⌥I | Alt+I | Open the assistant with focus in its prompt; close it if focus is already in it |
| ⌘B | Ctrl+B | Show or hide the drawer (unchanged binding; it is no longer a rail) |
| ↵ | Enter | In the prompt: send. ⇧↵ adds a line |

⌥I matches on `event.code`, like the other Alt shortcuts, and works in the editor too. It must not take a character Cypher needs, the reason §6 moved tab switching to ⌃1–9. On a US Mac layout ⌥I is the circumflex dead key, so it costs `^` (Cypher's power operator, rarely typed) **(to confirm that ⌥I types nothing Cypher needs on a Swedish layout)**. Focus order gains the panel after the results: header buttons → thread → chips → prompt → Stop/Send. The panel is an `aside` labelled "Assistant".

### 8.2 AI Elements and shadcn map

AI Elements are the "base" patterns at https://ui.shadcn.com/docs/ai-elements. Each is copied from its page's `.md` into `packages/ui-core/src/components/ai/`, with only its imports changed. Some are built on shadcn components that the CLI adds to `src/components/ui/`.

| What | AI Elements pattern | Notes |
|---|---|---|
| The thread | **Chat** | Built on Message Scroller: keeps the reader's place while a reply streams. Its demo header ("New Thread") and its "+" menu (photos, research, web search) are left out. |
| One turn | **Message** | The person's text is a `Bubble` (`align="end"`). The reply is Markdown through Streamdown, with fenced code routed to Code Block. Of the footer actions, keep **Copy** only; drop Good/Bad response, Retry and Edit. |
| The input | **Prompt Input** | Without attachments, and without its model and effort menus (the model is in the settings). Its send button becomes **Stop** while streaming; the pattern has no stop state, so Task 7 swaps the button with an `InputGroupButton`, as Chat's code does. |
| A tool call | **Tool** | One per `get_schema`, `query_cypher` and `explain_query` call, collapsed. Open, it shows the input (the Cypher, as Code Block) and the output (JSON, as Code Block, cut to its first 50 lines). Titles in §8.4. |
| The suggested query | Code Block (shadcn component) | `suggest_query` is not a Tool row: it renders as a Code Block with the title "Suggested query", the copy button, and our buttons under it. |
| Queries in replies | Code Block | Through Streamdown. Cypher is added to the highlighter's language list; if Shiki's Cypher grammar costs too much, it renders as plain text **(to confirm in Task 6 from the size)**. |
| The empty state | **Suggestion** | A row of one-click prompts above the Prompt Input (§8.4, "Empty"). |
| Errors | `alert` (shadcn, already in `ui-core`) | Not Stack Trace: our errors are messages with no frames, and Stack Trace is built to show frames. A failed tool call is shown by Tool's own error state. |
| Waiting | Shimmer, Spinner | Shimmer on "Thinking…" before the first token; `spinner` exists already. |

**Not used:** Model Selector. It is a prompt field with a fixed model list and an effort menu, and it takes no free text. The settings need a list from the provider plus free text, so the model field is a combobox from `popover` + `command`, which `ui-core` already has (§8.8). Also not used: Chain of Thought, Checkpoint, Confirmation (the agent asks for no approval: it cannot write), Context, File Tree, Inline Citation, Plan, Queue, Reasoning, Sources, Subagent, Task, Terminal, Test Results.

**Add with the CLI** (in `packages/ui-core`): `pnpm dlx shadcn@latest add message-scroller message bubble input-group trace code-block collapsible`, plus whatever each copied pattern's page lists that is not there yet. Already there: `alert`, `badge`, `button`, `command`, `dialog`, `empty`, `field`, `input`, `popover`, `select`, `sidebar`, `spinner`, `tooltip`, `checkbox`.

**New packages,** expected from the pattern pages: `streamdown` (Markdown), `shiki` (Code Block), `motion` (Chat). Task 6 records each one and the studio HTML's growth. If Streamdown pulls in Mermaid or KaTeX, leave those plugins out.

### 8.3 Flows

#### 1. Ask a question, see the steps, open the suggested query

1. ⌥I, or `[✦ Assistant]`. The panel opens with focus in the prompt. The chips show the active tab's draft and, if one is selected, the graph node.
2. The user types "Which stations have the most connections?" and presses ↵. The question appears as a bubble. Under it, "Thinking…" shimmers until the first part arrives.
3. Each tool call appears as a Tool row as it starts ("Reading the schema"), and turns into its done or failed title when it ends. Rows are collapsed; a click opens one. The counter in the prompt reads "3 of 20 tool calls".
4. A failed query stays in the list with its error icon, and the next row is the model's next attempt. There is no "⟳ fixed" mark: the app cannot tell which later query fixes which.
5. The reply streams as Markdown. The suggested query appears as its own block, with the summary the server computed ("10 rows, …", the `summary` of `suggest_query`'s output) and two buttons:
   - **Open in new tab** opens a tab on the chat's connection with `answer_query` as the draft, the title "Assistant", and runs it at once, as a label click in Schema does **(to confirm: phase 2's history opens without running)**. Focus goes to the new tab's editor.
   - **Replace draft** puts `answer_query` into the active tab's draft, without running it. It is there only when the active tab is on the chat's connection.
   - `context_query` is not opened, as history does today. If the suggestion has `params`, a note under the block says "Uses parameters, which tabs do not keep yet. Put the values in the query before you run it." **(to confirm)**
6. The panel stays open. A follow-up question goes on the same thread.

#### 2. "Explain the error" from a failed query

1. A query fails. The error `alert` under the editor gains a button at its end: **Explain** (tooltip "Ask the assistant why this failed").
2. A click opens the panel if it is closed, and sends at once: **"Why did this query fail, and how do I fix it?"**, with its own context: the tab's draft and the error. The chips the user removed do not matter for it.
3. The answer usually ends with a suggested query. **Replace draft** is the natural next click here; it does not run.

#### 3. "Explain the plan" from the editor

1. The editor's action row gains **Plan**, before Save (lucide `ListTree`, tooltip "Ask the assistant to explain the plan"). It is hidden when the dialect shows no plans (Relate, and so the example connection), and disabled while the draft is empty.
2. A click opens the panel and sends **"Explain the plan of this query and how to make it faster."** with the draft as context (the editor selection instead, if there is one).
3. On Memgraph the prompt adds **"Use EXPLAIN: Memgraph cannot PROFILE inside a transaction."** Otherwise PROFILE fails there, and the model spends a tool call to find that out. On Neo4j and ArcadeDB the model chooses; PROFILE runs the query, and the write guard still refuses a query that writes.
4. The plan arrives as an `explain_query` Tool row; open, it shows the plan text in a Code Block. The reply explains it.

#### 4. Use the selection as context

1. Select a node in the graph: the chip `[● Odenplan ×]` appears (the label's colour dot, then the caption, or the first label and the id).
2. Select text in the editor: the chip `[Selection · 2 lines ×]` appears. With no selection it goes away.
3. Ask "What is connected to this?". Both chips go with the question.
4. × removes a chip for the next question only. After the question is sent, the chips follow the active tab again.

#### 5. First use with no AI set up

1. The user opens the panel. `GET /api/ai` has no `settings`, so the panel shows the "Not set up" state (§8.4) instead of the Suggestions. The prompt is there, so the user can see what it is for, but Send opens the settings instead.
2. **AI settings** opens the dialog (§8.8). The user picks Claude, pastes a key, picks a model from the list and saves.
3. The dialog closes, and the panel shows the empty state with its Suggestions. If the user had typed a question, it is still in the prompt.
4. If the server still answers `409 AI_NOT_CONFIGURED` later (a key forgotten, Ollama stopped), the panel shows that state with the server's message, verbatim.

#### 6. Switch the connection while a chat is open

1. The chat belongs to the active tab's connection, like the schema. Switching to a tab on another connection, or choosing another connection in the switcher, switches the thread to that connection's chat: empty, or as the user left it.
2. A chat that is streaming when the user switches goes on streaming into its own thread. Coming back shows it **(to confirm)**.
3. The panel header shows nothing about the connection; the top bar already does. A suggested query always opens on the connection of the chat it came from.
4. A connection that is deleted takes its chat with it.

### 8.4 States

| State | Where | Component | Wording |
|---|---|---|---|
| Empty | thread | `empty` + Suggestion | Title "Ask about Example: trains" · Description "The assistant reads the schema and runs read-only queries. It hands you the query it used." · Suggestions "What is in this graph?", "Which nodes have the most relationships?", "Explain the query in my editor" |
| Not set up (no `settings`) | thread | `empty` | Title "Set up the assistant" · Description "Choose Claude, ChatGPT or a local Ollama model, and add a key." · Button "AI settings" |
| `AI_NOT_CONFIGURED` (409) | above the prompt | `alert` destructive | The server's message, verbatim, e.g. "No Anthropic key is set. Add one in the AI settings or set ANTHROPIC_API_KEY." or "Choose a provider and a model in the AI settings." · Button "AI settings" |
| Ollama not running | above the prompt | `alert` destructive | "Ollama is not reachable at http://localhost:11434. Start it or change the URL in the AI settings." (an `AI_NOT_CONFIGURED`) · Buttons "Retry", "AI settings" |
| Password asked for | modal | the existing password prompt | `PASSWORD_REQUIRED` from `/api/chat` opens it, as other calls do; after Connect, the question is sent again |
| Thinking | thread, after the question | Shimmer | "Thinking…" |
| Streaming | prompt | Prompt Input | The send button is **Stop** (lucide `Square`, tooltip "Stop"). The counter reads "3 of 20 tool calls". The prompt stays editable; ↵ does nothing until the answer ends |
| Stopped by the user | end of the reply | plain text, `text-xs text-muted-foreground` | "Stopped." What streamed so far stays. A Tool row that was running shows "Failed to run …" with Tool's own error state; that is what the pattern does |
| Stopped by the cap | end of the reply | Markdown, from the server | "I stopped after 20 tool calls. Ask again to continue." The counter reads "20 of 20 tool calls" |
| A refused key | above the prompt | `alert` destructive | "The Anthropic key was refused." / "The OpenAI key was refused." · Button "AI settings" |
| A model without tools | in the settings, under the model | `field` description, `text-destructive` with `TriangleAlert` | "This model cannot call tools, so it cannot query the graph." The model can still be saved. In the chat the provider's own error shows, as a provider error |
| A provider error | above the prompt | `alert` destructive | The streamed error text, verbatim (the server masks the key) · Button "Retry" sends the last question again |
| A failed tool call | in the thread | Tool, error state | Title from the table below; open, the database's message |
| A suggested read | in the thread | Code Block | Title "Suggested query" · the `summary` under it · "Open in new tab", "Replace draft" |
| No suggestion, a query ran | in the thread, below a finished answer | Code Block | Title "Last query the assistant ran" · "Open in new tab" (runs it), "Replace draft". Shown only when the answer has no suggested query and a `query_cypher` call worked; the last one that worked. Nothing runs again in the panel |
| A suggested write | in the thread | Code Block | Title "Suggested change" · `TriangleAlert` + "Not run: this query changes data. Open it in a tab to run it." · "Open in new tab" only, which opens without running, whatever the connection. On a read connection the note adds "This connection is read-only, so it will be refused until you allow writes." |
| A suggested query that reaches outside the database | in the thread | Code Block | `LOAD CSV`, `apoc.load.*` and the like, which the assistant does not run (its `summary` is the server's "Not run: this query reaches outside the database…", with `writes: true`). Title "Suggested query" · `TriangleAlert` + "Not run: this query reaches outside the database. Open it in a tab to run it." · "Open in new tab" only, which opens without running. The editor runs it as any query |
| Write connection | under the panel header | plain text, `text-xs text-muted-foreground` | "The assistant only reads. It suggests changes; you run them." |

**Tool row titles.** The pattern's titles are "Running …", "Ran …" and "Failed to run …"; the app fills in what. `<query>` is the query's first line, cut at 40 characters with "…". A tool output of the form `{ error }` is a failure, even though it arrives as an ordinary output: the server reports database errors that way, so the model can fix the query.

| Tool | Running | Done | Failed |
|---|---|---|---|
| `get_schema` | "Reading the schema" | "Read the schema · 12 labels" | "Could not read the schema" |
| `query_cypher` | "Querying: `<query>`" | "Queried: `<query>` · 10 rows" (rows of `table`, else nodes) | "Query failed: `<query>`" |
| `explain_query` | "Planning: `<query>`" | "Plan: `<query>`" | "Plan failed: `<query>`" |

### 8.5 Context chips

| Chip | Field of `ChatContext` | Attached by default | Label |
|---|---|---|---|
| The active tab's draft | `draft` | yes, when the draft is not empty | the tab's title, e.g. "Query 1" (lucide `FileCode`) |
| The editor selection | `selection` | yes, while there is one | "Selection · 2 lines" |
| The selected node | `node` | yes, while a node is selected in the active tab's shown result | "● Odenplan" |
| The last error | `error` | yes, while the error shows under the editor **(to confirm: the brief listed only the draft and the node)** | "Error" (lucide `CircleAlert`) |

- Chips sit above the prompt, in one wrapping row, as `badge` outline with an × button (`aria-label` "Remove Query 1 from the context").
- × removes a chip for the next question. After sending, the chips follow the active tab again.
- The context goes with each question and is read only by that question. Earlier answers keep the context they had.
- "Explain" (flow 2) and "Plan" (flow 3) send their own context and ignore the chips.
- A selected relationship gives no chip in phase 3: `ChatContext` has no field for it.

### 8.6 The chat's lifetime (to confirm)

- One chat per connection, held in the browser's memory in `App` for as long as the page is open. The `useChat` `id` comes from a `Map<connectionId, chat id>`.
- **New chat** in the panel header starts an empty thread for that connection. It asks nothing: the old thread is gone. A streaming answer is stopped first.
- Nothing is saved: not to `studio.json`, not to `localStorage`. A reload starts with empty chats. Suggested queries the user opened are in their tabs and in history.

### 8.7 Write mode

- On a write connection the panel shows, under its header, "The assistant only reads. It suggests changes; you run them." It is muted text, not red.
- The red frame, the badge and the red Run button stay the app's. The panel adds no red of its own, apart from errors.
- A suggested write never runs by a click: "Open in new tab" opens it without running, and the user presses Run, which is red on a write connection.

### 8.8 The settings dialog

Opened from the panel's `[⚙]`, from the "AI settings" buttons of §8.4, and from the palette ("AI settings…" under Actions). It is a `dialog` with `field`s.

```
┌ AI settings ─────────────────────────────────────────────┐
│ The assistant answers with your own key. Keys stay in    │
│ the studio server; the browser never sees them.          │
│                                                          │
│ Provider       [Claude (Anthropic)            ▾]         │
│ Model          [claude-sonnet-…               ▾]         │ combobox: list + free text
│                Models from Anthropic. You can also type │
│                a model name.                             │
│ API key        [Paste a new key                  ]       │
│                Stored in the keychain. [Forget]          │
│                ☑ Remember in keychain                    │
│                A Claude subscription is not an API key.  │
│                Create a key at console.anthropic.com/…   │
│ Tool calls per question  [20]                            │
│                The assistant stops after this many and   │
│                says so. 1–50.                            │
│                                         [Cancel] [Save]  │
└──────────────────────────────────────────────────────────┘
```

| Field | Wording | Behaviour |
|---|---|---|
| Title, description | "AI settings" · "The assistant answers with your own key. Keys stay in the studio server; the browser never sees them." | |
| Provider | label "Provider" · `select`: "Claude (Anthropic)", "ChatGPT (OpenAI API)", "Ollama (local)" | Changing it reloads the model list and clears the model if it is not in the new list |
| Model | label "Model" · description "Models from Anthropic. You can also type a model name." (OpenAI, Ollama likewise) · the combobox's empty line "No model matches. Use “<typed>”" · loading "Loading models…" | `popover` + `command`; entries show `name` if there is one, else `id`. A list that fails shows its error as the description, e.g. "The Anthropic key was refused." or "Cannot reach http://localhost:11434.", followed by "You can still type a model name." |
| Model without tools | "This model cannot call tools, so it cannot query the graph." | Shown when the chosen Ollama model has `tools: false`; no warning when it is unknown |
| Ollama address | label "Ollama address" · placeholder `http://localhost:11434` · description "Where Ollama listens. It needs no key." | Only for Ollama. The list reloads when the field loses focus |
| API key | label "API key" · placeholder "Paste a key" (none) or "Paste a new key" (one is kept) · where the key is: "Stored in the keychain." / "Kept until the studio stops." / "From ANTHROPIC_API_KEY." (or `OPENAI_API_KEY`) / "No key set." | Only for Claude and ChatGPT. Never filled from the server. **Forget** (`button` link, for keychain and session) deletes it at once: toast "Forgot the Anthropic key". An empty field on Save keeps the current key |
| Remember | "Remember in keychain" | As for passwords. If the key lands in the session anyway: toast "Could not use the keychain; the key is kept until the studio stops." |
| Subscription note | "A Claude subscription is not an API key. Create a key at console.anthropic.com/settings/keys." / "A ChatGPT subscription is not an API key. Create a key at platform.openai.com/api-keys." | The address is a link (`https://…`, opens in a new tab). Only for its provider |
| Max tool calls | label "Tool calls per question" · description "The assistant stops after this many and says so. 1–50." | `input type="number"`, default 20; outside 1–50, the field shows "Choose a number from 1 to 50." and Save is disabled |
| Buttons | "Cancel" · "Save" | Save is disabled until a model is chosen. After it, toast "AI settings saved" |

### 8.9 The ontology per connection

The connection form (both kinds) has an optional field "Ontology file", placeholder `/path/to/ontology.json`, description "A file that says what the graph's labels and relationships mean. The assistant reads it before writing Cypher." There is no file picker, because the browser cannot give a real path. An empty field is sent as absent. Save checks that the path is a file and otherwise says "No file at <path>." Only the path is stored.

With an ontology the assistant has a `get_ontology` tool, and its step list shows "Read the ontology" (failed: "Could not read the ontology"). Without one the tool does not exist.

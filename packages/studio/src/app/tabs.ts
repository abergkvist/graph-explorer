export interface QueryTab { id: string; title: string; connectionId: string; draft: string }
export interface TabsState { tabs: QueryTab[]; activeId: string }
export type TabAction =
  | { type: "open"; connectionId: string; draft?: string; title?: string }
  | { type: "close"; id: string }
  | { type: "activate"; id: string }
  | { type: "activateIndex"; index: number }
  | { type: "edit"; id: string; draft: string }
  | { type: "setConnection"; id: string; connectionId: string };

/** The draft of the first tab on a fresh start. */
export const FIRST_DRAFT = "MATCH (n) RETURN n LIMIT 25";

// The lowest "Query <n>" not in use, so closing all tabs starts again at "Query 1".
function nextTitle(tabs: QueryTab[]): string {
  const used = new Set(tabs.map((t) => t.title));
  let n = 1;
  while (used.has(`Query ${n}`)) n++;
  return `Query ${n}`;
}

function newTab(tabs: QueryTab[], connectionId: string, draft = "", title?: string): QueryTab {
  return { id: crypto.randomUUID(), title: title || nextTitle(tabs), connectionId, draft };
}

const update = (state: TabsState, id: string, change: Partial<QueryTab>): TabsState => ({
  ...state,
  tabs: state.tabs.map((t) => (t.id === id ? { ...t, ...change } : t)),
});

export function tabsReducer(state: TabsState, action: TabAction): TabsState {
  switch (action.type) {
    case "open": {
      const tab = newTab(state.tabs, action.connectionId, action.draft, action.title);
      return { tabs: [...state.tabs, tab], activeId: tab.id };
    }
    case "close": {
      const index = state.tabs.findIndex((t) => t.id === action.id);
      if (index < 0) return state;
      const tabs = state.tabs.filter((t) => t.id !== action.id);
      // There is always a tab: the last one is replaced by an empty one on the same connection.
      if (!tabs.length) {
        const tab = newTab([], state.tabs[index]!.connectionId);
        return { tabs: [tab], activeId: tab.id };
      }
      const activeId = state.activeId === action.id ? (tabs[index] ?? tabs[index - 1])!.id : state.activeId;
      return { tabs, activeId };
    }
    case "activate":
      return state.tabs.some((t) => t.id === action.id) ? { ...state, activeId: action.id } : state;
    case "activateIndex": {
      const tab = state.tabs[action.index];
      return tab ? { ...state, activeId: tab.id } : state;
    }
    case "edit":
      return update(state, action.id, { draft: action.draft });
    case "setConnection":
      return update(state, action.id, { connectionId: action.connectionId });
  }
}

const isTab = (value: unknown): value is QueryTab => {
  const t = value as QueryTab;
  return typeof t === "object" && t !== null && typeof t.id === "string" && typeof t.title === "string" && typeof t.connectionId === "string" && typeof t.draft === "string";
};

/** From localStorage "studio.tabs"; drops what cannot be read, moves tabs of deleted connections to `fallback`. */
export function restoreTabs(saved: string | null, connectionIds: string[], fallback: string): TabsState {
  let parsed: Partial<TabsState> | undefined;
  try {
    parsed = saved ? (JSON.parse(saved) as Partial<TabsState>) : undefined;
  } catch {
    parsed = undefined;
  }
  const known = new Set(connectionIds);
  const tabs = (Array.isArray(parsed?.tabs) ? parsed.tabs : [])
    .filter(isTab)
    .map(({ id, title, connectionId, draft }) => ({ id, title, draft, connectionId: known.has(connectionId) ? connectionId : fallback }));
  if (!tabs.length) {
    const tab = newTab([], fallback, FIRST_DRAFT);
    return { tabs: [tab], activeId: tab.id };
  }
  return { tabs, activeId: tabs.some((t) => t.id === parsed?.activeId) ? parsed!.activeId! : tabs[0]!.id };
}

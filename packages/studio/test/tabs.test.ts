import { describe, expect, it } from "vitest";
import { restoreTabs, tabsReducer, type TabsState } from "../src/app/tabs.ts";

const tab = (id: string, connectionId = "a") => ({ id, title: id, connectionId, draft: "" });
const three: TabsState = { tabs: [tab("1"), tab("2"), tab("3")], activeId: "2" };

describe("query tabs", () => {
  it("always keeps one tab", () => {
    const state = tabsReducer({ tabs: [tab("1", "b")], activeId: "1" }, { type: "close", id: "1" });
    expect(state.tabs).toHaveLength(1);
    expect(state.tabs[0]).toMatchObject({ connectionId: "b", draft: "", title: "Query 1" });
    expect(state.activeId).toBe(state.tabs[0]!.id);
  });

  it("activates the right neighbour when the active tab closes, else the left", () => {
    expect(tabsReducer(three, { type: "close", id: "2" }).activeId).toBe("3");
    expect(tabsReducer({ ...three, activeId: "3" }, { type: "close", id: "3" }).activeId).toBe("2");
    expect(tabsReducer(three, { type: "close", id: "1" }).activeId).toBe("2");
  });

  it("activateIndex ignores an index past the end", () => {
    expect(tabsReducer(three, { type: "activateIndex", index: 0 }).activeId).toBe("1");
    expect(tabsReducer(three, { type: "activateIndex", index: 3 })).toBe(three);
  });

  it("restoreTabs moves tabs of deleted connections to the fallback", () => {
    const saved = JSON.stringify({ tabs: [tab("1", "gone"), tab("2", "b"), { id: 3 }], activeId: "2" });
    const state = restoreTabs(saved, ["a", "b"], "a");
    expect(state.tabs.map((t) => [t.id, t.connectionId])).toEqual([["1", "a"], ["2", "b"]]);
    expect(state.activeId).toBe("2");
  });

  it("restoreTabs starts fresh from unreadable JSON", () => {
    for (const saved of ["{not json", null, '{"tabs": []}']) {
      const state = restoreTabs(saved, ["a"], "a");
      expect(state.tabs).toHaveLength(1);
      expect(state.tabs[0]).toMatchObject({ connectionId: "a", title: "Query 1" });
      expect(state.activeId).toBe(state.tabs[0]!.id);
    }
  });
});

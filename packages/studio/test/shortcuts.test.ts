import { expect, it } from "vitest";
import { shortcutFor } from "../src/app/shortcuts.ts";

it("maps keys to shortcuts by event.code, with Ctrl+digit on macOS", () => {
  const none = { altKey: false, ctrlKey: false, metaKey: false, shiftKey: false };
  const cases = [
    [{ code: "KeyN", altKey: true }, false, { type: "newTab" }],
    [{ code: "Digit3", altKey: true }, false, { type: "tab", index: 2 }],
    [{ code: "Digit3", ctrlKey: true }, true, { type: "tab", index: 2 }],
    [{ code: "Digit3", altKey: true }, true, undefined],
    [{ code: "KeyK", altKey: true }, true, { type: "switchConnection" }],
    [{ code: "KeyI", altKey: true }, true, { type: "assistant" }],
    [{ code: "KeyI", altKey: true }, false, { type: "assistant" }],
    [{ code: "KeyI", altKey: true, ctrlKey: true }, false, undefined],
    [{ code: "KeyI", altKey: true, metaKey: true }, true, undefined],
    [{ code: "KeyN", altKey: true, metaKey: true }, true, undefined],
    [{ code: "KeyN" }, false, undefined],
  ] as const;
  for (const [event, mac, expected] of cases) expect(shortcutFor({ ...none, ...event }, mac), JSON.stringify(event)).toEqual(expected);
});

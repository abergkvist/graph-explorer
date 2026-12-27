export type Shortcut = { type: "newTab" } | { type: "closeTab" } | { type: "tab"; index: number } | { type: "switchConnection" } | { type: "assistant" };
type KeyEvent = Pick<KeyboardEvent, "code" | "altKey" | "ctrlKey" | "metaKey" | "shiftKey">;

const LETTERS: Record<string, Shortcut> = { KeyN: { type: "newTab" }, KeyW: { type: "closeTab" }, KeyK: { type: "switchConnection" }, KeyI: { type: "assistant" } };

/**
 * Matches on `event.code`, as Alt changes `event.key` on macOS. Tabs are Ctrl+digit on macOS:
 * Option+digit types `@ $ | [ ] { }` on Swedish and German layouts, which Cypher needs.
 * The browser keeps ⌘T, ⌘W and Ctrl-Tab.
 */
export function shortcutFor(event: KeyEvent, mac: boolean): Shortcut | undefined {
  const letter = LETTERS[event.code];
  if (letter) return event.altKey && !event.ctrlKey && !event.metaKey ? letter : undefined;
  const digit = /^Digit([1-9])$/.exec(event.code);
  if (!digit) return undefined;
  const pressed = mac ? event.ctrlKey && !event.altKey && !event.metaKey && !event.shiftKey : event.altKey && !event.ctrlKey && !event.metaKey;
  return pressed ? { type: "tab", index: Number(digit[1]) - 1 } : undefined;
}

/** How each key reads on the platform in use, for tooltips, the palette and the shortcut list. */
export function keyLabels(mac: boolean) {
  return {
    run: mac ? "⌘↵" : "Ctrl+Enter",
    runSelection: mac ? "⇧⌘↵" : "Shift+Ctrl+Enter",
    newTab: mac ? "⌥N" : "Alt+N",
    closeTab: mac ? "⌥W" : "Alt+W",
    tab: (n: number) => (mac ? `⌃${n}` : `Alt+${n}`),
    tabs: mac ? "⌃1 … ⌃9" : "Alt+1 … Alt+9",
    switchConnection: mac ? "⌥K" : "Alt+K",
    assistant: mac ? "⌥I" : "Alt+I",
    sidebar: mac ? "⌘B" : "Ctrl+B",
    escape: "Esc",
  };
}

export const isMacPlatform = () => /Mac|iPhone|iPad/.test(navigator.userAgent);

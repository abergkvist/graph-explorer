import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, Kbd } from "@mcp-graph-explorer/ui-core";
import { isMacPlatform, keyLabels } from "../shortcuts.ts";

const keys = keyLabels(isMacPlatform());
const ROWS: [string, string][] = [
  [keys.run, "Run the draft (in the editor)"],
  [keys.runSelection, "Run the selection, or the draft if nothing is selected"],
  [keys.newTab, "New tab on the active connection, focus in its editor"],
  [keys.closeTab, "Close the active tab"],
  [keys.tabs, "Go to tab 1–9, focus in its editor"],
  [keys.switchConnection, "Open the palette: connections, open tabs, actions"],
  [keys.assistant, "Open the assistant, focus in its prompt; close it if focus is in it"],
  [keys.sidebar, "Show or hide the sidebar"],
  [keys.escape, "Close a popover, dialog or the palette"],
];

export function ShortcutList({ open, onOpenChange }: { open: boolean; onOpenChange(open: boolean): void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Keyboard shortcuts</DialogTitle>
          <DialogDescription className="sr-only">The studio's keyboard shortcuts on this platform.</DialogDescription>
        </DialogHeader>
        <table className="w-full text-sm">
          <tbody>
            {ROWS.map(([key, does]) => (
              <tr key={key} className="border-b last:border-0">
                <td className="py-2 pr-4 whitespace-nowrap">
                  <Kbd>{key}</Kbd>
                </td>
                <td className="py-2">{does}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </DialogContent>
    </Dialog>
  );
}

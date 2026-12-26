import { Component, type ReactNode } from "react";

export function Message({ text, error }: { text: string; error?: boolean }) {
  return (
    <div className="flex flex-1 items-center justify-center p-6">
      <p className={`max-w-prose text-center text-sm break-words ${error ? "text-destructive" : "text-muted-foreground"}`}>{text}</p>
    </div>
  );
}

/** React removes the whole tree on an uncaught error; show a message instead of an empty panel. */
export class Fallback extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? <Message text="This result can't be displayed" error /> : this.props.children;
  }
}

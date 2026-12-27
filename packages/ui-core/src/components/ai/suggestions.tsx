import { Button } from "../ui/button.tsx";

/** One-click prompts above the prompt field. */
export function Suggestions({ items, onPick }: { items: string[]; onPick(text: string): void }) {
  return (
    <div className="flex scroll-fade-x scrollbar-none gap-2 overflow-x-auto overscroll-x-contain">
      {items.map((item) => (
        <Button key={item} variant="outline" size="sm" className="shrink-0" onClick={() => onPick(item)}>
          {item}
        </Button>
      ))}
    </div>
  );
}

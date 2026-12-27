import * as React from "react";
import { ArrowUpIcon, SquareIcon } from "lucide-react";
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupTextarea } from "../ui/input-group.tsx";

/**
 * The prompt field: Enter sends, Shift+Enter adds a line. While `streaming`, the send button
 * becomes Stop. `footer` goes in the row beside the button (the tool call counter).
 */
export function PromptInput({
  value,
  onValueChange,
  onSubmit,
  onStop,
  streaming = false,
  disabled = false,
  placeholder,
  footer,
  textareaRef,
}: {
  value: string;
  onValueChange(value: string): void;
  onSubmit(text: string): void;
  onStop(): void;
  streaming?: boolean;
  disabled?: boolean;
  placeholder?: string;
  footer?: React.ReactNode;
  textareaRef?: React.Ref<HTMLTextAreaElement>;
}) {
  const formRef = React.useRef<HTMLFormElement>(null);
  const canSend = value.trim().length > 0 && !streaming && !disabled;
  return (
    <form
      ref={formRef}
      className="w-full"
      onSubmit={(event) => {
        event.preventDefault();
        if (canSend) onSubmit(value.trim());
      }}
    >
      <InputGroup>
        <InputGroupTextarea
          ref={textareaRef}
          value={value}
          disabled={disabled}
          placeholder={placeholder}
          aria-label="Message"
          className="min-h-14"
          onChange={(event) => onValueChange(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault();
              formRef.current?.requestSubmit();
            }
          }}
        />
        <InputGroupAddon align="block-end" className="pt-1">
          <span className="min-w-0 truncate text-xs text-muted-foreground">{footer}</span>
          {streaming ? (
            <InputGroupButton type="button" variant="default" size="icon-sm" className="ml-auto" aria-label="Stop" onClick={onStop}>
              <SquareIcon />
            </InputGroupButton>
          ) : (
            <InputGroupButton type="submit" variant="default" size="icon-sm" className="ml-auto" disabled={!canSend} aria-label="Send">
              <ArrowUpIcon />
            </InputGroupButton>
          )}
        </InputGroupAddon>
      </InputGroup>
    </form>
  );
}

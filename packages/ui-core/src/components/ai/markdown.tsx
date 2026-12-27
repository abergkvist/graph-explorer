import * as React from "react";
import { Streamdown, useIsCodeFenceIncomplete, type ExtraProps } from "streamdown";
import { useHighlightedCode } from "../../hooks/use-highlighted-code.ts";
import { CodeBlock, CodeBlockActions, CodeBlockContent, CodeBlockCopyButton, CodeBlockHeader, CodeBlockLine, CodeBlockTitle } from "../ui/code-block.tsx";

/** A fenced block as a Code Block, highlighted when its language is Cypher or JSON. */
export function CodeBlockView({ code, language, title }: { code: string; language: string; title?: string }) {
  const incomplete = useIsCodeFenceIncomplete(); // true until the closing fence has streamed in
  const lines = useHighlightedCode(code, language);
  return (
    <CodeBlock>
      <CodeBlockHeader>
        <CodeBlockTitle>{title ?? (language || "text")}</CodeBlockTitle>
        <CodeBlockActions>
          <CodeBlockCopyButton value={code} disabled={incomplete} />
        </CodeBlockActions>
      </CodeBlockHeader>
      <CodeBlockContent>
        {lines.map((line, index) => (
          <CodeBlockLine key={index}>{line}</CodeBlockLine>
        ))}
      </CodeBlockContent>
    </CodeBlock>
  );
}

function MarkdownCode({ node: _node, className, children, ...props }: React.ComponentProps<"code"> & ExtraProps) {
  // Streamdown sets data-block on fenced code only.
  if (!("data-block" in props)) {
    return (
      <code className="rounded-sm bg-muted px-1 py-0.5 font-mono text-[0.9em]" {...props}>
        {children}
      </code>
    );
  }
  return <CodeBlockView code={typeof children === "string" ? children : ""} language={/language-(\S+)/.exec(className ?? "")?.[1] ?? ""} />;
}

const components = { code: MarkdownCode };

/** A reply as Markdown. Pass `streaming` while it is still arriving. */
export function Markdown({ children, streaming = false }: { children: string; streaming?: boolean }) {
  return (
    <Streamdown controls={false} components={components} isAnimating={streaming}>
      {children}
    </Streamdown>
  );
}

import * as React from "react";

const BLOCKED_CONTENT_TAGS = new Set([
  "script",
  "style",
  "iframe",
  "object",
  "embed",
  "svg",
  "math",
  "textarea",
  "option",
  "noscript",
]);

const ALLOWED_TAGS = new Set([
  "p",
  "br",
  "strong",
  "b",
  "em",
  "i",
  "u",
  "sub",
  "sup",
  "ul",
  "ol",
  "li",
  "code",
  "table",
  "thead",
  "tbody",
  "tr",
  "td",
  "th",
]);

const VOID_TAGS = new Set(["br"]);

interface HtmlNode {
  tag: string | null;
  text: string;
  children: HtmlNode[];
}

function isValidCodePoint(code: number): boolean {
  return (
    Number.isInteger(code) && code >= 0 && code <= 0x10ffff && (code < 0xd800 || code > 0xdfff)
  );
}

export function decodeHtmlEntities(input: string): string {
  return input.replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (full, entity: string) => {
    switch (entity) {
      case "amp":
        return "&";
      case "lt":
        return "<";
      case "gt":
        return ">";
      case "quot":
        return '"';
      case "apos":
      case "#39":
        return "'";
      case "nbsp":
        return " ";
      default: {
        if (entity.startsWith("#x") || entity.startsWith("#X")) {
          const code = Number.parseInt(entity.slice(2), 16);
          return isValidCodePoint(code) ? String.fromCodePoint(code) : full;
        }
        if (entity.startsWith("#")) {
          const code = Number.parseInt(entity.slice(1), 10);
          return isValidCodePoint(code) ? String.fromCodePoint(code) : full;
        }
        return full;
      }
    }
  });
}

function parseAllowlistedHtml(html: string): HtmlNode[] {
  const root: HtmlNode = { tag: null, text: "", children: [] };
  const stack: HtmlNode[] = [root];
  const tokenRegex = /<\/?([a-zA-Z][a-zA-Z0-9-]*)(?:\s[^>]*)?\/?>/g;

  let lastIndex = 0;
  let blockedDepth = 0;
  let match: RegExpExecArray | null;

  while ((match = tokenRegex.exec(html)) !== null) {
    if (match.index > lastIndex && blockedDepth === 0) {
      const textSegment = decodeHtmlEntities(html.slice(lastIndex, match.index));
      if (textSegment.length > 0) {
        stack[stack.length - 1]!.children.push({
          tag: null,
          text: textSegment,
          children: [],
        });
      }
    }

    lastIndex = tokenRegex.lastIndex;
    const rawToken = match[0];
    const tagName = (match[1] ?? "").toLowerCase();
    const isClosing = rawToken.startsWith("</");
    const isSelfClosing = rawToken.endsWith("/>") || VOID_TAGS.has(tagName);

    if (BLOCKED_CONTENT_TAGS.has(tagName)) {
      if (!isClosing && !isSelfClosing) {
        blockedDepth += 1;
      } else if (isClosing && blockedDepth > 0) {
        blockedDepth -= 1;
      }
      continue;
    }

    if (blockedDepth > 0 || !ALLOWED_TAGS.has(tagName)) {
      continue;
    }

    if (isClosing) {
      for (let i = stack.length - 1; i >= 1; i -= 1) {
        if (stack[i]!.tag === tagName) {
          stack.length = i;
          break;
        }
      }
      continue;
    }

    const normalizedTag = tagName === "b" ? "strong" : tagName === "i" ? "em" : tagName;
    const node: HtmlNode = { tag: normalizedTag, text: "", children: [] };
    stack[stack.length - 1]!.children.push(node);

    if (!isSelfClosing) {
      stack.push(node);
    }
  }

  if (lastIndex < html.length && blockedDepth === 0) {
    const trailingText = decodeHtmlEntities(html.slice(lastIndex));
    if (trailingText.length > 0) {
      stack[stack.length - 1]!.children.push({
        tag: null,
        text: trailingText,
        children: [],
      });
    }
  }

  return root.children;
}

function renderHtmlNode(node: HtmlNode, key: string): React.ReactNode {
  if (node.tag === null) {
    return node.text;
  }

  const children = node.children.map((child, idx) => renderHtmlNode(child, `${key}-${idx}`));

  switch (node.tag) {
    case "br":
      return <br key={key} />;
    case "p":
      return (
        <p key={key} className="mb-2 last:mb-0">
          {children}
        </p>
      );
    case "strong":
      return (
        <strong key={key} className="font-semibold">
          {children}
        </strong>
      );
    case "em":
      return (
        <em key={key} className="italic">
          {children}
        </em>
      );
    case "u":
      return (
        <u key={key} className="underline">
          {children}
        </u>
      );
    case "sub":
      return <sub key={key}>{children}</sub>;
    case "sup":
      return <sup key={key}>{children}</sup>;
    case "ul":
      return (
        <ul key={key} className="mb-2 list-disc space-y-1 pl-5 last:mb-0">
          {children}
        </ul>
      );
    case "ol":
      return (
        <ol key={key} className="mb-2 list-decimal space-y-1 pl-5 last:mb-0">
          {children}
        </ol>
      );
    case "li":
      return <li key={key}>{children}</li>;
    case "code":
      return (
        <code key={key} className="bg-subtle rounded px-1 py-0.5 font-mono text-[0.9em]">
          {children}
        </code>
      );
    case "table":
      return (
        <div key={key} className="my-2 overflow-x-auto">
          <table className="border-hairline w-full border-collapse border text-sm">
            {children}
          </table>
        </div>
      );
    case "thead":
      return (
        <thead key={key} className="bg-subtle">
          {children}
        </thead>
      );
    case "tbody":
      return <tbody key={key}>{children}</tbody>;
    case "tr":
      return (
        <tr key={key} className="border-hairline border-b">
          {children}
        </tr>
      );
    case "th":
      return (
        <th key={key} className="border-hairline border px-2 py-1.5 text-left font-semibold">
          {children}
        </th>
      );
    case "td":
      return (
        <td key={key} className="border-hairline border px-2 py-1.5">
          {children}
        </td>
      );
    default:
      return <React.Fragment key={key}>{children}</React.Fragment>;
  }
}

/**
 * Extracts normalized plain text from question HTML for accessible labels and `<option>` elements.
 */
export function extractPlainTextFromHtml(html: string): string {
  const nodes = parseAllowlistedHtml(html);
  const parts: string[] = [];

  function walk(list: HtmlNode[]): void {
    for (const item of list) {
      if (item.tag === null) {
        parts.push(item.text);
      } else {
        if (item.tag === "br" || item.tag === "p" || item.tag === "li") {
          parts.push(" ");
        }
        walk(item.children);
      }
    }
  }

  walk(nodes);
  return parts.join("").replace(/\s+/g, " ").trim();
}

export interface SafeRichHtmlProps {
  html: string;
  className?: string;
}

/**
 * Renders allowlisted question/option HTML directly as React elements using a pure JSX tree.
 */
export function SafeRichHtml({ html, className }: SafeRichHtmlProps) {
  const nodes = React.useMemo(() => parseAllowlistedHtml(html), [html]);
  return (
    <div className={className}>{nodes.map((node, idx) => renderHtmlNode(node, `n-${idx}`))}</div>
  );
}

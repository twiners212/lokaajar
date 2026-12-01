import sanitizeHtml, { type IOptions } from "sanitize-html";

export const ALLOWED_QUESTION_HTML_TAGS = [
  "p",
  "br",
  "strong",
  "em",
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
] as const;

const NON_TEXT_TAGS = [
  "style",
  "script",
  "textarea",
  "option",
  "noscript",
  "iframe",
  "object",
  "embed",
  "svg",
  "math",
];

const QUESTION_HTML_SANITIZE_OPTIONS: IOptions = {
  allowedTags: [...ALLOWED_QUESTION_HTML_TAGS],
  allowedAttributes: {},
  allowedSchemes: [],
  disallowedTagsMode: "discard",
  nonTextTags: NON_TEXT_TAGS,
  transformTags: {
    b: "strong",
    i: "em",
  },
};

const PLAIN_TEXT_SANITIZE_OPTIONS: IOptions = {
  allowedTags: [],
  allowedAttributes: {},
  allowedSchemes: [],
  disallowedTagsMode: "discard",
  nonTextTags: NON_TEXT_TAGS,
};

/**
 * Sanitizes rich HTML for question stems and options using a strict allowlist (`SEC-004`).
 * Strips `<script>`, `<iframe>`, event handlers (`on*`), `javascript:` URIs, and disallowed tags.
 */
export function sanitizeQuestionHtml(input: string): string {
  const sanitized = sanitizeHtml(input, QUESTION_HTML_SANITIZE_OPTIONS).trim();
  return sanitized;
}

/**
 * Strips all HTML tags and unsafe embedded blocks for plain-text fields (e.g., topic_tag, rubric_text, answer keys).
 */
export function sanitizePlainText(input: string): string {
  return sanitizeHtml(input, PLAIN_TEXT_SANITIZE_OPTIONS).replace(/\s+/g, " ").trim();
}

/**
 * Strips all HTML tags while preserving line breaks for multi-line plain-text fields like `rubric_text`.
 */
export function sanitizeMultilinePlainText(input: string): string {
  const withNewlines = input.replace(/<\s*br\s*\/?\s*>/gi, "\n").replace(/<\/\s*p\s*>/gi, "\n");
  return sanitizeHtml(withNewlines, PLAIN_TEXT_SANITIZE_OPTIONS)
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

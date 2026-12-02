import { describe, expect, it } from "vitest";
import { decodeHtmlEntities, extractPlainTextFromHtml } from "@/components/student/safe-rich-html";

describe("M4 SafeRichHtml entity decoding (src/components/student/safe-rich-html.tsx)", () => {
  it("does not throw RangeError on out-of-range or surrogate numeric entities and returns raw entity text", () => {
    expect(() => decodeHtmlEntities("&#9999999;")).not.toThrow();
    expect(decodeHtmlEntities("&#9999999;")).toBe("&#9999999;");

    expect(() => decodeHtmlEntities("&#x110000;")).not.toThrow();
    expect(decodeHtmlEntities("&#x110000;")).toBe("&#x110000;");

    expect(() => decodeHtmlEntities("&#xD800;")).not.toThrow();
    expect(decodeHtmlEntities("&#xD800;")).toBe("&#xD800;");

    expect(() => decodeHtmlEntities("&#xDFFF;")).not.toThrow();
    expect(decodeHtmlEntities("&#xDFFF;")).toBe("&#xDFFF;");

    expect(() => decodeHtmlEntities("&#55296;")).not.toThrow();
    expect(decodeHtmlEntities("&#55296;")).toBe("&#55296;");
  });

  it("decodes valid named and numeric entities while preserving out-of-range entities inline", () => {
    const input = "A &amp; B &lt; C &gt; &#65; &#x42; &#9999999; &#x110000; &#xD800;";
    expect(decodeHtmlEntities(input)).toBe("A & B < C > A B &#9999999; &#x110000; &#xD800;");
  });

  it("safely extracts plain text from HTML containing out-of-range numeric entities", () => {
    const html = "<p>Soal fisika: &#9999999; &amp; &#x110000; &#xD800;</p>";
    expect(() => extractPlainTextFromHtml(html)).not.toThrow();
    expect(extractPlainTextFromHtml(html)).toBe("Soal fisika: &#9999999; & &#x110000; &#xD800;");
  });
});

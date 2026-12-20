import {
  sanitizeLLMResponseText,
  parseMultiPartTXTResponse,
  DNSError,
  DNSErrorType,
} from "../modules/dns-native";
import { DNS_CONSTANTS } from "../modules/dns-native/constants";
import { parseTXTResponse } from "../src/services/dnsService";

describe("sanitizeLLMResponseText", () => {
  it("strips C0 control characters but keeps newline and tab", () => {
    expect(sanitizeLLMResponseText("a\u0001b\u0007c\u001bd")).toBe("abcd");
    expect(sanitizeLLMResponseText("line1\nline2\tend")).toBe(
      "line1\nline2\tend",
    );
    expect(sanitizeLLMResponseText("a\rb")).toBe("ab");
    expect(sanitizeLLMResponseText("a\u0000b\u000bc")).toBe("abc");
  });

  it("strips C1 control characters", () => {
    expect(sanitizeLLMResponseText("a\u0080b\u009bc\u009fd")).toBe("abcd");
  });

  it("strips Unicode bidirectional and invisible format control characters", () => {
    // U+202A..U+202E (LRE/RLE/PDF/LRO/RLO), U+2066..U+2069 (LRI/RLI/FSI/PDI),
    // U+061C (ALM), U+200B (ZWSP), U+200E..U+200F (LRM/RLM), U+2060 (WJ), U+FEFF (BOM)
    expect(
      sanitizeLLMResponseText(
        "a\u202ab\u202ec\u2066d\u2069e\u061cf\u200bg\u200eh\u200fi\u2060j\ufeffk",
      ),
    ).toBe("abcdefghijk");
  });

  it("preserves ZWNJ, ZWJ sequences, and the three RGI subdivision flags while stripping fake flag payloads and stray tags", () => {
    const persianZwnj = "\u0645\u06CC\u200C\u062E\u0648\u0627\u0647\u0645";
    const familyZwj = "\u{1F468}\u200D\u{1F469}\u200D\u{1F467}";
    const englandFlag =
      "\u{1F3F4}\u{E0067}\u{E0062}\u{E0065}\u{E006E}\u{E0067}\u{E007F}";
    const scotlandFlag =
      "\u{1F3F4}\u{E0067}\u{E0062}\u{E0073}\u{E0063}\u{E0074}\u{E007F}";
    const walesFlag =
      "\u{1F3F4}\u{E0067}\u{E0062}\u{E0077}\u{E006C}\u{E0073}\u{E007F}";
    const fakeFlag =
      "\u{1F3F4}\u{E0049}\u{E0047}\u{E004E}\u{E004F}\u{E0052}\u{E0045}\u{E007F}";
    const strayTags = `a\u{E0041}\u{E0042}\u{E007F}b`;

    expect(sanitizeLLMResponseText(persianZwnj)).toBe(persianZwnj);
    expect(sanitizeLLMResponseText(familyZwj)).toBe(familyZwj);
    expect(sanitizeLLMResponseText(englandFlag)).toBe(englandFlag);
    expect(sanitizeLLMResponseText(scotlandFlag)).toBe(scotlandFlag);
    expect(sanitizeLLMResponseText(walesFlag)).toBe(walesFlag);
    expect(sanitizeLLMResponseText(fakeFlag)).toBe("\u{1F3F4}");
    expect(sanitizeLLMResponseText(strayTags)).toBe("ab");
  });

  it("leaves plain multilingual text untouched", () => {
    const text = "Olá! Здравствуйте — مرحبا 你好 :) 100% safe";
    expect(sanitizeLLMResponseText(text)).toBe(text);
  });
});

describe("multipart totalParts cap (MAX_TXT_PARTS)", () => {
  it("exposes the cap in DNS_CONSTANTS", () => {
    expect(DNS_CONSTANTS.MAX_TXT_PARTS).toBe(64);
  });

  it("rejects absurd declared totals deliberately instead of via RangeError", () => {
    expect(() => parseMultiPartTXTResponse(["1/999999999999999:boom"])).toThrow(
      /exceeding the maximum of 64/,
    );
  });

  it("throws DNSError(INVALID_RESPONSE) from the canonical parser", () => {
    let caught: unknown;
    try {
      parseMultiPartTXTResponse(["1/65:a"]);
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(DNSError);
    expect((caught as DNSError).type).toBe(DNSErrorType.INVALID_RESPONSE);
  });

  it("still accepts sets at the cap boundary", () => {
    const records = Array.from(
      { length: 64 },
      (_, i) => `${i + 1}/64:p${i + 1};`,
    );
    const parsed = parseMultiPartTXTResponse(records);
    expect(parsed.startsWith("p1;p2;")).toBe(true);
    expect(parsed.endsWith("p64;")).toBe(true);
  });

  it("propagates the cap through dnsService.parseTXTResponse as a plain Error", () => {
    let caught: unknown;
    try {
      parseTXTResponse(["1/999999999999999:boom"]);
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(Error);
    expect(caught).not.toBeInstanceOf(DNSError);
    expect((caught as Error).message).toMatch(/exceeding the maximum of 64/);
  });
});

describe("sanitization applied at the parse choke point", () => {
  it("sanitizes single-record responses", () => {
    expect(parseMultiPartTXTResponse(["hi there\u202e\u0007"])).toBe(
      "hi there",
    );
  });

  it("sanitizes assembled multipart responses", () => {
    expect(
      parseMultiPartTXTResponse(["1/2:hello\u0000 ", "2/2:world\u009c"]),
    ).toBe("hello world");
  });

  it("sanitizes via dnsService.parseTXTResponse (UDP/TCP path)", () => {
    expect(parseTXTResponse(["safe\u001b[31mred"])).toBe("safe[31mred");
  });

  it("caps plain and multipart assembled responses at MAX_TXT_RESPONSE_CHARS", () => {
    const cap = (DNS_CONSTANTS as { MAX_TXT_RESPONSE_CHARS?: number })
      .MAX_TXT_RESPONSE_CHARS;
    expect(cap).toBe(16384);
    expect(parseMultiPartTXTResponse(["a".repeat(16384)])).toHaveLength(16384);
    expect(() => parseMultiPartTXTResponse(["a".repeat(16385)])).toThrow(
      /exceeding maximum response size/i,
    );
    expect(() =>
      parseMultiPartTXTResponse([
        `1/2:${"a".repeat(8192)}`,
        `2/2:${"b".repeat(8193)}`,
      ]),
    ).toThrow(/exceeding maximum response size/i);
  });
});

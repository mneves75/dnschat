import fc from "fast-check";
import {
  parseMultiPartTXTResponse,
  sanitizeLLMResponseText,
} from "../../modules/dns-native/txtResponse";
import {
  DNS_CONSTANTS,
  sanitizeDNSMessageReference,
} from "../../modules/dns-native/constants";
import { validateDNSServer } from "../../src/services/dnsServerValidation";
import { migrateSettings } from "../../src/context/settingsStorage";

// cccc-gated targets (all cognitive > 5 or contain regexes):
// - parseMultiPartTXTResponse (cog=34)
// - sanitizeLLMResponseText (regex)
// - sanitizeDNSMessageReference (cog=7, regex)
// - validateDNSServer (regex)
// - migrateSettings (cog=21)

const VALID_FONT_SIZES = new Set(["small", "medium", "large", "extra-large"]);
const VALID_THEMES = new Set(["system", "light", "dark"]);
const ALLOWED_SERVERS = new Set(DNS_CONSTANTS.ALLOWED_DNS_SERVERS);
const UNSAFE_CHARS =
  // eslint-disable-next-line no-control-regex
  /[\u0000-\u0008\u000B-\u001F\u007F-\u009F\u061C\u200B-\u200F\u202A-\u202E\u2060\u2066-\u2069\uFEFF\u{E0000}-\u{E007F}]/u;

describe("property: txtResponse, sanitizer, server validation, and settings migration", () => {
  it("sanitizeLLMResponseText is idempotent and strips C0/C1/bidi controls while keeping \\n and \\t", () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 120 }), (input) => {
        const once = sanitizeLLMResponseText(input);
        const twice = sanitizeLLMResponseText(once);
        expect(twice).toBe(once);
        expect(UNSAFE_CHARS.test(once)).toBe(false);
      }),
      { numRuns: 200 },
    );
  });

  it("parseMultiPartTXTResponse handles shuffled multipart sets including Unicode whitespace prefixes", () => {
    fc.assert(
      fc.property(
        fc
          .array(fc.stringMatching(/^[A-Za-z0-9 ]{1,12}$/), {
            minLength: 2,
            maxLength: 6,
          })
          .filter((parts) => parts.join("").trim().length > 0),
        fc.constantFrom("", " ", "\u00A0", "\t"),
        (chunks, prefix) => {
          const total = chunks.length;
          const ordered = chunks.map(
            (chunk, idx) =>
              `${idx === 0 ? prefix : ""}${idx + 1}/${total}:${chunk}`,
          );
          const reversed = [...ordered].reverse();
          expect(parseMultiPartTXTResponse(reversed)).toBe(chunks.join(""));
        },
      ),
      { numRuns: 150 },
    );
  });

  it("parseMultiPartTXTResponse rejects out-of-range part indices and zero totals", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 10 }),
        fc.oneof(fc.constant(0), fc.integer({ min: 11, max: 9999 })),
        (total, badPart) => {
          expect(() =>
            parseMultiPartTXTResponse([`${badPart}/${total}:payload`]),
          ).toThrow(/Invalid multi-part index/);
        },
      ),
      { numRuns: 100 },
    );
    expect(() => parseMultiPartTXTResponse(["0/0:payload"])).toThrow(
      /invalid total parts/,
    );
    expect(() => parseMultiPartTXTResponse(["1/0:payload"])).toThrow(
      /invalid total parts/,
    );
  });

  it("sanitizeDNSMessageReference always outputs an empty string, a valid RFC 1035 label, or throws", () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 140 }), (prompt) => {
        let valid = false;
        try {
          const label = sanitizeDNSMessageReference(prompt);
          valid =
            label === "" ||
            (label.length >= 1 &&
              label.length <= 63 &&
              /^[a-z0-9-]+$/.test(label) &&
              !label.startsWith("-") &&
              !label.endsWith("-") &&
              !label.includes("--"));
        } catch (error) {
          valid = error instanceof Error;
        }
        expect(valid).toBe(true);
      }),
      { numRuns: 250 },
    );
  });

  it("validateDNSServer rejects every server outside the allowlist", () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 80 }), (candidate) => {
        const normalized = candidate.trim().toLowerCase().replace(/\.+$/g, "");
        let valid = false;
        if (ALLOWED_SERVERS.has(normalized)) {
          valid = validateDNSServer(candidate) === normalized;
        } else {
          try {
            validateDNSServer(candidate);
          } catch (error) {
            valid = error instanceof Error;
          }
        }
        expect(valid).toBe(true);
      }),
      { numRuns: 200 },
    );
  });

  it("migrateSettings always normalizes arbitrary input into valid settings bounds", () => {
    fc.assert(
      fc.property(fc.anything(), (raw) => {
        const migrated = migrateSettings(raw);
        expect(VALID_FONT_SIZES.has(migrated.accessibility.fontSize)).toBe(
          true,
        );
        expect(VALID_THEMES.has(migrated.themePreference)).toBe(true);
        expect(ALLOWED_SERVERS.has(migrated.dnsServer)).toBe(true);
        expect(typeof migrated.enableMockDNS).toBe("boolean");
        expect(typeof migrated.enableHaptics).toBe("boolean");
        expect(typeof migrated.accessibility.highContrast).toBe("boolean");
        expect(typeof migrated.accessibility.reduceMotion).toBe("boolean");
        expect(typeof migrated.accessibility.screenReader).toBe("boolean");
      }),
      { numRuns: 250 },
    );
  });
});

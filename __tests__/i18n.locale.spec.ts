import { createTranslator } from "../src/i18n";
import { resolveLocale } from "../src/i18n/translations";
import { normalizePreferredLocale } from "../src/context/settingsStorage";

describe("locale helpers", () => {
  it("maps shorthand codes to supported locales", () => {
    expect(resolveLocale("pt")).toBe("pt-BR");
    expect(resolveLocale("pt-PT")).toBe("pt-BR");
    expect(resolveLocale("EN_us")).toBe("en-US");
    expect(resolveLocale("en-GB")).toBe("en-US");
  });

  it("falls back to English when locale is unknown", () => {
    expect(resolveLocale("xx-YY")).toBe("en-US");
  });

  it("normalizes preferredLocale inputs", () => {
    expect(normalizePreferredLocale(" pt-br ")).toBe("pt-BR");
    expect(normalizePreferredLocale(null)).toBeNull();
    expect(normalizePreferredLocale("   ")).toBeNull();
  });

  it("returns stable per-locale translators backed by flattened lookup maps", () => {
    const enA = createTranslator("en-US");
    const enB = createTranslator("en-US");
    const pt = createTranslator("pt-BR");

    expect(enA).toBe(enB);
    expect(enA).not.toBe(pt);
    expect(enA("common.cancel")).toBe("Cancel");
    expect(pt("common.cancel")).toBe("Cancelar");
    expect(
      enA("screen.chat.externalLink.message", { url: "https://example.com" }),
    ).toContain("https://example.com");
  });
});

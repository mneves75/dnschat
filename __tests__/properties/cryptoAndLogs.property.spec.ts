import * as fc from "fast-check";
import {
  encryptString,
  decryptString,
} from "../../src/services/encryptionService";
import { DNSLogService } from "../../src/services/dnsLogService";

// cccc-gated targets (cognitive > 5 or regex):
// - decryptString (cog=12)
// - DNSLogService redaction regexes (redactSensitiveValue, redactKnownDnsQueries,
//   redactMultipartTxtFragments, stripLegacyDigests)

const mockSecureStore = new Map<string, string>();
jest.mock("expo-secure-store", () => ({
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: "WHEN_UNLOCKED_THIS_DEVICE_ONLY",
  getItemAsync: jest.fn(
    async (key: string) => mockSecureStore.get(key) ?? null,
  ),
  setItemAsync: jest.fn(async (key: string, value: string) => {
    mockSecureStore.set(key, value);
  }),
  deleteItemAsync: jest.fn(async (key: string) => {
    mockSecureStore.delete(key);
  }),
}));

describe("property: encryption roundtrip/tamper rejection and DNS log redaction", () => {
  it("round-trips arbitrary UTF-8 strings through AES-GCM and rejects tampered ciphertext", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.string({ unit: "binary", maxLength: 200 }),
        async (plaintext) => {
          const encrypted = await encryptString(plaintext);
          expect(encrypted.startsWith("enc:v1:")).toBe(true);
          const decrypted = await decryptString(encrypted);
          expect(decrypted).toBe(plaintext);

          // Flip the final hex nibble of ciphertext/tag; GCM auth must reject it.
          const lastChar = encrypted.slice(-1);
          const flipped = lastChar === "0" ? "1" : "0";
          const tampered = encrypted.slice(0, -1) + flipped;
          await expect(decryptString(tampered)).rejects.toThrow(Error);
        },
      ),
      { numRuns: 30 },
    );
  });

  it("redacts registered prompt secrets, known LLM zone queries, and multipart TXT fragments", async () => {
    const internals = DNSLogService as unknown as {
      sanitizeEntryText(queryId: string, value: string): string;
    };
    await fc.assert(
      fc.property(
        fc.stringMatching(/^[a-z0-9]{4,16}$/),
        fc.constantFrom("llm.pieter.com", "ch.at"),
        fc.stringMatching(/^[A-Za-z0-9]{4,14}$/),
        (label, zone, fragment) => {
          const secret = `secret-${label}`;
          const queryId = DNSLogService.startQuery(secret);
          DNSLogService.registerSensitiveValues(queryId, [
            label,
            `${label}.${zone}`,
          ]);
          const line = `err=${secret} fqdn=${label}.${zone} part=1/2:${fragment}`;
          const sanitized = internals.sanitizeEntryText(queryId, line);
          expect(sanitized).not.toContain(secret);
          expect(sanitized).not.toContain(`${label}.${zone}`);
          expect(sanitized).not.toContain(`1/2:${fragment}`);
          void DNSLogService.endQuery(queryId, false);
        },
      ),
      { numRuns: 80 },
    );
  });
});

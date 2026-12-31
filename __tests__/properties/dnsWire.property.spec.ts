import { Buffer } from "buffer";
import * as fc from "fast-check";
import {
  decodeDnsPacket,
  encodeTxtDnsQuery,
  extractTxtRecordsFromDecodedResponse,
  validateDecodedDnsResponseForTxt,
  type BufferFactory,
} from "../../src/services/dnsWire";
import type { DecodedPacket } from "dns-packet";

const bufferFactory = Buffer as unknown as BufferFactory;

// cccc-gated targets (all cognitive > 5):
// - encodeTxtDnsQuery (cog=16)
// - validateWireNames (cog=9) / nameEnd (cog=30)
// - validateDecodedDnsResponseForTxt (cog=37)
// - extractTxtRecordsFromDecodedResponse (cog=18)

const validLabelArb = fc
  .stringMatching(/^[a-z0-9](?:[a-z0-9-]{0,18}[a-z0-9])?$/)
  .filter((s) => s.length >= 1 && s.length <= 63);

const validFqdnArb = fc
  .array(validLabelArb, { minLength: 1, maxLength: 4 })
  .map((labels) => labels.join("."))
  .filter((fqdn) => fqdn.length <= 200);

describe("property: dnsWire (encodeTxtDnsQuery, validateWireNames, validateDecodedDnsResponseForTxt)", () => {
  it("round-trips valid ASCII hostnames and transaction IDs through encode + decode", async () => {
    await fc.assert(
      fc.property(
        validFqdnArb,
        fc.integer({ min: 0, max: 0xffff }),
        (fqdn, txId) => {
          const encoded = encodeTxtDnsQuery(fqdn, txId);
          const decoded = decodeDnsPacket(encoded, bufferFactory);
          expect(decoded.id).toBe(txId);
          expect(decoded.questions).toHaveLength(1);
          expect(decoded.questions?.[0]?.name?.toLowerCase()).toBe(fqdn);
          expect(decoded.questions?.[0]?.type).toBe("TXT");
          expect(decoded.questions?.[0]?.class).toBe("IN");
        },
      ),
      { numRuns: 150 },
    );
  });

  it("rejects empty names, leading/trailing/double dots, and non-ASCII bytes in encodeTxtDnsQuery", async () => {
    await fc.assert(
      fc.property(
        fc.oneof(
          fc.constant(""),
          validLabelArb.map((l) => `.${l}`),
          validLabelArb.map((l) => `${l}.`),
          fc.tuple(validLabelArb, validLabelArb).map(([a, b]) => `${a}..${b}`),
          validLabelArb.map((l) => `${l}é.llm.pieter.com`),
        ),
        fc.integer({ min: 0, max: 0xffff }),
        (badName, txId) => {
          expect(() => encodeTxtDnsQuery(badName, txId)).toThrow(
            /DNS query name|empty label|ASCII/,
          );
        },
      ),
      { numRuns: 100 },
    );
  });

  it("rejects compression pointers targeting the 12-byte DNS header (0..11)", async () => {
    await fc.assert(
      fc.property(fc.integer({ min: 0, max: 11 }), (headerTarget) => {
        const query = Buffer.from(encodeTxtDnsQuery("ok.llm.pieter.com", 42));
        query.writeUInt16BE(0x8100, 2);
        query.writeUInt16BE(1, 6);
        const answer = Buffer.from([
          0xc0,
          headerTarget,
          0,
          16,
          0,
          1,
          0,
          0,
          0,
          60,
          0,
          3,
          2,
          111,
          107,
        ]);
        expect(() =>
          decodeDnsPacket(Buffer.concat([query, answer]), bufferFactory),
        ).toThrow("Invalid DNS name pointer");
      }),
      { numRuns: 12 },
    );
  });

  it("rejects forward or self-referencing compression pointers", async () => {
    await fc.assert(
      fc.property(fc.integer({ min: 0, max: 20 }), (delta) => {
        const query = Buffer.from(encodeTxtDnsQuery("ok.llm.pieter.com", 42));
        query.writeUInt16BE(0x8100, 2);
        query.writeUInt16BE(1, 6);
        const pointerOffset = query.length;
        const target = pointerOffset + delta;
        const answer = Buffer.from([
          0xc0 | ((target >> 8) & 0x3f),
          target & 0xff,
          0,
          16,
          0,
          1,
          0,
          0,
          0,
          60,
          0,
          3,
          2,
          111,
          107,
        ]);
        expect(() =>
          decodeDnsPacket(Buffer.concat([query, answer]), bufferFactory),
        ).toThrow("Invalid DNS name pointer");
      }),
      { numRuns: 21 },
    );
  });

  it("rejects mismatched TXID, missing QR, TC=1, or non-NOERROR rcode", async () => {
    await fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 0xffff }),
        fc.integer({ min: 0, max: 0xffff }),
        fc.oneof(
          fc.constant("wrongId" as const),
          fc.constant("noQr" as const),
          fc.constant("truncated" as const),
          fc.constant("nxdomain" as const),
        ),
        (expectedId, otherId, mutation) => {
          const id =
            mutation === "wrongId"
              ? otherId === expectedId
                ? (expectedId + 1) & 0xffff
                : otherId
              : expectedId;
          const flags =
            mutation === "noQr"
              ? 0x0100
              : mutation === "truncated"
                ? 0x8300
                : 0x8100;
          const decoded = {
            id,
            type: mutation === "noQr" ? "query" : "response",
            flags,
            rcode: mutation === "nxdomain" ? "NXDOMAIN" : "NOERROR",
            questions: [
              { name: "hello.llm.pieter.com", type: "TXT", class: "IN" },
            ],
            answers: [
              {
                name: "hello.llm.pieter.com",
                type: "TXT",
                class: "IN",
                data: ["ok"],
              },
            ],
          } as unknown as DecodedPacket;

          expect(() =>
            validateDecodedDnsResponseForTxt(decoded, {
              expectedQueryId: expectedId,
              expectedQueryName: "hello.llm.pieter.com",
              expectedPort: 53,
              expectedServer: "llm.pieter.com",
            }),
          ).toThrow(/DNS/);
        },
      ),
      { numRuns: 100 },
    );
  });

  it("extracts matching TXT records while ignoring unrelated owners", async () => {
    await fc.assert(
      fc.property(
        fc.stringMatching(/^[a-z0-9 ]{1,20}$/),
        fc.stringMatching(/^[a-z0-9 ]{1,20}$/),
        (goodText, decoyText) => {
          const decoded = {
            id: 77,
            type: "response",
            flags: 0x8100,
            rcode: "NOERROR",
            questions: [
              { name: "hello.llm.pieter.com", type: "TXT", class: "IN" },
            ],
            answers: [
              {
                name: "other.example.com",
                type: "TXT",
                class: "IN",
                data: [decoyText],
              },
              {
                name: "HELLO.LLM.PIETER.COM.",
                type: "TXT",
                class: "IN",
                data: [goodText],
              },
            ],
          } as unknown as DecodedPacket;

          const extracted = extractTxtRecordsFromDecodedResponse(
            decoded,
            {
              expectedQueryId: 77,
              expectedQueryName: "hello.llm.pieter.com",
              expectedPort: 53,
              expectedServer: "llm.pieter.com",
            },
            bufferFactory,
          );
          expect(extracted).toEqual([goodText]);
        },
      ),
      { numRuns: 80 },
    );
  });
});

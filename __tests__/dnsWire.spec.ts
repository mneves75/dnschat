import { Buffer } from "buffer";
import {
  createTcpTxtDnsQueryFrame,
  decodeDnsPacket,
  encodeTxtDnsQuery,
  extractTxtRecordsFromDecodedResponse,
  matchesUdpResponseHeader,
  readTcpFrameLength,
  validateDecodedDnsResponseForTxt,
  type BufferFactory,
} from "../src/services/dnsWire";
import type { DecodedPacket } from "dns-packet";
import * as dns from "dns-packet";

const bufferFactory = Buffer as unknown as BufferFactory;
const baseDecodedResponse = (): DecodedPacket =>
  ({
    id: 1111,
    type: "response",
    flags: 0x8100,
    rcode: "NOERROR",
    questions: [{ name: "hello.ch.at", type: "TXT", class: "IN" }],
    answers: [{ name: "hello.ch.at", type: "TXT", class: "IN", data: ["ok"] }],
  }) as unknown as DecodedPacket;

const validationOptions = {
  expectedQueryId: 1111,
  expectedQueryName: "hello.ch.at",
  expectedPort: 53,
  expectedServer: "ch.at",
};

describe("DNS wire helpers", () => {
  it("preserves unrelated additional records with non-hostname labels", () => {
    const packet = dns.encode({
      ...baseDecodedResponse(),
      additionals: [
        {
          name: "_service.ch.at",
          type: "TXT",
          class: "IN",
          data: [Buffer.from("ignored")],
        },
      ],
    });
    expect(
      extractTxtRecordsFromDecodedResponse(
        decodeDnsPacket(packet, bufferFactory),
        validationOptions,
        bufferFactory,
      ),
    ).toEqual(["ok"]);
  });
  it.each([
    ["A", 1, Buffer.from([127, 0, 0, 1])],
    ["AAAA", 28, Buffer.alloc(16)],
    ["CNAME", 5, Buffer.from([0xc0, 12])],
  ])(
    "rejects a %s length hiding an unchecked TXT owner",
    (_type, typeCode, data) => {
      const query = Buffer.from(encodeTxtDnsQuery("hello.ch.at", 1111));
      query.writeUInt16BE(0x8100, 2);
      query.writeUInt16BE(2, 6);
      const hidden = Buffer.concat([
        Buffer.from([11]),
        Buffer.from("hello.ch.at"),
        Buffer.from([0, 0, 16, 0, 1, 0, 0, 0, 0, 0, 7, 6]),
        Buffer.from("forged"),
      ]);
      const first = Buffer.from([0xc0, 12, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0]);
      first.writeUInt16BE(typeCode, 2);
      const final = Buffer.from([
        0xc0, 12, 0, 16, 0, 1, 0, 0, 0, 0, 0, 3, 2, 111, 107,
      ]);
      first.writeUInt16BE(data.length, 10);
      expect(
        extractTxtRecordsFromDecodedResponse(
          decodeDnsPacket(
            Buffer.concat([query, first, data, final]),
            bufferFactory,
          ),
          validationOptions,
          bufferFactory,
        ),
      ).toEqual(["ok"]);
      first.writeUInt16BE(data.length + hidden.length, 10);
      expect(() =>
        extractTxtRecordsFromDecodedResponse(
          decodeDnsPacket(
            Buffer.concat([query, first, data, hidden, final]),
            bufferFactory,
          ),
          validationOptions,
          bufferFactory,
        ),
      ).toThrow("DNS record length mismatch");
    },
  );
  it.each([9, 10])(
    "bounds compression chains with %s embedded pointers",
    (count) => {
      const query = Buffer.from(encodeTxtDnsQuery("hello.ch.at", 1111));
      query.writeUInt16BE(0x8100, 2);
      query.writeUInt16BE(2, 6);
      const chainStart = query.length + 13;
      const chain = Buffer.alloc(count * 2);
      for (let i = 0; i < count; i++) {
        chain.writeUInt16BE(
          0xc000 | (i === 0 ? 12 : chainStart + (i - 1) * 2),
          i * 2,
        );
      }
      const first = Buffer.from([
        0xc0,
        12,
        0,
        16,
        0,
        1,
        0,
        0,
        0,
        0,
        0,
        chain.length + 1,
        chain.length,
      ]);
      const owner = Buffer.alloc(2);
      owner.writeUInt16BE(0xc000 | (chainStart + (count - 1) * 2));
      const packet = Buffer.concat([
        query,
        first,
        chain,
        owner,
        Buffer.from([0, 16, 0, 1, 0, 0, 0, 0, 0, 3, 2, 111, 107]),
      ]);
      let result: { name?: string | undefined; error?: string };
      try {
        result = {
          name: decodeDnsPacket(packet, bufferFactory).answers?.[1]?.name,
        };
      } catch (error) {
        result = {
          error: error instanceof Error ? error.message : String(error),
        };
      }
      expect(result).toEqual(
        count === 9
          ? { name: "hello.ch.at" }
          : { error: "DNS name exceeds 10 compression jumps" },
      );
    },
  );
  it.each(["question", "owner"])(
    "rejects a dotted single wire label in the %s",
    (field) => {
      const name = "hello.ch.at";
      const labels = Buffer.from(encodeTxtDnsQuery(name, 1111)).subarray(
        12,
        -4,
      );
      const dottedLabel = Buffer.concat([
        Buffer.from([name.length]),
        Buffer.from(name),
        Buffer.from([0]),
      ]);
      const header = Buffer.from([4, 87, 129, 0, 0, 1, 0, 1, 0, 0, 0, 0]);
      const packet = Buffer.concat([
        header,
        field === "question" ? dottedLabel : labels,
        Buffer.from([0, 16, 0, 1]),
        field === "owner" ? dottedLabel : labels,
        Buffer.from([0, 16, 0, 1, 0, 0, 0, 0, 0, 3, 2, 111, 107]),
      ]);
      expect(() =>
        extractTxtRecordsFromDecodedResponse(
          decodeDnsPacket(packet, bufferFactory),
          validationOptions,
          bufferFactory,
        ),
      ).toThrow("DNS label contains non-hostname bytes");
    },
  );

  it("encodes TXT queries through one reusable wire interface", () => {
    const query = encodeTxtDnsQuery("hello.ch.at", 1234);
    const decoded = decodeDnsPacket(query, bufferFactory);

    expect(decoded.id).toBe(1234);
    expect(decoded.type).toBe("query");
    expect(decoded.questions).toEqual([
      {
        name: "hello.ch.at",
        type: "TXT",
        class: "IN",
      },
    ]);
  });

  it.each([
    ["a 63-byte label", `${"a".repeat(63)}.ch.at`],
    ["a long multi-label name", `${"a".repeat(63)}.${"b".repeat(57)}.ch.at`],
    [
      "a 120-character query prefix",
      `${"x".repeat(60)}.${"y".repeat(60)}.ch.at`,
    ],
  ])("round-trips %s", (_label, queryName) => {
    const query = encodeTxtDnsQuery(queryName, 2222);
    const decoded = decodeDnsPacket(query, bufferFactory);

    expect(decoded.id).toBe(2222);
    expect(decoded.questions?.[0]?.name).toBe(queryName);
  });

  it("rejects labels longer than the DNS 63-byte label limit", () => {
    expect(() => encodeTxtDnsQuery(`${"a".repeat(64)}.ch.at`, 2222)).toThrow(
      "DNS label exceeds 63 bytes: 64",
    );
  });

  it("frames DNS-over-TCP queries with the RFC length prefix", () => {
    const frame = createTcpTxtDnsQueryFrame("hello.ch.at", 4321, bufferFactory);
    const expectedLength = readTcpFrameLength(frame);
    const payload = frame.slice(2);
    const decoded = decodeDnsPacket(payload, bufferFactory);

    expect(expectedLength).toBe(payload.length);
    expect(decoded.id).toBe(4321);
    expect(decoded.questions?.[0]?.name).toBe("hello.ch.at");
  });

  it("validates a TXT response and extracts records in one step", () => {
    const decoded = {
      id: 1111,
      type: "response",
      flags: 0x8100,
      rcode: "NOERROR",
      questions: [{ name: "hello.ch.at", type: "TXT", class: "IN" }],
      answers: [
        { name: "hello.ch.at", type: "TXT", class: "IN", data: ["hello "] },
        {
          name: "hello.ch.at",
          type: "TXT",
          class: "IN",
          data: Buffer.from("world"),
        },
      ],
    } as unknown as import("dns-packet").DecodedPacket;

    expect(
      extractTxtRecordsFromDecodedResponse(
        decoded,
        {
          expectedQueryId: 1111,
          expectedQueryName: "hello.ch.at",
          expectedPort: 53,
          expectedServer: "ch.at",
        },
        bufferFactory,
      ),
    ).toEqual(["hello ", "world"]);
  });

  it("ignores TXT answers whose owner name or class does not match the original query", () => {
    const decoded = {
      id: 1111,
      type: "response",
      flags: 0x8100,
      rcode: "NOERROR",
      questions: [{ name: "hello.ch.at", type: "TXT", class: "IN" }],
      answers: [
        { name: "other.ch.at", type: "TXT", class: "IN", data: ["wrong-name"] },
        {
          name: "hello.ch.at",
          type: "TXT",
          class: "CH",
          data: ["wrong-class"],
        },
        { name: "hello.ch.at", type: "TXT", class: "IN", data: ["ok"] },
      ],
    } as unknown as import("dns-packet").DecodedPacket;

    expect(
      extractTxtRecordsFromDecodedResponse(
        decoded,
        {
          expectedQueryId: 1111,
          expectedQueryName: "hello.ch.at",
          expectedPort: 53,
          expectedServer: "ch.at",
        },
        bufferFactory,
      ),
    ).toEqual(["ok"]);
  });

  it("rejects responses with no matching TXT answers", () => {
    const decoded = {
      id: 1111,
      type: "response",
      flags: 0x8100,
      rcode: "NOERROR",
      questions: [{ name: "hello.ch.at", type: "TXT", class: "IN" }],
      answers: [
        { name: "other.ch.at", type: "TXT", class: "IN", data: ["wrong-name"] },
      ],
    } as unknown as import("dns-packet").DecodedPacket;

    expect(() =>
      extractTxtRecordsFromDecodedResponse(
        decoded,
        {
          expectedQueryId: 1111,
          expectedQueryName: "hello.ch.at",
          expectedPort: 53,
          expectedServer: "ch.at",
        },
        bufferFactory,
      ),
    ).toThrow("No matching TXT records found");
  });

  it.each([
    ["ID mismatch", { id: 2222 }, "DNS response ID mismatch"],
    [
      "missing QR flag",
      { type: "query", flags: 0, flag_qr: false },
      "DNS response missing QR flag",
    ],
    [
      "non-standard opcode",
      { opcode: "IQUERY" },
      "DNS response opcode not standard query",
    ],
    ["truncated response", { flag_tc: true }, "DNS response truncated (TC=1)"],
    [
      "error rcode",
      { rcode: "SERVFAIL" },
      "DNS query failed with rcode: SERVFAIL",
    ],
    ["wrong QDCOUNT", { questions: [] }, "DNS response QDCOUNT=0"],
  ])("rejects %s", (_label, packetUpdates, expectedError) => {
    const decoded = {
      ...baseDecodedResponse(),
      ...packetUpdates,
    } as unknown as DecodedPacket;

    expect(() =>
      validateDecodedDnsResponseForTxt(decoded, validationOptions),
    ).toThrow(expectedError);
  });
  describe("TXT character-strings split inside a UTF-8 sequence", () => {
    // RFC 1035 caps a character-string at 255 bytes, and a server may cut a long
    // answer at any byte, so a multibyte character can straddle two strings of
    // one RR. These packets go through the real dns-packet encoder and decoder.
    const queryName = "hello.llm.pieter.com";
    const extractFromChunks = (chunks: Buffer[]): string[] => {
      const packet = dns.encode({
        id: 42,
        type: "response",
        flags: dns.RECURSION_DESIRED,
        questions: [{ type: "TXT", class: "IN", name: queryName }],
        answers: [
          { type: "TXT", class: "IN", name: queryName, ttl: 1, data: chunks },
        ],
      } as unknown as Parameters<typeof dns.encode>[0]);
      const decoded = decodeDnsPacket(new Uint8Array(packet), bufferFactory);
      return extractTxtRecordsFromDecodedResponse(
        decoded,
        {
          expectedQueryId: 42,
          expectedQueryName: queryName,
          expectedPort: 53,
          expectedServer: "llm.pieter.com",
        },
        bufferFactory,
      );
    };
    const splitAt = (text: string, index: number): Buffer[] => {
      const bytes = Buffer.from(text, "utf8");
      return [bytes.subarray(0, index), bytes.subarray(index)];
    };

    it("decodes a 2-byte character whose bytes land in adjacent strings", () => {
      const text = `${"a".repeat(254)}\u00e7\u00e3o`;
      // Byte 254 is the lead byte of U+00E7; byte 255 starts the next string.
      expect(extractFromChunks(splitAt(text, 255))).toEqual([text]);
    });

    it("decodes a 4-byte emoji split two bytes into the next string", () => {
      const text = `${"b".repeat(253)}\u{1F600} ok`;
      expect(extractFromChunks(splitAt(text, 255))).toEqual([text]);
    });

    it("keeps U+FFFD replacement for bytes that are not valid UTF-8", () => {
      // JS transports stay lenient: invalid input decodes to U+FFFD rather than
      // failing the query, including an incomplete sequence at the end of the RR.
      expect(
        extractFromChunks([
          Buffer.from([0x61, 0xc3, 0x28]),
          Buffer.from([0x62, 0xc3]),
        ]),
      ).toEqual(["a\ufffd(b\ufffd"]);
    });
  });

  describe("UDP header anti-spoofing pre-filter and single-pass TXT edge cases", () => {
    it("accepts a valid TXT response header and rejects malformed/spoofed headers in O(1)", () => {
      const valid = Buffer.from([
        0x12, 0x34, 0x81, 0x80, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00, 0x00, 0x00,
      ]);
      expect(matchesUdpResponseHeader(valid, 0x1234)).toBe(true);
      expect(matchesUdpResponseHeader(valid.subarray(0, 11), 0x1234)).toBe(
        false,
      );
      expect(matchesUdpResponseHeader(valid, 0x1235)).toBe(false);

      const queryFlag = Buffer.from(valid);
      queryFlag[2] = 0x01; // QR=0
      expect(matchesUdpResponseHeader(queryFlag, 0x1234)).toBe(false);

      const badOpcode = Buffer.from(valid);
      badOpcode[2] = 0x89; // opcode=1
      expect(matchesUdpResponseHeader(badOpcode, 0x1234)).toBe(false);

      const truncated = Buffer.from(valid);
      truncated[2] = 0x83; // TC=1
      expect(matchesUdpResponseHeader(truncated, 0x1234)).toBe(false);

      const nxdomain = Buffer.from(valid);
      nxdomain[3] = 0x83; // RCODE=3
      expect(matchesUdpResponseHeader(nxdomain, 0x1234)).toBe(false);

      const zeroAnswers = Buffer.from(valid);
      zeroAnswers[7] = 0x00; // ANCOUNT=0
      expect(matchesUdpResponseHeader(zeroAnswers, 0x1234)).toBe(false);

      const twoQuestions = Buffer.from(valid);
      twoQuestions[5] = 0x02; // QDCOUNT=2
      expect(matchesUdpResponseHeader(twoQuestions, 0x1234)).toBe(false);
    });

    it("decodes 64 compressed TXT answers and rejects truncated TXT character-strings", () => {
      const qName = "hello.llm.pieter.com";
      const packet = dns.encode({
        id: 0x4242,
        type: "response",
        flags: 0x8180,
        questions: [{ type: "TXT", class: "IN", name: qName }],
        answers: Array.from({ length: 64 }, (_, i) => ({
          type: "TXT",
          class: "IN",
          name: qName,
          ttl: 60,
          data: [Buffer.from(`${i + 1}/64:part-${i + 1}`)],
        })),
      } as unknown as Parameters<typeof dns.encode>[0]);

      const decoded = decodeDnsPacket(new Uint8Array(packet), bufferFactory);
      const records = extractTxtRecordsFromDecodedResponse(
        decoded,
        {
          expectedQueryId: 0x4242,
          expectedQueryName: qName,
          expectedPort: 53,
          expectedServer: "llm.pieter.com",
        },
        bufferFactory,
      );
      expect(records).toHaveLength(64);
      expect(records[0]).toBe("1/64:part-1");
      expect(records[63]).toBe("64/64:part-64");

      // Truncated TXT character-string (declared length 10 inside 3-byte RDATA).
      const query = Buffer.from(encodeTxtDnsQuery("hello.ch.at", 1111));
      query.writeUInt16BE(0x8100, 2);
      query.writeUInt16BE(1, 6);
      const badTxt = Buffer.from([
        0xc0, 12, 0, 16, 0, 1, 0, 0, 0, 0, 0, 3, 10, 111, 107,
      ]);
      expect(() =>
        decodeDnsPacket(Buffer.concat([query, badTxt]), bufferFactory),
      ).toThrow("Buffer overflow");
    });
  });
});

import type { Buffer as NodeBuffer } from "buffer";
import type { DecodedPacket } from "dns-packet";
import * as dns from "dns-packet";

export type BufferLike = Uint8Array & {
  readUInt16BE?: (offset: number) => number;
  writeUInt16BE?: (value: number, offset: number) => void;
};

export type BufferFactory = {
  alloc(size: number): BufferLike;
  concat(chunks: BufferLike[]): BufferLike;
  from(data: Uint8Array | ArrayBuffer | ArrayLike<number>): BufferLike;
};

type TxtResponseValidationOptions = {
  expectedQueryId: number;
  expectedQueryName: string;
  expectedPort: number;
  expectedServer: string;
  sourceAddress?: string;
  sourcePort?: number;
};

type DecodedAnswer = NonNullable<DecodedPacket["answers"]>[number];
type MatchingTxtAnswer = DecodedAnswer & {
  data?: unknown;
  name: string;
  type: "TXT";
  class: "IN";
};
type DecodedPacketFlagFields = DecodedPacket & {
  flag_qr?: unknown;
  flag_tc?: unknown;
  opcode?: unknown;
};

const DNS_FLAG_QR = 0x8000;
const DNS_FLAG_TC = 0x0200;
const DNS_OPCODE_MASK = 0x7800;
const DNS_RCODE_MASK = 0x000f;
const DNS_CLASS_FLUSH_MASK = 0x8000;
const DNS_CLASS_VALUE_MASK = 0x7fff;

const OPCODE_NAMES = [
  "QUERY",
  "IQUERY",
  "STATUS",
  "OPCODE_3",
  "NOTIFY",
  "UPDATE",
  "OPCODE_6",
  "OPCODE_7",
  "OPCODE_8",
  "OPCODE_9",
  "OPCODE_10",
  "OPCODE_11",
  "OPCODE_12",
  "OPCODE_13",
  "OPCODE_14",
  "OPCODE_15",
] as const;

const RCODE_NAMES = [
  "NOERROR",
  "FORMERR",
  "SERVFAIL",
  "NXDOMAIN",
  "NOTIMP",
  "REFUSED",
  "YXDOMAIN",
  "YXRRSET",
  "NXRRSET",
  "NOTAUTH",
  "NOTZONE",
  "RCODE_11",
  "RCODE_12",
  "RCODE_13",
  "RCODE_14",
  "RCODE_15",
] as const;

type DnsPacketInternal = typeof dns & {
  question: {
    decode: ((buffer: NodeBuffer, offset: number) => unknown) & {
      bytes: number;
    };
  };
  answer: {
    decode: ((buffer: NodeBuffer, offset: number) => unknown) & {
      bytes: number;
    };
  };
};

const UTF8_DECODER =
  typeof TextDecoder !== "undefined" ? new TextDecoder("utf-8") : null;
const normalizeQuestionName = (value: string): string => {
  let end = value.length;
  while (end > 0 && value.charCodeAt(end - 1) === 46) end--;
  let needsNormalization = end !== value.length;
  for (let i = 0; i < end; i++) {
    const code = value.charCodeAt(i);
    if ((code >= 65 && code <= 90) || code <= 32 || code === 127) {
      needsNormalization = true;
      break;
    }
  }
  return needsNormalization ? value.slice(0, end).trim().toLowerCase() : value;
};

const isIPv4Address = (value: string): boolean => {
  let dots = 0,
    digits = 0;
  for (let i = 0; i < value.length; i++) {
    const c = value.charCodeAt(i);
    if (c === 46) {
      if (digits === 0 || digits > 3) return false;
      dots++;
      digits = 0;
    } else if (c >= 48 && c <= 57) digits++;
    else return false;
  }
  return dots === 3 && digits > 0 && digits <= 3;
};

const isTxtAnswerForQuery = (
  answer: DecodedAnswer,
  expectedNormalizedQueryName: string,
): answer is MatchingTxtAnswer => {
  if (answer.type !== "TXT" || answer.class !== "IN") return false;
  // Unicast DNS on port 53 requires exact class IN (0x0001); reject mDNS cache-flush (0x8001).
  if ((answer as { flush?: boolean }).flush === true) return false;
  return (
    answer.name === expectedNormalizedQueryName ||
    (typeof answer.name === "string" &&
      normalizeQuestionName(answer.name) === expectedNormalizedQueryName)
  );
};

const toUint8Array = (value: unknown): Uint8Array | null => {
  if (value instanceof Uint8Array) return value;
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  if (ArrayBuffer.isView(value) && value.buffer) {
    // SECURITY: Respect the view's bounds. Copying the whole backing buffer
    // could expose unrelated bytes (or wrong data) when the view is a slice.
    return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  }
  if (value && typeof value === "object" && "length" in value) {
    const arrayLike = value as ArrayLike<number>;
    return new Uint8Array(arrayLike);
  }
  return null;
};

const toNodeBuffer = (
  data: Uint8Array,
  bufferFactory?: Pick<BufferFactory, "from"> | null,
): NodeBuffer => {
  if (typeof (data as BufferLike).readUInt16BE === "function")
    return data as unknown as NodeBuffer;
  if (bufferFactory && typeof bufferFactory.from === "function") {
    return bufferFactory.from(data) as unknown as NodeBuffer;
  }
  return data as unknown as NodeBuffer;
};

const getDecodedRcode = (decoded: DecodedPacket): string | undefined => {
  const record = decoded as { rcode?: unknown };
  return typeof record.rcode === "string" ? record.rcode : undefined;
};

const safeDecodeBytes = (
  bytes: unknown,
  bufferFactory?: Pick<BufferFactory, "from"> | null,
): string => {
  const asUint8 = toUint8Array(bytes);
  if (!asUint8) return "";
  // Prefer TextDecoder first so single-string Buffer slices and concatenated
  // multi-string Uint8Arrays use identical WHATWG UTF-8 semantics (BOM
  // handling and incomplete sequence replacement) without copying.
  try {
    if (UTF8_DECODER) return UTF8_DECODER.decode(asUint8);
  } catch {}
  try {
    return toNodeBuffer(asUint8, bufferFactory).toString("utf8");
  } catch {}
  try {
    let out = "";
    for (let i = 0; i < asUint8.length; i++) {
      const byte = asUint8[i];
      if (byte === undefined) continue;
      out += String.fromCharCode(byte);
    }
    return out;
  } catch {
    return "";
  }
};

// A server may split a TXT RR into 255-byte character-strings at any byte, so a
// multibyte character can straddle two strings. Join the bytes of one RR before
// decoding; decoding each string separately turns both halves into U+FFFD.
const joinTxtCharacterStrings = (
  strings: readonly unknown[],
  bufferFactory?: Pick<BufferFactory, "from"> | null,
): string => {
  if (strings.length === 0) return "";
  if (strings.length === 1) {
    const single = strings[0];
    if (typeof single === "string") return single;
    const chunk = toUint8Array(single);
    return chunk ? safeDecodeBytes(chunk, bufferFactory) : "";
  }
  const chunks: Uint8Array[] = [];
  let totalLength = 0;
  for (let i = 0; i < strings.length; i++) {
    const value = strings[i];
    const chunk = typeof value === "string" ? null : toUint8Array(value);
    if (!chunk) return strings.join("");
    chunks.push(chunk);
    totalLength += chunk.length;
  }
  const joined = new Uint8Array(totalLength);
  let offset = 0;
  for (let i = 0; i < chunks.length; i++) {
    const chunk = chunks[i]!;
    joined.set(chunk, offset);
    offset += chunk.length;
  }
  return safeDecodeBytes(joined, bufferFactory);
};

export function matchesUdpResponseHeader(
  data: Uint8Array,
  expectedQueryId: number,
): boolean {
  if (data.length < 12) return false;
  const id = (data[0]! << 8) | data[1]!;
  if (id !== expectedQueryId) return false;
  const flags = (data[2]! << 8) | data[3]!;
  if ((flags & DNS_FLAG_QR) === 0) return false;
  if ((flags & DNS_OPCODE_MASK) !== 0) return false;
  if ((flags & DNS_FLAG_TC) !== 0) return false;
  if ((flags & DNS_RCODE_MASK) !== 0) return false;
  const qdCount = (data[4]! << 8) | data[5]!;
  const anCount = (data[6]! << 8) | data[7]!;
  return qdCount === 1 && anCount > 0;
}

const decodeAsciiLabel = (
  data: Uint8Array,
  start: number,
  length: number,
): string => {
  const codes: number[] = [];
  for (let i = 0; i < length; i++) {
    codes.push(data[start + i]!);
  }
  return String.fromCharCode(...codes);
};

// Single-pass wire validation + decoding: enforces the app's ASCII hostname
// label contract, backward-only compression pointer limits (<= 10 jumps,
// <= 255 expanded wire bytes), and exact RDLENGTH consumption without
// decoding the packet twice through dns-packet.
export function decodeDnsPacket(
  data: Uint8Array,
  bufferFactory?: Pick<BufferFactory, "from"> | null,
): DecodedPacket {
  const buffer = toNodeBuffer(data, bufferFactory);
  const length = buffer.length;
  if (length < 12) throw new Error("Truncated DNS header");

  const word = (offset: number): number => {
    if (offset + 2 > length) throw new Error("Truncated DNS packet");
    return (buffer[offset]! << 8) | buffer[offset + 1]!;
  };

  let firstQuestionName: string | null = null;
  let firstQuestionJumps = 0;

  const decodeWireName = (
    start: number,
    requireHostnameBytes: boolean,
  ): { name: string; nextOffset: number; jumps: number } => {
    // Fast path for the overwhelmingly common case: answer owner name is a
    // direct compression pointer (0xC0 0x0C) to the validated first question
    // at offset 12.
    if (
      firstQuestionName !== null &&
      firstQuestionJumps <= 9 &&
      start > 12 &&
      start + 1 < length &&
      buffer[start] === 0xc0 &&
      buffer[start + 1] === 0x0c
    ) {
      return {
        name: firstQuestionName,
        nextOffset: start + 2,
        jumps: firstQuestionJumps + 1,
      };
    }

    let offset = start;
    let maxPointerTarget = start;
    let end: number | undefined;
    let expandedLength = 1;
    let jumps = 0;
    const labels: string[] = [];

    while (true) {
      const labelLen = buffer[offset++];
      if (labelLen === undefined) throw new Error("Truncated DNS name");
      if (labelLen === 0) {
        return {
          name: labels.length === 0 ? "." : labels.join("."),
          nextOffset: end ?? offset,
          jumps,
        };
      }
      if ((labelLen & 0xc0) === 0xc0) {
        if (++jumps > 10)
          throw new Error("DNS name exceeds 10 compression jumps");
        const target = word(offset - 1) & 0x3fff;
        // RFC 1035 §4.1.4: pointers must point strictly before the start of the
        // current name segment (and strictly backwards across chained jumps).
        if (target < 12 || target >= maxPointerTarget)
          throw new Error("Invalid DNS name pointer");
        maxPointerTarget = target;
        end ??= offset + 1;
        offset = target;
        continue;
      }
      if (labelLen > 63 || offset + labelLen > length)
        throw new Error("Invalid DNS label length");
      expandedLength += labelLen + 1;
      if (expandedLength > 255) throw new Error("DNS name exceeds 255 bytes");

      if (requireHostnameBytes) {
        for (let i = 0; i < labelLen; i++) {
          const byte = buffer[offset + i]!;
          if (!(
            byte === 45 ||
            (byte >= 48 && byte <= 57) ||
            (byte >= 65 && byte <= 90) ||
            (byte >= 97 && byte <= 122)
          )) {
            throw new Error("DNS label contains non-hostname bytes");
          }
        }
        labels.push(decodeAsciiLabel(buffer, offset, labelLen));
      } else {
        let isAscii = true;
        for (let i = 0; i < labelLen; i++) {
          if (buffer[offset + i]! >= 128) {
            isAscii = false;
            break;
          }
        }
        labels.push(
          isAscii
            ? decodeAsciiLabel(buffer, offset, labelLen)
            : safeDecodeBytes(
                buffer.subarray(offset, offset + labelLen),
                bufferFactory,
              ),
        );
      }
      offset += labelLen;
    }
  };

  const id = word(0);
  const rawFlags = word(2);
  const qdCount = word(4);
  const anCount = word(6);
  const nsCount = word(8);
  const arCount = word(10);

  const dnsInternal = dns as DnsPacketInternal;
  const questionDecoder = dnsInternal.question.decode;
  const recordDecoder = dnsInternal.answer.decode;

  let offset = 12;
  const questions: NonNullable<DecodedPacket["questions"]> = [];
  for (let i = 0; i < qdCount; i++) {
    const qStart = offset;
    const decodedName = decodeWireName(offset, true);
    offset = decodedName.nextOffset + 4;
    if (offset > length) throw new Error("Truncated DNS question");
    if (i === 0 && qStart === 12) {
      firstQuestionName = decodedName.name;
      firstQuestionJumps = decodedName.jumps;
    }
    const qtype = word(decodedName.nextOffset);
    const qclass = word(decodedName.nextOffset + 2);
    if (qtype === 16 && qclass === 1) {
      questions.push({
        name: decodedName.name,
        type: "TXT",
        class: "IN",
      });
    } else {
      questions.push(
        questionDecoder(buffer, qStart) as NonNullable<
          DecodedPacket["questions"]
        >[number],
      );
    }
  }

  const decodeSection = (
    count: number,
    requireHostnameBytes: boolean,
  ): NonNullable<DecodedPacket["answers"]> => {
    const section: NonNullable<DecodedPacket["answers"]> = [];
    for (let i = 0; i < count; i++) {
      const start = offset;
      const decodedName = decodeWireName(offset, requireHostnameBytes);
      const headerOffset = decodedName.nextOffset;
      if (headerOffset + 10 > length) throw new Error("Truncated DNS answer");
      const rrType = word(headerOffset);
      const rrClassRaw = word(headerOffset + 2);
      const rdLength = word(headerOffset + 8);
      const rdataStart = headerOffset + 10;
      const recordEnd = rdataStart + rdLength;
      if (recordEnd > length) throw new Error("Truncated DNS answer");

      const rrClass = rrClassRaw & DNS_CLASS_VALUE_MASK;
      if (rrType === 16 && rrClass === 1) {
        // Direct single-pass TXT IN decode with strict RDLENGTH bounds check.
        const chunks: Uint8Array[] = [];
        let p = rdataStart;
        while (p < recordEnd) {
          const txtLen = buffer[p++]!;
          if (p + txtLen > recordEnd) {
            throw new Error("Buffer overflow");
          }
          chunks.push(buffer.subarray(p, p + txtLen));
          p += txtLen;
        }
        const ttl =
          ((buffer[headerOffset + 4]! << 24) |
            (buffer[headerOffset + 5]! << 16) |
            (buffer[headerOffset + 6]! << 8) |
            buffer[headerOffset + 7]!) >>>
          0;
        section.push({
          name: decodedName.name,
          type: "TXT",
          ttl,
          class: "IN",
          flush: (rrClassRaw & DNS_CLASS_FLUSH_MASK) !== 0,
          data: chunks,
        } as unknown as DecodedAnswer);
      } else {
        // Non-TXT/non-IN records delegate to dns-packet's codec once and verify
        // exact RDLENGTH consumption so malformed records cannot hide owners.
        const decodedRecord = recordDecoder(
          buffer.subarray(0, recordEnd),
          start,
        );
        if (recordDecoder.bytes !== recordEnd - start) {
          throw new Error("DNS record length mismatch");
        }
        section.push(decodedRecord as DecodedAnswer);
      }
      offset = recordEnd;
    }
    return section;
  };

  const answers = decodeSection(anCount, true);
  const authorities = decodeSection(nsCount, false);
  const additionals = decodeSection(arCount, false);

  return {
    id,
    type: (rawFlags & DNS_FLAG_QR) !== 0 ? "response" : "query",
    flags: rawFlags & 0x7fff,
    flag_qr: ((rawFlags >>> 15) & 0x1) === 1,
    opcode: OPCODE_NAMES[(rawFlags >>> 11) & 0x0f] ?? "QUERY",
    flag_aa: ((rawFlags >>> 10) & 0x1) === 1,
    flag_tc: ((rawFlags >>> 9) & 0x1) === 1,
    flag_rd: ((rawFlags >>> 8) & 0x1) === 1,
    flag_ra: ((rawFlags >>> 7) & 0x1) === 1,
    flag_z: ((rawFlags >>> 6) & 0x1) === 1,
    flag_ad: ((rawFlags >>> 5) & 0x1) === 1,
    flag_cd: ((rawFlags >>> 4) & 0x1) === 1,
    rcode: RCODE_NAMES[rawFlags & DNS_RCODE_MASK] ?? "NOERROR",
    questions,
    answers,
    authorities,
    additionals,
  } as unknown as DecodedPacket;
}

export function encodeTxtDnsQuery(
  queryName: string,
  queryId: number,
): Uint8Array {
  if (queryName.length === 0) {
    throw new Error("DNS query name cannot be empty");
  }
  const query = new Uint8Array(queryName.length + 18);
  query[0] = (queryId >> 8) & 0xff;
  query[1] = queryId & 0xff;
  query[2] = 0x01;
  query[5] = 0x01;
  let offset = 13;
  let labelOffset = 12;
  for (let i = 0; i < queryName.length; i++) {
    const code = queryName.charCodeAt(i);
    if (code > 127) {
      throw new Error("DNS query name must be ASCII");
    }
    if (code === 46) {
      const labelLength = offset - labelOffset - 1;
      if (labelLength === 0) {
        throw new Error("DNS query name contains an empty label");
      }
      if (labelLength > 63) {
        throw new Error(`DNS label exceeds 63 bytes: ${labelLength}`);
      }
      query[labelOffset] = labelLength;
      labelOffset = offset++;
    } else {
      query[offset++] = code;
    }
  }
  const labelLength = offset - labelOffset - 1;
  if (labelLength === 0) {
    throw new Error("DNS query name contains an empty label");
  }
  if (labelLength > 63) {
    throw new Error(`DNS label exceeds 63 bytes: ${labelLength}`);
  }
  const expandedQNameLength = offset - 12 + 1;
  if (expandedQNameLength > 255) {
    throw new Error(`DNS query name exceeds 255 bytes: ${expandedQNameLength}`);
  }
  query[labelOffset] = labelLength;
  query[offset + 1] = 0x00;
  query[offset + 2] = 0x10;
  query[offset + 4] = 0x01;
  return query;
}

export function createTcpTxtDnsQueryFrame(
  queryName: string,
  queryId: number,
  bufferFactory: BufferFactory,
): BufferLike {
  // RFC 1035 4.2.2: a TCP DNS message is the UDP wire format prefixed with a
  // 2-byte big-endian length. Reuse encodeTxtDnsQuery instead of duplicating
  // the label-encoding loop with shifted offsets.
  const query = encodeTxtDnsQuery(queryName, queryId);
  const frame = bufferFactory.alloc(query.length + 2);
  frame[0] = (query.length >> 8) & 0xff;
  frame[1] = query.length & 0xff;
  frame.set(query, 2);
  return frame;
}

export function readTcpFrameLength(frame: BufferLike): number {
  const high = frame[0] ?? 0;
  const low = frame[1] ?? 0;
  return (high << 8) | low;
}

export function validateDecodedDnsResponseForTxt(
  decoded: DecodedPacket,
  options: TxtResponseValidationOptions,
  checkAnswerMatch = true,
): string {
  if (decoded.id !== options.expectedQueryId) {
    throw new Error(
      `DNS response ID mismatch (expected ${options.expectedQueryId}, got ${decoded.id}) - possible spoofing attempt`,
    );
  }

  const decodedFlags = decoded as DecodedPacketFlagFields;
  const flags = typeof decoded.flags === "number" ? decoded.flags : 0;
  const hasQrFlag =
    (flags & DNS_FLAG_QR) !== 0 ||
    decoded.type === "response" ||
    decodedFlags.flag_qr === true;
  if (!hasQrFlag) {
    throw new Error("DNS response missing QR flag");
  }

  const opcode =
    typeof decodedFlags.opcode === "string"
      ? decodedFlags.opcode
      : (flags & DNS_OPCODE_MASK) >>> 11;
  if (opcode !== 0 && opcode !== "QUERY") {
    throw new Error("DNS response opcode not standard query");
  }

  if ((flags & DNS_FLAG_TC) !== 0 || decodedFlags.flag_tc === true) {
    throw new Error("DNS response truncated (TC=1)");
  }

  const rcode = getDecodedRcode(decoded);
  if (rcode && rcode !== "NOERROR") {
    throw new Error(`DNS query failed with rcode: ${rcode}`);
  }

  const questions = Array.isArray(decoded.questions) ? decoded.questions : [];
  if (questions.length !== 1) {
    throw new Error(`DNS response QDCOUNT=${questions.length}`);
  }

  let expectedNormalizedQueryName = options.expectedQueryName;
  const question = questions[0];
  if (question?.name !== expectedNormalizedQueryName) {
    expectedNormalizedQueryName = normalizeQuestionName(
      expectedNormalizedQueryName,
    );
    const questionName =
      question?.name === expectedNormalizedQueryName
        ? expectedNormalizedQueryName
        : typeof question?.name === "string"
          ? normalizeQuestionName(question.name)
          : "";
    if (questionName !== expectedNormalizedQueryName)
      throw new Error("DNS response question name mismatch");
  }
  if (question?.type !== "TXT" || question?.class !== "IN") {
    throw new Error("DNS response question type/class mismatch");
  }

  if (
    options.sourcePort !== undefined &&
    options.sourcePort !== options.expectedPort
  ) {
    throw new Error(
      `DNS response from unexpected source port: ${String(options.sourcePort)}`,
    );
  }

  if (
    typeof options.sourceAddress === "string" &&
    isIPv4Address(options.expectedServer) &&
    options.sourceAddress !== options.expectedServer
  ) {
    throw new Error(
      `DNS response from unexpected source address: ${options.sourceAddress}`,
    );
  }

  const answers = Array.isArray(decoded.answers) ? decoded.answers : [];
  if (answers.length === 0) {
    throw new Error("No TXT records found");
  }
  if (checkAnswerMatch) {
    let matched = false;
    for (const answer of answers) {
      if (isTxtAnswerForQuery(answer, expectedNormalizedQueryName)) {
        if (Array.isArray(answer.data) && answer.data.length === 0) {
          throw new Error("DNS TXT RDATA is empty");
        }
        matched = true;
      }
    }
    if (!matched) throw new Error("No matching TXT records found");
  }
  return expectedNormalizedQueryName;
}

export function extractTxtRecordsFromDecodedResponse(
  decoded: DecodedPacket,
  validation: TxtResponseValidationOptions,
  bufferFactory?: Pick<BufferFactory, "from"> | null,
): string[] {
  const expectedNormalizedQueryName = validateDecodedDnsResponseForTxt(
    decoded,
    validation,
    false,
  );

  const records: string[] = [];
  for (const answer of decoded.answers ?? []) {
    if (!isTxtAnswerForQuery(answer, expectedNormalizedQueryName)) continue;
    // RFC 1035 §3.3.14: matching TXT RDATA must carry >= 1 character-string
    // (RDLENGTH=0 yields empty array [], whereas a valid 0-byte character-string
    // RDLENGTH=1 [0x00] yields [Uint8Array(0)]).
    if (Array.isArray(answer.data) && answer.data.length === 0) {
      throw new Error("DNS TXT RDATA is empty");
    }
    const record = Array.isArray(answer.data)
      ? joinTxtCharacterStrings(answer.data, bufferFactory)
      : answer.data instanceof Uint8Array ||
          (answer.data != null &&
            typeof answer.data === "object" &&
            "length" in answer.data)
        ? safeDecodeBytes(answer.data as Uint8Array, bufferFactory)
        : answer.data
          ? answer.data.toString()
          : "";
    if (record.length > 0) records.push(record);
  }
  if (records.length === 0) throw new Error("No matching TXT records found");
  return records;
}

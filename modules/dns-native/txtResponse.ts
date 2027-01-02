import { DNS_CONSTANTS } from "./constants";

export enum DNSErrorType {
  PLATFORM_UNSUPPORTED = "PLATFORM_UNSUPPORTED",
  NETWORK_UNAVAILABLE = "NETWORK_UNAVAILABLE",
  DNS_SERVER_UNREACHABLE = "DNS_SERVER_UNREACHABLE",
  INVALID_RESPONSE = "INVALID_RESPONSE",
  TIMEOUT = "TIMEOUT",
  PERMISSION_DENIED = "PERMISSION_DENIED",
  DNS_QUERY_FAILED = "DNS_QUERY_FAILED",
}

export class DNSError extends Error {
  constructor(
    public readonly type: DNSErrorType,
    message: string,
    public override readonly cause?: Error,
  ) {
    super(message);
    this.name = "DNSError";
  }
}

// SECURITY: Inbound response sanitization.
// Strips C0/C1 control characters (keeping \n and \t), invisible directional
// marks (ALM U+061C, ZWSP U+200B, LRM/RLM U+200E-U+200F, WJ U+2060, BOM U+FEFF),
// Unicode bidirectional overrides/isolates (U+202A-U+202E, U+2066-U+2069), and
// stray Unicode tag characters (U+E0000-U+E007F) outside the three standard
// RGI subdivision flags (gbeng, gbsct, gbwls). Preserves U+200C (ZWNJ) and
// U+200D (ZWJ) required by Persian and joined emoji. Applied at the
// multipart-parse choke point below and again on the final response in
// DNSService.queryLLM so every transport is covered.
const UNSAFE_RESPONSE_CHARS_REGEX =
  // eslint-disable-next-line no-control-regex
  /[\u0000-\u0008\u000B-\u001F\u007F-\u009F\u061C\u200B\u200E\u200F\u202A-\u202E\u2060\u2066-\u2069\uFEFF]/g;
const UNICODE_TAG_SEQUENCE_REGEX =
  /(\u{1F3F4}\u{E0067}\u{E0062}(?:\u{E0065}\u{E006E}\u{E0067}|\u{E0073}\u{E0063}\u{E0074}|\u{E0077}\u{E006C}\u{E0073})\u{E007F})|[\u{E0000}-\u{E007F}]+/gu;

export function sanitizeLLMResponseText(text: string): string {
  return text
    .replace(UNSAFE_RESPONSE_CHARS_REGEX, "")
    .replace(
      UNICODE_TAG_SEQUENCE_REGEX,
      (_, validFlag?: string) => validFlag ?? "",
    );
}

const isAsciiWhitespace = (c: number): boolean =>
  c === 0x20 || (c >= 0x09 && c <= 0x0d);

const isBlankText = (value: string): boolean => {
  for (let i = 0, len = value.length; i < len; i++) {
    const c = value.charCodeAt(i);
    if (!isAsciiWhitespace(c)) {
      return c > 127 ? value.trim().length === 0 : false;
    }
  }
  return true;
};

const MULTIPART_FALLBACK_REGEX = /^\s*(\d+)\/(\d+):(.*)$/s;

/**
 * Parse multi-part TXT responses (format: "1/3:", "2/3:", etc.).
 *
 * Single canonical implementation shared by the native transport
 * (NativeDNS.parseMultiPartResponse) and the JS UDP/TCP transports
 * (dnsService.parseTXTResponse, which wraps DNSError into plain Error at the
 * boundary).
 *
 * Behavior:
 * - If all non-empty records are plain (no "n/N:" prefix), concatenate them in order
 * - If all non-empty records are multipart, require a complete set [1..N] and join in order
 * - Reject responses that mix plain and multipart records
 * - Reject multipart sets declaring more than DNS_CONSTANTS.MAX_TXT_PARTS parts
 * - Throw DNSError(INVALID_RESPONSE) on empty input or incomplete/inconsistent sets
 * - Sanitize the assembled text (control/bidi characters) before returning
 */
export function parseMultiPartTXTResponse(txtRecords: string[]): string {
  if (txtRecords.length === 0) {
    throw new DNSError(
      DNSErrorType.INVALID_RESPONSE,
      "No TXT records to parse",
    );
  }

  type Part = { partNumber: number; totalParts: number; content: string };
  const parts: Part[] = [];
  const plainParts: string[] = [];
  let plainLength = 0;

  for (let idx = 0; idx < txtRecords.length; idx++) {
    const rawValue = String(txtRecords[idx] ?? "");
    const len = rawValue.length;
    if (len === 0) {
      continue;
    }

    let pos = 0;
    while (pos < len && isAsciiWhitespace(rawValue.charCodeAt(pos))) {
      pos++;
    }
    if (pos === len) {
      continue;
    }

    let parsedPart: Part | null = null;
    const firstCode = rawValue.charCodeAt(pos);
    if (firstCode >= 48 && firstCode <= 57) {
      let partNumber = 0;
      const numStart = pos;
      while (pos < len) {
        const c = rawValue.charCodeAt(pos);
        if (c < 48 || c > 57) break;
        partNumber = partNumber * 10 + (c - 48);
        pos++;
      }
      if (pos > numStart && pos < len && rawValue.charCodeAt(pos) === 47) {
        pos++;
        let totalParts = 0;
        const totalStart = pos;
        while (pos < len) {
          const c = rawValue.charCodeAt(pos);
          if (c < 48 || c > 57) break;
          totalParts = totalParts * 10 + (c - 48);
          pos++;
        }
        if (pos > totalStart && pos < len && rawValue.charCodeAt(pos) === 58) {
          parsedPart = {
            partNumber,
            totalParts,
            content: rawValue.slice(pos + 1),
          };
        }
      }
    } else if (firstCode > 127) {
      if (rawValue.trim().length === 0) {
        continue;
      }
      const match = rawValue.match(MULTIPART_FALLBACK_REGEX);
      if (match && match[1] && match[2] && match[3] !== undefined) {
        parsedPart = {
          partNumber: parseInt(match[1], 10),
          totalParts: parseInt(match[2], 10),
          content: match[3],
        };
      }
    }

    if (parsedPart !== null) {
      parts.push(parsedPart);
    } else {
      plainParts.push(rawValue);
      plainLength += len;
    }
  }

  if (plainParts.length > 0) {
    if (parts.length > 0) {
      throw new DNSError(
        DNSErrorType.INVALID_RESPONSE,
        "Mixed plain and multipart TXT records",
      );
    }
    if (plainLength > DNS_CONSTANTS.MAX_TXT_RESPONSE_CHARS) {
      throw new DNSError(
        DNSErrorType.INVALID_RESPONSE,
        `TXT response has ${plainLength} characters, exceeding maximum response size of ${DNS_CONSTANTS.MAX_TXT_RESPONSE_CHARS}`,
      );
    }
    const plainResponse =
      plainParts.length === 1 ? plainParts[0]! : plainParts.join("");
    const sanitizedResponse = sanitizeLLMResponseText(plainResponse);
    if (isBlankText(sanitizedResponse)) {
      throw new DNSError(
        DNSErrorType.INVALID_RESPONSE,
        "Received empty response",
      );
    }
    return sanitizedResponse;
  }

  if (parts.length === 0) {
    throw new DNSError(
      DNSErrorType.INVALID_RESPONSE,
      "No TXT records to parse",
    );
  }

  const firstPart = parts[0];
  if (!firstPart) {
    throw new DNSError(
      DNSErrorType.INVALID_RESPONSE,
      "No TXT records to parse",
    );
  }
  const expectedTotal = firstPart.totalParts;

  if (expectedTotal <= 0) {
    throw new DNSError(
      DNSErrorType.INVALID_RESPONSE,
      `Incomplete multi-part response: invalid total parts ${expectedTotal}`,
    );
  }

  // SECURITY: Explicit cap on declared part counts. Without this, a record like
  // "1/999999999999999:" previously relied on an incidental RangeError from a
  // huge array allocation instead of a deliberate validation failure.
  if (expectedTotal > DNS_CONSTANTS.MAX_TXT_PARTS) {
    throw new DNSError(
      DNSErrorType.INVALID_RESPONSE,
      `Multi-part response declares ${expectedTotal} parts, exceeding the maximum of ${DNS_CONSTANTS.MAX_TXT_PARTS}`,
    );
  }

  const byPart = Array.from<string | undefined>({ length: expectedTotal });
  let receivedParts = 0;
  let totalChars = 0;

  for (let i = 0; i < parts.length; i++) {
    const part = parts[i]!;
    if (part.totalParts !== expectedTotal) {
      throw new DNSError(
        DNSErrorType.INVALID_RESPONSE,
        `Inconsistent multi-part response: expected ${expectedTotal} total parts but received ${part.totalParts} for part ${part.partNumber}`,
      );
    }

    if (part.partNumber < 1 || part.partNumber > expectedTotal) {
      throw new DNSError(
        DNSErrorType.INVALID_RESPONSE,
        `Invalid multi-part index ${part.partNumber} for total ${expectedTotal}`,
      );
    }

    const index = part.partNumber - 1;
    const existing = byPart[index];
    if (existing !== undefined) {
      if (existing === part.content) {
        // Harmless retransmission; skip duplicates with identical payloads
        continue;
      }
      throw new DNSError(
        DNSErrorType.INVALID_RESPONSE,
        `Conflicting content for part ${part.partNumber}: duplicate part payload differs`,
      );
    }
    byPart[index] = part.content;
    totalChars += part.content.length;
    receivedParts++;
  }

  if (receivedParts !== expectedTotal) {
    throw new DNSError(
      DNSErrorType.INVALID_RESPONSE,
      `Incomplete multi-part response: got ${receivedParts} parts, expected ${expectedTotal}`,
    );
  }

  if (totalChars > DNS_CONSTANTS.MAX_TXT_RESPONSE_CHARS) {
    throw new DNSError(
      DNSErrorType.INVALID_RESPONSE,
      `Multi-part TXT response has ${totalChars} characters, exceeding maximum response size of ${DNS_CONSTANTS.MAX_TXT_RESPONSE_CHARS}`,
    );
  }

  const fullResponse = byPart.join("");
  const sanitizedResponse = sanitizeLLMResponseText(fullResponse);
  if (isBlankText(sanitizedResponse)) {
    throw new DNSError(
      DNSErrorType.INVALID_RESPONSE,
      "Received empty response",
    );
  }
  return sanitizedResponse;
}

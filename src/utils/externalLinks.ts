import { Linking } from "react-native";
import { devWarn } from "./devLog";

const ALLOWED_EXTERNAL_PROTOCOLS = new Set(["https:", "mailto:"]);
// oxlint-disable-next-line eslint/no-control-regex -- rejects C0/DEL control chars stripped by WHATWG URL parsing.
const ASCII_CONTROL_CHAR_REGEX = /[\u0000-\u001F\u007F]/;
const ASCII_VISIBLE_HOST_REGEX = /^[\x21-\x7E]+$/;
const MAILTO_FORBIDDEN_ADDRESS_CHARS_REGEX = /[\s<>]/;
const MAILTO_FORBIDDEN_LOCAL_CHARS_REGEX = /[% ,;?#<>]/;
const MAILTO_ENCODED_CONTROL_REGEX = /%(?:0[0-9a-f]|1[0-9a-f]|7f)/i;

function isValidHttpsAuthority(url: string): boolean {
  if (!/^https:\/\//i.test(url)) {
    return false;
  }
  const afterScheme = url.slice(8);
  const authorityEnd = afterScheme.search(/[/?#]/);
  const authority =
    authorityEnd === -1 ? afterScheme : afterScheme.slice(0, authorityEnd);
  return (
    authority.length > 0 &&
    !authority.includes("%") &&
    ASCII_VISIBLE_HOST_REGEX.test(authority)
  );
}

function isValidMailtoTarget(address: string, search: string): boolean {
  if (
    address.includes("://") ||
    MAILTO_FORBIDDEN_ADDRESS_CHARS_REGEX.test(address) ||
    MAILTO_ENCODED_CONTROL_REGEX.test(address) ||
    MAILTO_ENCODED_CONTROL_REGEX.test(search)
  ) {
    return false;
  }
  const parts = address.split("@");
  if (parts.length !== 2) {
    return false;
  }
  const [local, domain] = parts;
  return Boolean(
    local &&
    domain &&
    !MAILTO_FORBIDDEN_LOCAL_CHARS_REGEX.test(local) &&
    ASCII_VISIBLE_HOST_REGEX.test(local) &&
    !domain.includes("%") &&
    ASCII_VISIBLE_HOST_REGEX.test(domain),
  );
}

function describeProtocol(url: string): string {
  try {
    return new URL(url).protocol || "unknown";
  } catch {
    return "invalid";
  }
}

export function isAllowedExternalUrl(url: string): boolean {
  // SECURITY: WHATWG parsing reads "\\" as "/" and silently strips ASCII tabs,
  // CR, and LF, whereas Foundation's NSURL and confirmation views can disagree.
  if (
    url.trim() !== url ||
    url.includes("\\") ||
    ASCII_CONTROL_CHAR_REGEX.test(url)
  ) {
    return false;
  }

  try {
    const parsed = new URL(url);
    if (!ALLOWED_EXTERNAL_PROTOCOLS.has(parsed.protocol)) {
      return false;
    }
    if (parsed.protocol === "https:") {
      // SECURITY: reject slashless "https:host", percent-encoded authority bytes
      // (Expo's whatwg-url-minimum percent-decodes hosts without punycode), and
      // any non-ASCII host characters that can render homographs or bidi tricks.
      if (
        !isValidHttpsAuthority(url) ||
        parsed.hostname.length === 0 ||
        !ASCII_VISIBLE_HOST_REGEX.test(parsed.hostname)
      ) {
        return false;
      }
      // SECURITY: reject userinfo. Model output is untrusted, and
      // "https://llm.pieter.com@evil.example/" parses with host "evil.example"
      // while reading as the trusted resolver in a confirmation dialog. Nothing
      // this app legitimately links to carries credentials in the URL.
      if (parsed.username !== "" || parsed.password !== "") {
        return false;
      }
      return true;
    }

    if (parsed.hash !== "") {
      return false;
    }
    return isValidMailtoTarget(parsed.pathname, parsed.search);
  } catch {
    return false;
  }
}

/**
 * The string a confirmation dialog should show for an external URL.
 *
 * Never show the raw href: it is attacker-controlled when it came from model
 * output, and a long or padded URL pushes the real host out of view. This
 * returns the host the tap will actually reach (or full mailto target including
 * query fields such as bcc/body), which is the fact the user approves.
 */
export function describeExternalUrlTarget(url: string): string {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "mailto:"
      ? `mailto:${parsed.pathname}${parsed.search}`
      : `${parsed.protocol}//${parsed.host}`;
  } catch {
    return "invalid";
  }
}

/** Fire-and-forget form for press handlers that don't care about the result. */
export function openExternalLink(url: string): void {
  void openExternalUrl(url);
}

export async function openExternalUrl(url: string): Promise<boolean> {
  if (!isAllowedExternalUrl(url)) {
    devWarn("[ExternalLinks] Blocked unsupported external URL", {
      protocol: describeProtocol(url),
    });
    return false;
  }

  try {
    // Open the serialization that was validated, so the platform cannot
    // re-parse the raw string differently.
    await Linking.openURL(new URL(url).href);
    return true;
  } catch (error) {
    devWarn("[ExternalLinks] Failed to open external URL", {
      protocol: describeProtocol(url),
      error,
    });
    return false;
  }
}

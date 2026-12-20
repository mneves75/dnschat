import { Linking } from "react-native";
import {
  describeExternalUrlTarget,
  isAllowedExternalUrl,
  openExternalUrl,
} from "../src/utils/externalLinks";

describe("external link userinfo spoofing", () => {
  // Model output is untrusted. "https://trusted@evil.example/" parses with
  // host evil.example while reading as the trusted host in a dialog.
  it("rejects URLs carrying userinfo", () => {
    // Positive control first: the same host without userinfo IS allowed, so a
    // pass below cannot come from the whole scheme being blocked.
    expect(isAllowedExternalUrl("https://llm.pieter.com/docs")).toBe(true);

    expect(isAllowedExternalUrl("https://llm.pieter.com@evil.example/")).toBe(
      false,
    );
    // Deliberately single-character userinfo: a realistic-looking
    // "host:password@" literal trips secret scanners on this fixture, and the
    // branch under test only cares that password is non-empty.
    expect(isAllowedExternalUrl("https://a:b@evil.example/")).toBe(false);
    expect(isAllowedExternalUrl("https://user@evil.example/")).toBe(false);
  });

  it("rejects a backslash that URL parsers disagree on", () => {
    // WHATWG parsing treats "\\" as "/" (host llm.pieter.com); Foundation's
    // NSURL, which opens the link on iOS, reads host evil.example instead.
    expect(isAllowedExternalUrl("https://llm.pieter.com\\@evil.example/")).toBe(
      false,
    );
    expect(isAllowedExternalUrl("https://llm.pieter.com\\path")).toBe(false);
  });

  it("rejects ASCII control characters that WHATWG URL parsing silently strips", () => {
    expect(isAllowedExternalUrl("https://llm.pieter.com\n@evil.example/")).toBe(
      false,
    );
    expect(isAllowedExternalUrl("ht\ttps://llm.pieter.com/")).toBe(false);
    expect(isAllowedExternalUrl("https://llm.pieter.com/\rpath")).toBe(false);
    expect(isAllowedExternalUrl("https://llm.pieter.com/\u0000path")).toBe(
      false,
    );
    expect(isAllowedExternalUrl("https://llm.pieter.com/\u007fpath")).toBe(
      false,
    );
  });

  it("opens the normalized URL it validated, not the raw href", async () => {
    const openURL = jest.fn().mockResolvedValue(undefined);
    Linking.openURL = openURL;

    await expect(openExternalUrl("https://LLM.Pieter.com/a b")).resolves.toBe(
      true,
    );
    expect(openURL).toHaveBeenCalledWith("https://llm.pieter.com/a%20b");
  });

  it("rejects percent-encoded/non-ASCII lookalike hosts, slashless https, and spoofed mailto URLs", () => {
    expect(isAllowedExternalUrl("https://llm.pi%D0%B5ter.com/")).toBe(false);
    expect(isAllowedExternalUrl("https://llm.pi\u0435ter.com/")).toBe(false);
    expect(isAllowedExternalUrl("https://llm.pi%65ter.com/")).toBe(false);
    expect(isAllowedExternalUrl("https://llm.pieter.com%20/")).toBe(false);
    expect(isAllowedExternalUrl("https:llm.pieter.com")).toBe(false);
    expect(isAllowedExternalUrl("https://llm.pieter.com/a%20b")).toBe(true);

    expect(isAllowedExternalUrl("mailto:https://llm.pieter.com")).toBe(false);
    expect(isAllowedExternalUrl("mailto:user@pi%D0%B5ter.com")).toBe(false);
    expect(isAllowedExternalUrl("mailto:user@pi\u0435ter.com")).toBe(false);
    expect(isAllowedExternalUrl("mailto:user@")).toBe(false);
    expect(isAllowedExternalUrl("mailto:@example.com")).toBe(false);
    expect(isAllowedExternalUrl("mailto:user%0d%0aBcc:evil@example.com")).toBe(
      false,
    );
    expect(isAllowedExternalUrl("mailto:user%40evil.com@trusted.com")).toBe(
      false,
    );
    expect(isAllowedExternalUrl("mailto:user%2Cevil@example.com")).toBe(false);
    expect(isAllowedExternalUrl("mailto:user%3Fbcc=evil@example.com")).toBe(
      false,
    );
    expect(
      isAllowedExternalUrl(
        "mailto:user@example.com?subject=x%0d%0aBcc:evil@example.com",
      ),
    ).toBe(false);
    expect(
      isAllowedExternalUrl(
        "mailto:support@dnschat.app#x%0d%0aBcc:evil@example.com",
      ),
    ).toBe(false);
    expect(isAllowedExternalUrl("mailto:support@dnschat.app")).toBe(true);
    expect(
      isAllowedExternalUrl(
        "mailto:support@dnschat.app?subject=DNSChat%20Support",
      ),
    ).toBe(true);
    expect(isAllowedExternalUrl("mailto:user@example.com")).toBe(true);
  });

  it("rejects percent-encoded lookalike hosts under Expo's whatwg-url-minimum parser", () => {
    const originalURL = globalThis.URL;
    const { URL: ExpoURL } = require("whatwg-url-minimum") as {
      URL: typeof URL;
    };
    globalThis.URL = ExpoURL;
    try {
      expect(isAllowedExternalUrl("https://llm.pi%D0%B5ter.com/")).toBe(false);
      expect(isAllowedExternalUrl("https://llm.pi%E2%80%AEter.com/")).toBe(
        false,
      );
      expect(isAllowedExternalUrl("https://llm.pieter.com/docs")).toBe(true);
    } finally {
      globalThis.URL = originalURL;
    }
  });

  it("describes the target a tap actually reaches, not the raw href", () => {
    expect(
      describeExternalUrlTarget("https://llm.pieter.com@evil.example/x"),
    ).toBe("https://evil.example");
    expect(
      describeExternalUrlTarget("https://github.com/mneves75/dnschat/issues"),
    ).toBe("https://github.com");
    expect(
      describeExternalUrlTarget(
        "mailto:support@dnschat.app?subject=Hi&bcc=evil@example.com",
      ),
    ).toBe("mailto:support@dnschat.app?subject=Hi&bcc=evil@example.com");
    expect(describeExternalUrlTarget("mailto:support@dnschat.app")).toBe(
      "mailto:support@dnschat.app",
    );
    expect(describeExternalUrlTarget("not a url")).toBe("invalid");
  });

  it("does not open a userinfo URL", async () => {
    const openURL = jest.fn().mockResolvedValue(undefined);
    Linking.openURL = openURL;

    await expect(
      openExternalUrl("https://llm.pieter.com@evil.example/"),
    ).resolves.toBe(false);
    expect(openURL).not.toHaveBeenCalled();

    // Positive control: a clean https URL still opens, proving the assertion
    // above is not passing because openExternalUrl is inert.
    await expect(openExternalUrl("https://llm.pieter.com/")).resolves.toBe(
      true,
    );
    expect(openURL).toHaveBeenCalledTimes(1);
  });
});

describe("external link safety", () => {
  const openURL = jest.fn();

  beforeAll(() => {
    Linking.openURL = openURL;
  });

  beforeEach(() => {
    openURL.mockReset();
    openURL.mockResolvedValue(undefined);
  });

  it("allows only explicit https and mailto URLs", () => {
    expect(isAllowedExternalUrl("https://github.com/mneves75/dnschat")).toBe(
      true,
    );
    expect(
      isAllowedExternalUrl(
        "mailto:support@dnschat.app?subject=DNSChat%20Support",
      ),
    ).toBe(true);
    expect(isAllowedExternalUrl("http://github.com/mneves75/dnschat")).toBe(
      false,
    );
    expect(isAllowedExternalUrl("javascript:alert(1)")).toBe(false);
    expect(isAllowedExternalUrl(" https://github.com/mneves75/dnschat")).toBe(
      false,
    );
  });

  it("does not invoke native URL opening for blocked schemes", async () => {
    await expect(openExternalUrl("javascript:alert(1)")).resolves.toBe(false);

    expect(openURL).not.toHaveBeenCalled();
  });

  it("opens allowed URLs and converts native failures into false", async () => {
    await expect(
      openExternalUrl("https://github.com/mneves75/dnschat"),
    ).resolves.toBe(true);
    expect(openURL).toHaveBeenCalledWith("https://github.com/mneves75/dnschat");

    openURL.mockRejectedValueOnce(new Error("No handler"));
    await expect(
      openExternalUrl("mailto:support@dnschat.app?subject=DNSChat%20Support"),
    ).resolves.toBe(false);
  });
});

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

// The parser has no Network/UIKit dependency. Execute the actual production
// readName body on macOS without needing an iOS build or copying its algorithm.
const swiftTest = process.platform === "darwin" ? describe : describe.skip;

swiftTest("iOS wire-name identity", () => {
  it("preserves label boundaries and folds only ASCII case", () => {
    const source = fs.readFileSync(
      path.resolve(__dirname, "../../ios/DNSResolver.swift"),
      "utf8",
    );
    const start = source.indexOf("    private func encodeDomainName(");
    const end = source.indexOf(
      "    private static func normalizeServerHostInput(",
      start,
    );
    const txtStart = source.indexOf("private func decodeTXTCharacterStrings(");
    const txtEnd = source.indexOf("// MARK: - React Native Bridge Support");
    expect(start).toBeGreaterThan(0);
    expect(end).toBeGreaterThan(start);
    expect(txtStart).toBeGreaterThan(end);
    expect(txtEnd).toBeGreaterThan(txtStart);
    const methods = source
      .slice(start, end)
      .replace(/private func/g, "func")
      .replace(/DNSResolver\./g, "NameParser.")
      .replace(/Self\./g, "NameParser.");
    const txtHelpers = source
      .slice(txtStart, txtEnd)
      .replace(/private func/g, "func");
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), "dns-name-swift-"));
    const harness = `
import Foundation
enum DNSError: Error { case queryFailed(String) }
final class NameParser {
    static let maxLabelLength = 63
    static let maxQNameLength = 255
    static let dnsFlagQR: UInt16 = 0x8000
    static let dnsFlagTC: UInt16 = 0x0200
    static let dnsOpcodeMask: UInt16 = 0x7800
    static let dnsRcodeMask: UInt16 = 0x000F
    static let expectedQDCount = 1
${methods}
}
${txtHelpers}
func wire(_ labels: [String]) -> [UInt8] {
    labels.flatMap { [UInt8($0.utf8.count)] + Array($0.utf8) } + [0]
}
let parser = NameParser()
let expected = "k.llm.pieter.com"
var failures = 0
func check(_ condition: Bool, _ label: String) {
    print("\\(condition ? "PASS" : "FAIL") \\(label)")
    if !condition { failures += 1 }
}
let header = Array<UInt8>(repeating: 0, count: 12)
let ordinary = wire(["K", "LLM", "PIETER", "COM"])
let plain = try parser.readName(bytes: header + ordinary, offset: 12)
check(plain.0 == expected && plain.1 == 12 + ordinary.count, "ASCII case")
let compressed = header + ordinary + [0xC0, 12]
let pointed = try parser.readName(bytes: compressed, offset: 12 + ordinary.count)
check(pointed.0 == expected && pointed.1 == compressed.count, "compression")
let headerPointerRejected: Bool = {
    do {
        _ = try parser.readName(bytes: header + ordinary + [0xC0, 0], offset: 12 + ordinary.count)
        return false
    } catch {
        return true
    }
}()
check(headerPointerRejected, "header pointer rejected")
let forwardPointerRejected: Bool = {
    do {
        _ = try parser.readName(bytes: header + [0xC0, 14] + ordinary, offset: 12)
        return false
    } catch {
        return true
    }
}()
check(forwardPointerRejected, "forward pointer rejected")
let dotted = try parser.readName(bytes: wire([expected]), offset: 0)
check(dotted.0 != expected, "literal dot label")
let unicode = try parser.readName(bytes: wire(["K", "llm", "pieter", "com"]), offset: 0)
check(unicode.0 != expected, "Unicode casefold")
let escaped = try parser.readName(bytes: wire(["k\\\\046llm", "pieter", "com"]), offset: 0)
check(escaped.0 != dotted.0, "escape identity")
// Foreign malformed TXT RR must be ignored when a matching valid TXT RR exists.
var pkt: [UInt8] = [0x12, 0x34, 0x81, 0x80, 0x00, 0x01, 0x00, 0x02, 0x00, 0x00, 0x00, 0x00]
pkt += wire(["k", "llm", "pieter", "com"]) + [0x00, 0x10, 0x00, 0x01]
pkt += wire(["other", "example"]) + [0x00, 0x10, 0x00, 0x01, 0x00, 0x00, 0x00, 0x3C, 0x00, 0x00]
pkt += [0xC0, 0x0C, 0x00, 0x10, 0x00, 0x01, 0x00, 0x00, 0x00, 0x3C, 0x00, 0x03, 0x02, 0x6F, 0x6B]
let parsedTxt = try parser.parseDnsTxtResponse(Data(pkt), expectedTransactionId: 0x1234, expectedQueryName: expected)
check(parsedTxt == ["ok"], "foreign malformed TXT ignored")
// Verify single-pass sanitizer state machine parity and direct wire encoding.
check((try parser.normalizeQueryName("a - ! - b.llm.pieter.com")) == "a-b.llm.pieter.com", "sanitize dash collapse")
check((try parser.normalizeQueryName("--!Hello!--.llm.pieter.com")) == "hello.llm.pieter.com", "sanitize edge trim")
check((try parser.normalizeQueryName("Olá! Qual é a luz?.llm.pieter.com")) == "ola-qual-e-a-luz.llm.pieter.com", "sanitize accented")
check((try parser.normalizeQueryName("clean-label-1.llm.pieter.com")) == "clean-label-1.llm.pieter.com", "sanitize clean fast path")
let encodedDirect = try parser.encodeDomainName("k.llm.pieter.com")
check(Array(encodedDirect) == wire(["k", "llm", "pieter", "com"]), "encodeDomainName wire parity")
let encodeRejectsDirty: Bool = {
    do {
        _ = try parser.encodeDomainName("BAD_LABEL.llm.pieter.com")
        return false
    } catch {
        return true
    }
}()
check(encodeRejectsDirty, "encodeDomainName rejects unnormalized input")
let inflatedAnCountRejected: Bool = {
    // Short forged packet claiming anCount=65535 must fail cleanly without huge pre-allocation.
    var inflated: [UInt8] = [0x12, 0x34, 0x81, 0x80, 0x00, 0x01, 0xFF, 0xFF, 0x00, 0x00, 0x00, 0x00]
    inflated += wire(["k", "llm", "pieter", "com"]) + [0x00, 0x10, 0x00, 0x01]
    do {
        _ = try parser.parseDnsTxtResponse(Data(inflated), expectedTransactionId: 0x1234, expectedQueryName: expected)
        return false
    } catch {
        return true
    }
}()
check(inflatedAnCountRejected, "inflated anCount rejected")
exit(failures == 0 ? 0 : 1)
`;
    try {
      const input = path.join(directory, "main.swift");
      const executable = path.join(directory, "name-test");
      fs.writeFileSync(input, harness);
      const compile = spawnSync(
        "swiftc",
        [
          "-module-cache-path",
          path.join(directory, "cache"),
          input,
          "-o",
          executable,
        ],
        { encoding: "utf8", timeout: 180_000 },
      );
      expect({ status: compile.status, stderr: compile.stderr }).toEqual({
        status: 0,
        stderr: "",
      });
      const run = spawnSync(executable, [], {
        encoding: "utf8",
        timeout: 10_000,
      });
      expect({
        status: run.status,
        stdout: run.stdout,
        stderr: run.stderr,
      }).toEqual({
        status: 0,
        stdout: [
          "PASS ASCII case",
          "PASS compression",
          "PASS header pointer rejected",
          "PASS forward pointer rejected",
          "PASS literal dot label",
          "PASS Unicode casefold",
          "PASS escape identity",
          "PASS foreign malformed TXT ignored",
          "PASS sanitize dash collapse",
          "PASS sanitize edge trim",
          "PASS sanitize accented",
          "PASS sanitize clean fast path",
          "PASS encodeDomainName wire parity",
          "PASS encodeDomainName rejects unnormalized input",
          "PASS inflated anCount rejected",
          "",
        ].join("\n"),
        stderr: "",
      });
    } finally {
      fs.rmSync(directory, { recursive: true, force: true });
    }
  });
});

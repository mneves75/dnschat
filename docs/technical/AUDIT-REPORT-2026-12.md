# Security Audit Report — December 2026

## 1. Scope, Methodology, and Threat Model

- **Target repository:** `chat-dns` (DNSChat — Expo SDK 57, React Native 0.86.3, Hermes, New Architecture, native iOS Swift and Android Java DNS modules, static public site under `site/`).
- **Audited revisions:** Independent read-only audit conducted against commit `60338be` (with incremental check on `76b8ac4` and working tree diffs) by an independent cross-model reviewer (`claude-opus-5-5`, high effort). Fixes and hardening applied on branch `t3/state-machines-perf-security-audit` for release `4.5.0` (build `95`).
- **Standards & lenses:** OWASP MASVS 2.1.0 (`STORAGE`, `CRYPTO`, `AUTH`, `NETWORK`, `PLATFORM`, `CODE`, `RESILIENCE`, `PRIVACY`), plus 12 trust-boundary checks covering native parsers, JS wire framing, encrypted persistence, external link navigation, Markdown rendering, CI/CD workflows, supply chain, and public redaction.
- **Trust boundaries:**
  1. Untrusted DNS TXT responses and Markdown content arriving over plaintext, unauthenticated UDP/TCP port 53 from `llm.pieter.com` or `ch.at`.
  2. Cross-bridge calls between JavaScript and native iOS/Android DNS modules (`configureSanitizer`, `queryTXT`).
  3. Local encrypted chat/log storage (`AsyncStorage` + `expo-secure-store` on native; preview-only browser storage on web).
  4. User taps on rendered links inside `SafeMarkdown` (confirmation dialog and OS URL dispatch).
  5. GitHub Actions build and Pages deployment workflows.

## 2. Executive Summary

| Severity | Found | Fixed in 4.5.0 | Deferred / Accepted |
| --- | --- | --- | --- |
| Critical | 0 | 0 | 0 |
| High | 0 | 0 | 0 |
| Medium | 1 (`F1`) | 1 (`F1`) | 0 |
| Low | 4 (`F2`–`F5`) + 5 hardening (`H1`, `H2`, `H6`, `H7`, `H8`) | `F2`–`F5`, `H2`, `H8` | `H1`, `H6`, `H7` |
| Info | 8 (`H3`–`H5`, `H9`–`H13`) | `H3` | `H4`, `H5`, `H9`–`H13` |

No Critical or High vulnerabilities were found. All five confirmed defects (`F1`–`F5`) and three defense-in-depth hardening items (`H2`, `H3`, `H8`) are fixed for the `4.5.0` (build `95`) release candidate and covered by automated regression checks (including a CI policy test for `H8` and Unicode-seeded checks for `H3`). **Production readiness remains blocked** by two standing external/protocol risks documented in Section 8.

## 3. Confirmed Defects and Applied Fixes

| ID | Severity | MASVS | Location | Defect & Proof | Fix & Regression Verification |
| --- | --- | --- | --- | --- | --- |
| `F1` | Medium | `PLATFORM` | `src/utils/externalLinks.ts`, `src/components/SafeMarkdown.tsx` | Expo's `whatwg-url-minimum` percent-decodes hosts without punycode conversion. Confirmed locally: `new URL("https://llm.pi%D0%B5ter.com/").host` returns Cyrillic `llm.piеter.com`. Slashless `https:host` and encoded bidi chars also bypassed Node's `URL`-based Jest tests. | Reject non-`https://` forms, any `%` or non-printable/non-ASCII char in the raw authority or parsed hostname, and ASCII control chars. Verified against `whatwg-url-minimum` directly in `__tests__/externalLinks.spec.ts`. |
| `F2` | Low (permanent loss if crash hits) | `STORAGE`, `CRYPTO` | `src/services/encryptionService.ts`, `src/machines/encryptionKeyMachine.ts` | Regression from `af7b634`: splitting key load single-flight into separate read and write slots allowed concurrent `decryptString` and `encryptString` on an unprotected legacy key to execute `protectKey()` twice concurrently, risking both primary and staged slots briefly being empty. Follow-up review also caught a concurrent first-write key-creation race when `cachedKey` was not rechecked after reading `null`. | Replaced with `readProtectInFlight` (shared single-flight for `readKeyProtectingIt()`) plus separate `createKeyInFlight` (only for `generateAndPersistKey()`), rechecking `cachedKey` after the read flight and at creation entry. Concurrent migration and interleaved first-write tests in `__tests__/encryptionService.key.spec.ts` verify `stagedWrites === 1`, `originalDeletes === 1`, `keyWrites === 1`, and decryptability. |
| `F3` | Low | `STORAGE`, `PRIVACY` | `src/services/storageService.ts` | `recoverCorruptedPayload()` wrote `CHAT_BACKUP_KEY` before verifying `CHATS_KEY` still matched the captured snapshot. A concurrent `clearAllChats()` could have deleted history resurrected into the encrypted backup. | Added `shouldCommitQuarantineBackup(snapshotPayload, latestStoredPayload)` guard before creating/writing `CHAT_BACKUP_KEY`, then re-read before removing `CHATS_KEY`. Regression test in `__tests__/storageService.corruption.spec.ts`. |
| `F4` | Low | `CODE` | `modules/dns-native/android/DNSResolver.java` (+ mirror) | `encodeDomainName()` called `normalizeQueryName()` a second time after `requireQueryNameInZone()`, allowing a non-idempotent JS-supplied sanitizer regex to mutate a validated FQDN prior to wire encoding. | Rewrote `encodeDomainName()` to validate strict ASCII `[a-z0-9-]` labels (`1..63` bytes, total `<= 255` bytes) and encode byte-for-byte without re-normalizing. Mirror synced; `encode-domain-name-does-not-renormalize` added in `DNSResolverJvmHarness.java`. |
| `F5` | Low | `PLATFORM` | `src/utils/externalLinks.ts` | `describeExternalUrlTarget()` returned only `parsed.pathname` for `mailto:`, hiding both the `mailto:` scheme (`mailto:https://llm.pieter.com` looked like a web link) and query parameters (`?bcc=`, `?body=`). Follow-up adversarial review showed percent-encoded CRLF, delimiters, and hidden `#` fragments in `mailto:` could still slip through. | `isValidMailtoTarget()` rejects `://`, whitespace, `<`, `>`, missing/multiple `@`, `%` and delimiter characters in the local part, `%` in the domain, non-ASCII characters, percent-encoded control bytes in address or query, and any `#` fragment. `describeExternalUrlTarget()` returns `mailto:${parsed.pathname}${parsed.search}`. Verified in `__tests__/externalLinks.spec.ts`. |

## 4. Defense-in-Depth Hardening

### Applied in 4.5.0

- **`H2` (Low — DoS bound):** Added `DNS_CONSTANTS.MAX_TXT_RESPONSE_CHARS = 16384` in `modules/dns-native/constants.ts` and enforced it before sanitization/rendering for both plain and multipart records in `modules/dns-native/txtResponse.ts`. Allows 64 x 255-byte TXT strings (16,320 bytes).
- **`H3` (Info — Invisible/bidi sanitization):** Extended `UNSAFE_RESPONSE_CHARS_REGEX` in `modules/dns-native/txtResponse.ts` (and matching Unicode-seeded property checks) to strip `U+061C`, `U+200B`, `U+200E`, `U+200F`, `U+2060`, `U+FEFF`, and all Unicode tag characters (`U+E0000`–`U+E007F`) except the three standard RGI subdivision flags (`gbeng`, `gbsct`, `gbwls`), while preserving `U+200C` (ZWNJ) and `U+200D` (ZWJ) needed for Persian text and joined emoji.
- **`H8` (Low — CI least privilege):** Split `.github/workflows/pages.yml` into `build` (`permissions: contents: read`, runs install/render/artifact upload) and `deploy` (`needs: build`, `permissions: pages: write, id-token: write`, runs only `configure-pages` and `deploy-pages`), keeping all actions pinned to full commit SHAs. Covered by `__tests__/repo.ci.spec.ts`.

### Tracked Follow-Up Items (Not Changed in 4.5.0)

| ID | Severity | Location | Recommendation |
| --- | --- | --- | --- |
| `H1` | Low | `DNSResolver.swift`, `DNSResolver.java` | Continue listening until deadline after a malformed packet (iOS) or matching-TXID bad packet (Android) instead of aborting the UDP attempt. |
| `H4` | Info | `src/context/ChatContext.tsx` | Align `ChatContext` clear behavior with Settings clear regarding encrypted log backup cleanup and `SECURITY.md` wording. |
| `H5` | Info | `src/services/encryptionService.ts` | Bind AES-GCM ciphertext to its storage key via Additional Authenticated Data (AAD) to prevent cross-key swap/rollback. |
| `H6` | Low | `android/app/build.gradle`, `modules/dns-native/android/build.gradle`, `plugins/dns-native-plugin.js` | Remove unused `dnsjava` dependency references once Gradle build verification runs. |
| `H7` | Low | `android/gradle/wrapper/gradle-wrapper.properties`, `android/build.gradle` | Add Gradle distribution SHA-256 checksum and restrict JitPack repository group filters. |
| `H9` | Info | `.github/workflows/codeql.yml` | Expand CodeQL scanning to cover Swift and Java native packet parsers. |
| `H10` | Info | `scripts/check-public-redaction.js` | Extend public redaction scanning to native sources, scripts, and tests. |
| `H11` | Info | Native app config | Consider an app-switcher privacy overlay and stripping Expo dev URL schemes from release builds. |
| `H12` | Info | `ios/DNSChat/PrivacyInfo.xcprivacy` | Fixed in 5.0.1: the manifest declares messages as user content, not linked and not used for tracking. |
| `H13` | Info | `pnpm-workspace.yaml` | Tighten `>=` override bounds against unintended major jumps. (The unused `uuid` override is gone in 5.0.0.) |

## 5. Verified Controls and False Positives

- **Control characters in URLs:** Not a bypass by itself because the normalized URL was checked, shown, and opened; explicit pre-rejection of C0/DEL control chars is retained as defense-in-depth.
- **`SafeMarkdown`:** Raw HTML and automatic remote images remain disabled; the renderer never opens links directly without user confirmation.
- **Native & JS DNS parsers:** Bounds checking, backward-only compression pointers (`>= 12` and `< currentOffset`), 255-byte expanded name cap, zone pinning, port 53 enforcement at the bridge, monotonic deadline budgets, and cancellation guards held up. `testTransport` redacts label and query name values.
- **Encryption & backup:** Fresh random nonces per payload, strict preservation of ciphertext on missing/corrupt keys, Android backups disabled.
- **`brag-output/work/render.mjs` path traversal:** Decoded paths are validated via `path.relative(ROOT, p)` and bound to loopback only; no tracked symlinks exist.
- **Static site (`site/`):** Restrictive CSP, no HTML injection sinks identified, `noopener` on external links, all workflow actions pinned by 40-hex commit SHA.
- **Signing hygiene:** `DEVELOPMENT_TEAM` remains empty in tracked `project.pbxproj`; no credentials or signing artifacts are tracked.

## 6. Supply Chain, Dependencies, and Advisories

- **`pnpm audit`:** 0 Critical, 0 High, 4 Moderate — all suppressed in `pnpm-workspace.yaml` (`auditConfig.ignoreGhsas`) with documented reachability arguments and recheck date **`2027-02-01`**:
  - `GHSA-c6wh-w8c3-cv3g`, `GHSA-4x64-245j-54h4`, `GHSA-2xp8-p559-r942`, `GHSA-9j36-46c5-8qff` (`glob` is test-only; `css-what` is only reachable via unused SVG CSS selector features).
- **Secret scanning:** `gitleaks` over repository history (417 commits) reported 0 leaks.
- **Redaction & mirror checks:** `verify:public-redaction` and `verify:dnsresolver-sync` pass.

## 7. Formal Verification and Property Testing Summary

- **Explicit state machines & TLA+ (`specs/tla/`, `src/machines/`):** 6 TLC-compatible models (`ChatSessionLifecycle`, `DnsLogLifecycle`, `DnsQueryLifecycle`, `EncryptionKeyProtection`, `NativeBridgeAndOnboarding`, `StorageCacheQueue`) verified via `verify:tla -- --require-everystate` (0 errors, 0 deadlocks). Note: `__tests__/tlaConformance.spec.ts` checks **model-level conformance** between the explicit TypeScript state machines (`src/machines/`) and the TLC specs (`specs/tla/`); runtime service behavior is tested separately through behavioral, concurrency, and property tests.
- **TLA-ts (`tla@0.0.22`):** Executed locally during Phase B (temporary `.scratch/` harness is not retained in the repository) to surface and fix 24 issues across wire parsing, response sanitization, settings migration, server allowlisting, storage queueing, encryption key lifecycle, native bridge single-flight, and UI lifecycle. Note: the `EncryptionKeyProtection` model covered a single migration actor, which is why `F2` and the concurrent first-write race required manual review and dedicated regression tests.
- **Property tests (`fast-check@3.23.2`):** 4 suites under `__tests__/properties/` targeting functions with `cccc` cognitive complexity `> 5` or regular expressions (`dnsWire`, `txtAndSanitizer`, `stateMachines`, `cryptoAndLogs`).
- **Native executable harnesses:** Extended iOS (`DNSNameIdentity.test.ts` — foreign malformed TXT ignored) and Android JVM (`DNSResolverJvmHarness.java` — wrong-TXID spoof ignored, `encode-domain-name-does-not-renormalize`).

## 8. Standing Production Blockers and Release Recommendation

> Written for 4.5.0. On 2026-12-26 the owner accepted risks 1 and 2, and 5.0.0 is in
> production. See `SECURITY.md` for the condition on the store privacy answers.

The following documented risks remain unresolved and **block App Store production submission**:

1. **Unknown upstream provider policy:** Data retention, logging, and privacy guarantees of the default DNS resolver (`llm.pieter.com`) are undocumented.
2. **Unauthenticated plaintext transport (deliberate MASVS-NETWORK failure):** DNS TXT queries over port 53 are observable on the network and replies are unauthenticated.
3. **Additional documented limitations:** JS UDP fallback cannot verify responder IP when configured via hostname; no key rotation exists; JS AES-GCM is not guaranteed constant-time; web preview stores keys in browser storage (preview-only); meta-tag CSP cannot enforce `frame-ancestors`.

**Recommendation:** Safe for internal staging/TestFlight tag **`v4.5.0-beta1`** and physical-device verification only. Do **not** cut a clean production release tag (`v4.5.0`) or submit to the App Store until provider policy/privacy disclosures and authentication decisions are resolved.

## Final Verification Snapshot (4.5.0 build 95)

- `pnpm run verify:all`: PASS (`121/121` app suites, `788/788` tests; `9/9` native suites, `68/68` tests; `expo-doctor` `20/20`; `react-doctor` `0` errors, `7` warnings, score `73`; `gitleaks` `422` commits, `0` leaks; `pnpm audit` `4` moderate ignored until `2027-02-01`).
- `pnpm run verify:tla -- --require-everystate`: PASS (`6/6` TLC models, 0 errors, 0 deadlocks).
- `pnpm run dns:harness --message "test" --local-server`: PASS (UDP `1 ms`).
- iOS Simulator Release and authorized physical iPhone Release (locally signed with matching wildcard profile/team/keychain group, installed in place over `4.4.9 (94)`): both confirmed `4.5.0` / `95`, `NSAllowsLocalNetworking` absent, and launched cleanly.
- **Unverified / skipped:** `asc doctor` hung locally (cancelled); Android Release `.so` 16 KB check skipped (no local Android artifact); `marketing/video` not re-rendered.

## 9. Addendum: 5.0.0 (build 96), 2026-12-24

- **Scope:** `433775a..5.0.0`. Expo SDK 58, React Native 0.88 and React 19.3, the
  UI and site rework, CI workflows and the key-handling model. Reviewed in two
  rounds by `gpt-6.3-astra` and `claude-fable-5-2`; 0 Critical, 0 High.
- **Advisories:** the four in section 6 are fixed by the upgrades. One is accepted
  until `2027-02-01`: `GHSA-rwwr-mcmf-whxp` in `plist`, which only parses this
  repository's own Xcode files at build time. `pnpm audit` skips the Ruby lockfile,
  where Dependabot reports `GHSA-8474-xrp6-wh69` (High, `activesupport`): also
  build-time only, with no compatible fix. 5.0.1 removes that unused lockfile.
- **`F6` (Low, `STORAGE`), fixed:** a downgrade during an unfinished key move leaves
  two different keys. The service read with the main one only, so history written
  with the other failed authentication and was quarantined as corrupt: the chats
  disappeared from the list, with their ciphertext kept inside the backup. Reading
  now tries both keys; writing still uses the main one, and neither is deleted.
- **Formal model:** `EncryptionKeyProtection` replaces the version described in
  section 7, together with `src/machines/encryptionKeyMachine.ts`, a copy of the
  service that only tests used. It has two writers, one reader, failing keychain
  calls and a kill at any step (34,737 states). Planting the old behavior violates
  `HistoryIsReadable`, and removing the cache recheck violates `OneKeyInUse`.
- **Conformance:** `__tests__/encryptionService.interleaving.spec.ts` runs the real
  service with random timing, failures and kills, and `everystate conform` accepts
  every recorded trace. The other `src/machines/` transitions remain models that
  mirror the code; only their helpers run in production.
- **Final delta** (`f906f62..fc958bd`): the DNS log load filter, reply styles, the
  chat-list preview and the Android smoke script. Reviewed again in a fresh context
  by `claude-fable-5-2`; no P0 to P2 finding.
- **Unchanged:** the production blockers in section 8.

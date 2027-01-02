# Security Policy

## Reporting a Vulnerability

**Preferred**: Use this repository's GitHub Security Advisories page to report privately.

**Alternative**: Open a GitHub issue in this repository for non-sensitive findings.

Please do not open public issues for security vulnerabilities.

## Responsible Disclosure

- We ask for a **90-day window** before public disclosure
- We will acknowledge receipt within 5 business days
- We will provide a fix timeline within 14 days of confirmation

## Scope

**In scope:**
- App source code (TypeScript, React Native)
- Native modules (`modules/dns-native/`)
- Dependency vulnerabilities
- Data handling and storage (AsyncStorage, SecureStore, Web preview browser storage)

**Out of scope:**
- DNS server infrastructure (`llm.pieter.com`, `ch.at`) — these are third-party services
- Issues requiring physical device access
- Denial of service against external DNS servers

## Current Security Baseline

The December 2026 audit (`docs/technical/AUDIT-REPORT-2026-12.md`, release
`4.5.0` build `95`) covers OWASP MASVS 2.1.0 plus native DNS parsers,
encrypted-storage recovery, external URL confirmation, Markdown rendering,
static site assets, CI workflows, supply chain, and formal state-machine
models. It confirmed zero Critical/High issues, one Medium (`F1`: percent-encoded
lookalike host spoofing under Expo's `whatwg-url-minimum`), and four Low
defects (`F2`–`F5`: legacy key migration single-flight + concurrent first-write
race, corruption-backup resurrection race, Android post-zone-check
renormalization, and `mailto:` scheme/query/header-injection spoofing). All five
defects and three hardening items (`H2` `16384`-char TXT cap, `H3` expanded
invisible/bidi/stray-tag sanitization preserving ZWNJ/ZWJ and the three RGI
subdivision flags, and `H8` split least-privilege `pages.yml` jobs) are fixed;
remaining defense-in-depth items (`H1`, `H4`–`H7`, `H9`–`H13`) are tracked in
the report.

Release `5.0.0` (build `96`) was reviewed again by two independent models: no
Critical or High issue. The key-handling model was rewritten because two of its
invariants could never fail, and the real service is now checked against it. That
work found one defect, now fixed: with two different keys on the device, history
written with the second one was treated as corrupt. See section 9 of the report.

The September 2026 audit covers native DNS parsing, encrypted-storage corruption
handling, model-output rendering, dependency/secret checks and verification
scripts. See `docs/technical/AUDIT-PLAN-2026-09.md` for scope and `MEMORY.md` for
candidate-specific validation. Historical TestFlight or hardware results must
not be represented as proof of the current source.

The 4.4.9 beta fails closed when encrypted history survives without its
device-only key: neither decryption nor a new log write may replace that key.
It preserves chat/log ciphertext and backups for recovery rather than
quarantining them as corrupt. This cannot recover a genuinely lost key.
DNS label identity is checked before string normalization; native comparisons
use ASCII case folding and preserve embedded label bytes. Android's unowned
dnsjava lookup rung is removed. The required DNS harness shares production
packet validation and multipart parsing, including negative controls.
JS validation also checks each record decoder's consumption against its
declared RDLENGTH in answers, authority and additional sections. Malformed
non-TXT records cannot shift decoding past the owner-name validation.

The 4.4.9 lockfile resolves fast-uri 3.1.8, brace-expansion 5.0.12,
js-yaml 5.4.2 and markdown-it 14.3.2, retaining their existing resolved majors.
The 2026-09-30 frozen installation and full verification gate pass, including
the installed dependency controls; the audit reports zero advisories. The
signed iOS Release build also passes. Runtime and distribution proof remain
separate requirements; dependency checks do not establish hardware behavior.

Apple released 5.0.1 (97) on 2026-12-29 and 5.0.2 (98) on 2026-12-31. Neither
archive has source maps or an ATS local-network exception. The 5.0.2 (98) interaction changes keep
the resolver, storage, privacy manifest and third-party disclosure unchanged.
The local DNS harness verified a synthetic response on loopback.

### Release operator response

If a release device goes missing, lock it remotely and revoke its access to
Apple and GitHub. Invalidate affected signing certificates, API keys and
sessions. Check the Apple submission history, GitHub audit log and recent
builds against approved commits. Pause distribution until an authorized
operator verifies replacement credentials on a protected device. Never put
signing material or customer data in the incident record.

Internal TestFlight 4.4.9 (94) is processed VALID with zero strict-validation
errors/warnings and bilingual testing notes. Its final archive/IPA has no
development-only ATS local-network exception, with the packaged plist declared
as an input to the stripping phase. Final hardware QA and dedicated contained
adversarial execution remain unverified; the production decisions below remain
binding. TestFlight availability does not establish production readiness.

There are no configured Fastlane lanes; retained screenshot metadata does not
require it. The Ruby lockfile was removed in 5.0.1, because no build used it.

Corruption-backup diagnostics keep only the error length: schema errors can
contain decrypted field values even when JSON parsing succeeds.
Encrypted and legacy malformed-schema regression cases preserve the recovery
payload and verify that the plaintext marker never appears in backup metadata.

The 2026-09-15 pre-production review (4.4.5) closed these gaps:

- A native encryption key written before 4.3.6 used the library default
  keychain accessibility, which a backup restores onto another device, and
  expo-secure-store cannot change an existing item's accessibility. 4.4.6
  re-adds the key under its own name as device-only through a verified staging
  copy, so older builds keep working and no step leaves the key nowhere. (4.4.5
  moved the key to a new name instead; installing an older build and then
  returning could destroy the original key, and 4.4.6 restores such an install.)
  Backups taken before protection still hold the key; there is no key rotation.
- DNS logs stored an unsalted SHA-256 of prompts, titles and responses, which
  short prompts let an attacker confirm by guessing. Logs keep only lengths,
  loading strips older digests (a failed rewrite leaves the store in place),
  deleting a chat removes its log records and the opaque chat corruption backup,
  and log records of chats that no longer exist are dropped when chats load.
- Stored IPv4 resolver settings are migrated to the default resolver, so the
  Android JS rungs can no longer send prompts through a public resolver.
- External links containing a backslash are rejected, and the validated,
  normalized URL is the one opened.
- The Android legacy dnsjava rung no longer shares dnsjava's process cache, so
  an earlier answer cannot be replayed for an identical prompt.

- **Provider policy (accepted risk):** no public provider policy covering retention,
  secondary use, deletion, or service-provider status was located after
  reviewing the default third-party DNS service's public page and web search on
  2026-08-31. Rechecking its public page on 2026-09-29 still found only the
  query interface, without those policy terms. Until
  operator evidence is recorded,
  do not submit store privacy declarations that claim prompts remain local,
  are not shared, or are immediately discarded. The app now discloses this
  uncertainty in both locales.
  On 2026-12-26 the owner accepted releasing without that policy, on the condition
  of declaring that messages go to a third party, and accepted cleartext DNS with
  the warning the app shows. On 2026-12-28 an authenticated App Store Connect
  session confirmed publication of the same disclosure as the 5.0.1 manifest:
  Other User Content for App Functionality, unlinked and without tracking.
  This does not establish a retention or deletion policy for the DNS service.
  On 2026-12-29 the owner explicitly renewed SEC-16 and CMP-06 for 5.0.2
  (98) through 2027-03-26, conditional on disclosure in the app and store.
  The public US listing still describes Other User Content for App
  Functionality, unlinked to identity. Recheck the authenticated declaration
  before submission.

- The 2026-12-28 lockfile update raises `node-forge` to 1.5.0 for the Expo CLI
  and its certificate helper. The update applies to future tool installations.
  The archived build 97 predates it. Neither consumer is imported by the app.
- On 2026-12-30 the audit also flagged minimatch 11.0.19. The 11.0.25
  floor resolves all three tooling paths to 11.0.30 for GHSA-p9q2-3w37-w9wr.
- The 5.0.2 lockfile resolves the web dependency `fbjs` to use
  `ua-parser-js` 1.0.42 for GHSA-xmcr-vgrj-vxj8. The GitHub audit failure
  reproduced locally before the update. The frozen install and audit passed
  afterward without a new exception.
- One dependency advisory is accepted: `GHSA-rwwr-mcmf-whxp` (High, `plist@3`).
  It is reached only through Expo's config plugins at build time, where it
  parses this repository's own Xcode files, and it is not in the app bundle. The
  fixed `plist@5` is ESM-only and breaks its consumer. It is listed under
  `auditConfig.ignoreGhsas` in `pnpm-workspace.yaml` with recheck date
  `2027-02-01`; `pnpm audit` reports nothing else.
  Any suppression needs a blocker, reachability argument and recheck date in
  `pnpm-workspace.yaml`.
- The Ruby lockfile and its open `activesupport` advisory (`GHSA-8474-xrp6-wh69`) are
  gone since 5.0.1: no build used `ios/Gemfile`.
- Secret scanning passes with `gitleaks detect --source . --redact --no-banner --config .gitleaks.toml`.
- Public-repo leak prevention uses defense in depth: local `gitleaks`,
  `pnpm run verify:public-redaction`, repo hygiene tests, GitHub secret scanning,
  and push protection when available.
- Xcode Debug simulator build, unsigned generic iOS Release build/archive,
  physical-device compiled-app install, signed App Store archive/export, and
  TestFlight upload are part of the release gate. For `4.3.6` build `84`, each
  claim was verified independently against the final beta source.
- TestFlight validation must report `0` errors and `0` warnings before a build
  is described as distributed. App Store version validation for `4.3.6` is not
  applicable until App Store Connect has a matching App Store version record.
  Internal App Store Connect IDs, tester group names, device names, local paths,
  and signing identifiers are intentionally omitted from public docs.
- iOS sourcemap generation is enabled for release symbolication. Source maps
  are private debugging artifacts: do not commit them, ship them inside IPA/AAB
  binaries, or publish them to public storage. Upload them only to the intended
  private crash-reporting/symbolication destination when that release lane is
  explicitly configured.
- Local chat history is encrypted at rest with AES-GCM. Native builds store key
  material in SecureStore; Web preview uses same-origin browser storage for the
  local-only preview key because SecureStore is not available in browsers, so
  Web preview storage is not a secure production at-rest boundary.
- DNS prompt/response transport is observable and not authenticated end to end.
  Packet validation rejects malformed and mismatched replies, but a resolver or
  on-path actor can still observe, retain, replay, or alter a valid-looking
  query or response. Do not send secrets or personal data, treat responses as
  cryptographically verified, or describe DNS prompts as private.
- **This app fails OWASP MASVS-NETWORK-1 by design, and that is not mitigated.**
  The control requires all network traffic to follow current best practice, and
  MASVS has no accepted-risk mechanism: scope is chosen before testing, not
  waived after it. Prompts leave the device as cleartext DNS, so an audit
  against MASVS 2.1.0 should record a deliberate failure rather than a control.
  MASVS-NETWORK-2 (identity pinning) does not apply, because it covers endpoints
  under the developer's control and the resolver is third-party. RFC 9076
  section 4.2 treats the query name as revealing what the user does; here the
  query name *is* the message, which is a broader exposure than that text
  contemplates. Responses are matched on transaction id, source port and the
  echoed question, which is less than the full tuple RFC 5452 section 9.1 asks
  for, and RFC 5452 section 1 states that even the full set does not protect
  against an actor who can observe or inject packets.
- Long high-entropy labels plus TXT queries plus multipart responses to a single
  domain is the signature protective DNS resolvers and enterprise monitoring use
  to detect DNS tunneling. On a managed or filtered network the app can be
  blocked outright, and the traffic may be attributed to the user's device as
  suspicious. Treat a blocked resolver as an expected failure mode, not a defect.
- Chat history is encrypted with AES-256-GCM. Native builds prefer
  hardware-accelerated, constant-time AES-256-GCM off the JavaScript thread via
  `expo-crypto` (Apple CryptoKit on iOS, Conscrypt/JCA on Android), and secure
  web contexts prefer WebCrypto (`crypto.subtle`). Pure-JavaScript
  `@noble/ciphers` remains as a compatibility fallback when hardware AES-GCM is
  unavailable; its documentation notes that table-driven JS AES is not
  constant-time, which is accepted for that fallback because the threat model is
  offline access to device storage rather than a local timing side channel.
  Every payload uses a fresh random nonce from a hard-failing CSPRNG; there is
  deliberately no code path that can produce a constant key or nonce. There is
  currently no key rotation or keyset version (OWASP MASWE-0015): a compromised
  key stays valid for the lifetime of the install, and rotating it would require
  re-encrypting history.
- The static marketing site uses a restrictive meta-delivered CSP. The CSP
  standard ignores `frame-ancestors` in a meta element, and the current Pages
  deployment does not set a response-header policy. The site therefore exposes
  no authentication, forms, account state, or privileged actions. Any future
  interactive surface must move behind hosting that can enforce CSP response
  headers before it ships.

## Supported Versions

Only the latest release is actively maintained.

| Version | Supported |
|---------|-----------|
| Latest  | Yes       |
| Older   | No        |

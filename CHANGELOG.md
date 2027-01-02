# Changelog

All notable changes to DNSChat will be documented in this file.

The format is based on Keep a Changelog, and this project follows Semantic Versioning.

## [Unreleased]

### Changed

- Moved at-rest AES-256-GCM encryption to hardware-accelerated, constant-time native backends (`expo-crypto` CryptoKit on iOS, Conscrypt/JCA on Android, WebCrypto `crypto.subtle` on secure web origins) with cached imported keys and LUT-based hex/UTF-8 encoding, preserving full `enc:v1:` interoperability and `@noble/ciphers` fallback.
- Replaced double-pass JS DNS wire decoding with a single-pass validator/decoder, added an O(1) UDP response header anti-spoofing pre-filter before full packet decode, and removed per-record regex allocation from TXT multipart assembly and response sanitization.
- Eliminated per-query `NSRegularExpression` compilation and duplicate normalization in iOS `DNSResolver.swift`, added clean-ASCII fast paths and direct byte-slice encoding/UTF-8 decoding in both iOS and Android native resolvers, and fixed Android UDP `DatagramPacket.setLength` reset after dropping short spoofed datagrams.
- Removed the per-key `JSON.parse` reviver from chat loading, flattened i18n lookup tables with stable per-locale context values, stabilized `SafeMarkdown`'s `onLinkPress` handler, avoided unnecessary Markdown/worklet work on non-Markdown bubbles and overflow list rows, and replaced `date-fns` `compareDesc` sorting in the chat list with direct numeric timestamp comparison.
- Updated the CodeQL workflow actions to v4.39.7.
- Moved the property tests to `fast-check` 5. Its `assert` returns a promise, so
  every property is now awaited; an unawaited one passes without being checked.

### Security

- Raised the Jest-only `glob` floor to 15.0.14 for GHSA-ph72-6qx5-m2gq and
  GHSA-w4g8-mp59-hhc3. The app does not ship it.

## [5.0.2] - 2026-12-31

Build 98, released on the App Store. Both strict validations passed.

Build `97` -> `98`. Interactions verified on the iOS Release simulator.
Signed installation and launch verified on a physical iPhone.

### Changed

- Prevent rapid taps from opening competing conversation routes.
- Keep mobile press targets stationary in onboarding and chat, delay progress on fast sends and chat
  creation, and prevent duplicate sends and retry taps during dismissal.
- Hide closing sheets and notifications from touch and accessibility navigation.

### Security

- Updated all three minimatch resolutions to 11.0.30 for GHSA-p9q2-3w37-w9wr.
- Updated the transitive web dependency `ua-parser-js` from 1.0.41 to 1.0.42
  for GHSA-xmcr-vgrj-vxj8 within the existing fbjs dependency range.
- Raised the `node-forge` floor to 1.5.0 for the Expo CLI and its certificate
  utilities. This changes the development tools after build 97.

## [5.0.1] - 2026-12-26

Build `96` -> `97`. Small fixes after 5.0.0, which reached the App Store on
2026-12-26.

### Added

- The public site is published at https://mneves75.github.io/dnschat/.

### Changed

- The iOS privacy manifest declares chat messages as user content used for app
  functionality, not linked to identity and not used for tracking. The DNS service
  that receives them publishes no retention policy, so the app no longer declares
  that nothing is collected.

### Fixed

- A reply with a table ran out of its bubble on 320-point screens.
- The chat list preview removed `**`, `__` and backticks that were not Markdown, so
  "2 ** 3" lost its operator. Only paired marks go now.
- False "DNS query" entries from versions before 5.0.0 stayed in the encrypted log
  store until the next query. They now leave it when the logs load.

### Removed

- `ios/Gemfile` and `ios/Gemfile.lock`. No build used them: CI and `Podfile.lock` are
  on CocoaPods 1.17.0 and the lockfile held 1.16.2. This closes
  `GHSA-8474-xrp6-wh69` (`activesupport`), which had no compatible fix.

## [5.0.0] - 2026-12-24

Build `95` -> `96`. Staging release `v5.0.0-beta1`: Expo SDK 58, React Native
0.88 and React 19.3, layout shifts fixed at their cause, and a smaller site and
codebase. Production submission stays blocked on the provider-policy and
unauthenticated-transport decisions in `SECURITY.md`.

### Changed

- Update every dependency: `expo` `58.1.5`, `react-native` `0.88.2`, `react`
  `19.3.0`, `react-native-reanimated` `4.7.1`, `react-native-worklets`
  `0.13.3`, `jest` `30.5.2`, the Remotion package, the CocoaPods set, Gradle
  `9.4.1` (Android `compileSdk` `37`, `targetSdk` `36`) and every GitHub Action,
  pinned by commit SHA. TypeScript stays at `6.0.3`.
- Android release builds use `proguard-android-optimize.txt`; Android Gradle
  Plugin 9 refuses the older rules file.
- Hand the iOS scene life cycle to Expo's `ExpoAppSceneDelegate`. The local
  `SceneDelegate` bridge, its config-plugin rewrite and its template are gone.
- Remove `react-native-edge-to-edge`; React Native 0.88 draws edge to edge. The
  root layout now owns the status bar color and keeps the Android tabs below it.
- Android tab icons are vector drawables. Expo SDK 58 needs `expo-symbols` and its
  19 MB font set for the previous icon names, and the app does not open without it.
- Split the largest screens into small named components: Settings (its transport
  test is now `TransportTestSection`), Logs rows, message bubbles and the bottom
  sheet, which now relies on the web `Modal`'s own focus trap.
- Drive the bottom sheet from one progress value: 300 ms in, 200 ms out, exactly
  one sheet height, no scale. The drag handle is gone because the sheet never
  supported dragging.
- CI runs static checks and tests as separate parallel jobs, caches the pnpm
  store and Gradle outputs, and compiles one ABI for the Android debug build.
  Every shipped ABI is still compiled by the release build.
- New `ios` workflow archives the app for simulator and device when native
  inputs change; iOS had no CI build before. Both platforms keep the build
  for three days.
- CI installs the Android release APK on an emulator, walks the main screens and keeps
  the screenshots (`scripts/android-smoke.js`). Until now a build that opened on an
  error screen passed every check.
- `pnpm run test` uses half of the CPU cores instead of running serially.

### Fixed

- If the device held two different keys (an older build installed while a key move
  was unfinished), history written with the second key looked corrupt and was set
  aside. It now opens, because reading tries both keys.
- Buttons and selectable rows had lost their own style on every platform: no
  background, padding, minimum height or disabled look. Reanimated never calls a
  style function, and `PressableRipple` passed one. It now passes a plain style, and
  an ast-grep rule rejects a function written inline as the style of an `Animated*`
  component.
- A reply with a list was squeezed to the width of its title: words broke letter by
  letter and ran out of the bubble. Lists and tables now set the bubble width.
  Headings no longer clip, and quotes are readable in dark mode.
- The chat list preview shows a reply without its Markdown marks.
- Bottom sheets were solid light blue on iOS and showed a grey frame on Android.
  Glass was drawn over an opaque sheet; the sheet is now the plain surface.
- Changing a setting added a false "DNS query, NATIVE, 0 ms" to Logs and to its count.
  Logs now hold only real queries, and the old false entries are dropped on load.
- The launch screen showed the Expo template drawing on white, which flashed in dark
  mode. It now shows the app's symbol on its own color, on both platforms.
- Finishing the introduction a second time stacked another copy of the tabs over the
  first. It now returns to the existing ones.
- The chat list showed when a chat was created, not its last message. It now shows
  the last activity and sorts by it.
- On Android the tab bar followed the system theme, so it stayed light with the app
  set to dark. It now uses the app's own colors.
- Replies had more space above and below the text than sent messages, the send arrow
  was a third of its intended size, and the transport test button touched the edges
  of its card.
- **Layout shift, chat list and Logs:** skeleton rows had their own sizes, so
  the list jumped when data arrived. They now use the real rows' boxes. A chat
  without messages has the same row height as the others.
- **Layout shift, chat titles, previews and log rows:** long text could wrap and
  change the row height. Titles and previews hold one line, and log text has
  explicit line heights.
- **Layout shift, Settings:** empty rows left stray separators in form sections,
  and the transport result vanished during each new test, moving the sections
  below it twice. The last result now stays, dimmed, until the next one arrives.
- **Layout shift, site:** images declare their size, text no longer waits for
  the script, and nothing moves on load or scroll in light or dark mode. The
  hero also stays still when the language changes.
- Transport test labels and the version badge were hard to read where Liquid
  Glass is unavailable (1.8:1 on Android in dark mode); they now meet AA.
- A first message with line breaks gave the chat a multi-line title, which could
  push the action sheet's buttons out of view. Titles are one line and never cut
  an emoji in half, sheet headers are capped, and sheets grow with text size.
- On the web, the unlabeled backdrop of an open sheet could take the focus.
- Site: captions a visitor turned off stay off after a language change, and
  colors no longer depend on `light-dark()`, which older browsers lack.
- The skeleton shimmer snapped back at the end of each cycle; it now reverses.
- An untitled conversation showed the English "New Chat" in Portuguese in the
  action sheet, the delete alert and the chat header.

### Performance

- The site's first load dropped from 1,361,251 to 93,811 bytes (-93%). On a
  simulated slow 3G connection, Largest Contentful Paint went from 3.0 s to
  2.4 s on desktop and from 28.4 s to 2.4 s on mobile. Images ship as AVIF or
  WebP at display size and the copy no longer ships twice.

### Security

- The four accepted dependency advisories are fixed. One new advisory is
  accepted: `GHSA-rwwr-mcmf-whxp` in `plist`, which only parses this repository's
  own Xcode files at build time (recheck `2027-02-01`).
- Rewrite the encryption-key TLA+ model. Two invariants of the old one could
  never fail. The new one covers two writers, a reader, every keychain failure
  and a kill at any step.
- Check the real encryption service against that model: a `fast-check` property
  interleaves reads, writes, keychain failures and kills, and the recorded
  traces must be behaviors of the specification.

### Removed

- `src/machines/encryptionKeyMachine.ts`, a copy of the service's logic that only
  tests used, and tests that asserted source spelling instead of behavior. The
  behaviors only they guarded now have tests that run the code.
- Tests that repeated the implementation, copied another test, or guarded code that
  is gone.

## [4.5.0] - 2026-12-20

Build `94` -> `95`. Staging release `v4.5.0-beta1` (production submission
remains blocked on standing provider-policy and unauthenticated-transport
decisions documented in `SECURITY.md`).

### Security

- Reject slashless `https:host`, percent-encoded or non-ASCII authority bytes,
  and ASCII control characters in external URL validation (`F1`), tested
  directly against Expo's `whatwg-url-minimum` parser.
- Show full `mailto:` scheme and query fields in link confirmation dialogs, and
  reject `://`, whitespace, `<`, `>`, malformed `@` addresses, `%`/delimiters
  in the local part, `%` in the domain, percent-encoded control bytes, and `#`
  fragments (`F5`).
- Serialize legacy encryption key read/protection through one
  `readProtectInFlight` promise while isolating `createKeyInFlight`, and
  recheck `cachedKey` after the read flight and before key creation (`F2`).
- Verify `CHATS_KEY` still matches the snapshot before writing the corruption
  backup in `recoverCorruptedPayload()` so cleared chats cannot be resurrected
  (`F3`).
- Stop Android `encodeDomainName()` from re-running `normalizeQueryName()`
  after `requireQueryNameInZone()`, validating strict ASCII `[a-z0-9-]` labels
  directly (`F4`, synced mirror + JVM regression test).
- Enforce `DNS_CONSTANTS.MAX_TXT_RESPONSE_CHARS` (`16384`) for plain and
  multipart TXT responses (`H2`), and strip `U+061C`, `U+200B`, `U+200E`,
  `U+200F`, `U+2060`, `U+FEFF`, and stray/fake Unicode tag characters outside
  the three standard RGI subdivision flags (`gbeng`, `gbsct`, `gbwls`) while
  preserving `U+200C` (ZWNJ) and `U+200D` (ZWJ) (`H3`).
- Split `.github/workflows/pages.yml` into least-privilege `build` and `deploy`
  jobs with full commit SHA pinning and a CI policy test (`H8`).
- Refresh Expo SDK 57 patches (`expo` `57.0.34`, `@expo/cli` `57.0.35`, and
  local Expo CocoaPods) and document four moderate test/SVG-only advisories in
  `pnpm-workspace.yaml` (recheck `2027-02-01`).
- Add redacted December 2026 audit report in
  `docs/technical/AUDIT-REPORT-2026-12.md`.

### Added

- Eight explicit state machines under `src/machines/` and six TLC-compatible
  TLA+ specifications under `specs/tla/` with `pnpm run verify:tla` (wired into
  `verify:all`; run locally with `-- --require-everystate`) and model trace
  conformance suite `__tests__/tlaConformance.spec.ts`.
- Four `fast-check` (`^3.23.2`) property suites under `__tests__/properties/`
  covering `cccc` cognitive complexity `> 5` and regex targets with Unicode
  generators and deterministic positive controls, plus extended iOS/Android
  native harness checks.

### Fixed

- Remove `hideSeqRef` capture from `Toast` exit-spring worklet callback so
  Worklets 0.10.x cannot freeze sequence checks and break `onDismiss` on native
  iOS/Android.
- Track active load requests in `ChatContext` so `createChat`, `deleteChat`,
  and `clearAllChats` superseding a pending load never trap `isLoading` at
  `true`; reload surviving history when a mutation supersedes an active load;
  rethrow `deleteChat` failures so the chat route stays mounted; wire Settings
  clear through `useChat().clearAllChats()`.
- Compare native `DNSError(TIMEOUT)` against the overall 20-second query
  deadline rather than the 10-second per-rung deadline so fallback to UDP/TCP
  continues when budget remains.
- Move `ChatInput` refocus task cancellation to an unmount-only effect so
  parent re-renders during send do not cancel keyboard refocus.
- Fix concurrency, wire-boundary, and UI lifecycle defects surfaced by local
  TLA-ts (`tla@0.0.22`) verification across `dnsWire`, `txtResponse`,
  `settingsStorage`, `dnsService`, `dnsLogService`, `modules/dns-native`, and
  onboarding/UI components.

### Changed

- Optimize hot paths: shared `SkeletonShimmerProvider`, cached typography/HC
  palette/Markdown styles/glass availability, `formatHourMinute` replacing
  `date-fns/format` (`24.9x` faster in microbenchmark), atomic
  `resetSettings()`, Reanimated `scaleX` onboarding progress, and
  newly-appended-only list stagger animations.
- Modernize `site/`: resized `dnschat-icon.png` (`1.19 MB` -> `23 KB`), added
  AVIF/WebP hero sources (`20 KB` / `28 KB`), `<picture>` with
  `fetchpriority="high"`, `preload="none"` video, `content-visibility: auto` on
  below-the-fold sections, cached DOM lists, and `srcset` validation.
- Remove unused code (`platformColors.ts`, `DNSLogViewer.tsx`, unused icon
  variants, animation presets, deprecated props, `parseProfileHandle`,
  `getLLMServers`/`LLM_DNS_SERVERS`, `isDnsJavaAvailable`/`DNS_PORT`) and
  prune five redundant/spelling test files.

## [4.4.9] - 2026-09-30

Build `93` -> `94`. Internal TestFlight `v4.4.9-beta1` from `1ddfe09`,
processed `VALID`; strict validation reports zero errors and warnings.
Bilingual testing notes and internal beta availability are verified.
The full gate passes 755 application and 68 native tests. Final physical-device
runtime proof requires exclusive access; production prerequisites remain open.

### Security

- Preserve encrypted chats, logs and backups when their device-only encryption
  key is missing. Decryption never creates a replacement key; new encryption
  fails closed while existing history still needs the missing key.
- Preserve DNS wire label identity and use ASCII case folding, preventing
  a single label containing dots from matching a multi-label query.
- Reject DNS records whose decoded length differs from their declared wire
  boundary, including non-TXT records that could hide an unchecked TXT owner.
- Remove Android's unowned dnsjava lookup fallback. Native failures return to
  the existing UDP/TCP chain, whose zone, deadline and cancellation are owned.
- Close UDP and TCP sockets if secure transaction-ID generation fails.
- Update security floors within the resolved package majors: fast-uri 3.1.8,
  brace-expansion 5.0.12, js-yaml 5.4.2 and markdown-it 14.3.2.
- Remove the unused Fastlane dependency and its vulnerable rubyzip 2.4.1
  dependency; CocoaPods remains locked. Releases use Xcode and `asc`.

### Fixed

- Declare the packaged Info.plist as an input to the Release privacy strip
  phase so Xcode cannot regenerate development-only ATS keys after stripping.
- Synchronize native cancellation-test setup on all received packets together,
  preserving worker-ownership, cancellation and recovery assertions under load.
- Align Expo SDK 57 patch versions with the current compatibility gate,
  including native UI, constants, glass, linking, router and build properties.
- Make the DNS harness share production response validation and multipart
  parsing, rejecting wrong IDs/questions/owners/classes and incomplete replies.
- Respect the Android launcher's selected device and Metro port without
  changing forwarding on other devices. Ambiguous selection is left to Expo.
- Complete DNS TCP harness replies on a full frame, including servers that keep
  the connection open, and bound the response buffer to one DNS frame.
- Reserve fixture ports only for the selected UDP or TCP transport, with an
  occupied-UDP control proving TCP validation does not need that port.
- Restore the composer draft when a send fails before persistence, and show
  localized errors when settings or onboarding reset cannot be saved.
- Add a local Expo Haptics hardware-capability patch, preserving the simulator
  and unsupported-device guard. Requires dependency refresh and a native rebuild.
- Align tutorial resolver options with the app allowlist.
- Reject malformed URLs and asset-directory escapes in the local launch-video
  render server while preserving valid assets and frame ordering.

### Added

- `brag-output/`: a 23-second launch clip (`brag.mp4`, poster, share copy)
  with its deterministic HTML, audio and render sources. It opens on a live
  `dig` haiku from `llm.pieter.com` and shows the chat, the DNS label and the
  transport route. The app is unchanged.

## [4.4.8] - 2026-09-23

Build `92` -> `93`. Maintenance release: Expo SDK 57 patch alignment, one
iOS release hardening item from the pre-production security review, and
agent-instruction cleanup. No intended change to chat behavior.

### Security

- iOS Release builds no longer carry the App Transport Security
  `NSAllowsLocalNetworking` exception. Only Debug needs it to reach Metro; the
  Release strip build phase now removes it with the other development-only
  local-network keys. A test runs that build phase against the real
  Info.plist for both configurations.

### Changed

- Expo SDK 57 patches required by Expo Doctor: `expo` 57.0.24, `expo-router`
  57.0.22, `expo-constants` 57.0.19, `expo-asset` 57.0.18,
  `expo-build-properties` 57.0.21, `@expo/ui` 57.0.19 and
  `@expo/metro-runtime` 57.0.16. Transitively `@expo/cli` 57.0.26 and
  `babel-preset-expo` 57.0.12. Expo Doctor passes 20/20 again.
- AGENTS.md no longer pins model prompting references or a stale react-doctor
  score; the references moved to a maintainer note in
  `docs/agents/development.md`.

### Not included

- Dependabot updates that cross a major or SDK line (Expo SDK 58 packages,
  React 19.3, TypeScript 7, Jest 30, GitHub Actions majors) stay open for a
  dedicated upgrade.

## [4.4.7] - 2026-09-15

Build `91` -> `92`. Fixes found by a full Android 16 emulator end-to-end run of
4.4.6 and a follow-up review. Build `91` on TestFlight has Android-only defects
and the iOS composer echo; iOS testers should move to `92`.

### Fixed

- Android native DNS never worked: the prompt sanitizer compiled its combining
  mark pattern with a flag Android's ICU regex rejects, so every native query
  was refused and requests fell through to the JavaScript transports.
- The JavaScript UDP rung never loaded on either platform: the module check
  rejected react-native-udp's class export, so a failed native query skipped
  UDP and went to TCP.
- Android: messages added after a chat opened rendered blank inside the Expo UI
  Compose menu. Android now uses the React Native long-press menu (Copy,
  Share); iOS keeps the native menu.
- Failed replies are announced, copied, shared and previewed in the chat list
  with the localized error text instead of the stored English diagnostic.
- The error toast places its action under the message, which now shows up to
  four lines instead of being squeezed beside the button.
- iOS: sending while an autocorrect suggestion was pending ("cao" -> "cão") put
  the corrected sent text back in the composer. For 400 ms after a send, text
  that equals the sent message ignoring case and accents is cleared; anything
  else typed or pasted is kept, and other platforms are unaffected. A
  correction that changes letters (for example "teh" -> "the") is not
  recognized and can still reappear.
- Onboarding no longer mentions the removed transport preference.

## [4.4.6] - 2026-09-15

Build `90` -> `91`. Second review round over 4.4.5: a security re-review, Matt
Pocock code-review and autoreview. Build `90` was only installed on one
development device and never distributed.

### Security

- Protect the encryption key in place instead of moving it. Under 4.4.5 the key
  moved to a new keychain name, so installing an older build (for example a
  previous TestFlight build) generated a new key under the original name, and
  returning to 4.4.5 then overwrote the moved original: history in the
  corruption backup became permanently undecryptable. The key now stays under
  its original name, re-added as device-only through a verified staging copy,
  with a marker recording completion. Older builds keep reading the same key,
  and if the device-only re-add fails the key is written back under its name
  so an older build installed before the next launch still finds it. A 4.4.5
  install that already moved the key is restored to the original name, and if
  two different keys are ever found, neither is overwritten or deleted.
- A failed one-time rewrite of older DNS logs no longer counts as corruption.
  It used to move the store, digests included, into the backup and delete it;
  the store now stays in place and the next launch retries.
- DNS log records of chats that no longer exist are dropped whenever the chat
  list loads, which also finishes a deletion that an earlier session could not
  save while the log store was unreadable. Clearing all chats clears their log
  records too, including a query still in flight.
- Deleting a chat still completes, and removes its log records, when removing
  the chat corruption backup fails.
- Remove the unused Face ID usage description; the app never requests
  biometric authentication.

### Fixed

- Android native DNS no longer rejects a valid answer when an emoji is split
  across TXT character-strings in some positions (3+1). The decoder now finds
  the incomplete tail itself instead of relying on Android's decoder state,
  matching the iOS implementation.
- Sharing a chat labels each speaker in the selected language ("You" /
  "Assistant", "Você" / "Assistente") and shows failed replies with the
  localized error text instead of the stored diagnostic. The chat list and the
  chat screen share the same transcript.

### Changed

- Remove the transport-preference parameter from the DNS service; every query
  uses native -> UDP -> TCP. The Settings test hint now says so.
- The chat route hydration spec renders the route and checks behavior (4 tests,
  each shown to fail against a deliberate break) instead of matching source
  text.

## [4.4.5] - 2026-09-15

Build `89` -> `90`. Expo SDK 57 patch upgrade, a pre-production security review
and a best-practices review. No store upload or production promotion. The key
migration below was replaced in 4.4.6 after a downgrade data-loss case.

### Dependencies

- Upgrade the 13 Expo SDK 57 packages to the set `expo@57.0.22` expects, and
  update the matching iOS pods. React Native stays at 0.86.3. SDK 58 is still a
  preview on a React Native release candidate, so it was not adopted.
- Update `expo-doctor` to 1.20.4 (20/20 checks pass).
- Remove the `image-size` audit suppressions, which had done nothing since
  4.3.6 because the package left the dependency tree then, and the expired
  release-age exclusions. `pnpm audit` passes with no suppressions.
- `expo-glass-effect` now reports Liquid Glass as available in apps built with
  the iOS 27 SDK.

### Security

- Move an encryption key written before 4.3.6 to a device-only keychain entry.
  Those keys used the library's default accessibility, which a backup restores
  onto another device, and expo-secure-store cannot change an existing item's
  accessibility. The key is copied, read back, and only then is the old entry
  deleted. While the old entry exists it stays authoritative, so a failed,
  partial or mismatched copy is never used, and every launch repeats the move
  until it completes.
- DNS logs no longer store an unsalted SHA-256 of prompts, titles and
  responses, only their lengths; older logs are rewritten on load. Short
  prompts made those digests confirmable by guessing. Deleting a chat now also
  removes its log records, including a query still in flight and records not
  yet loaded from storage, and the opaque chat corruption backup.
- Remove the public recursive resolvers (Google and Cloudflare) from the
  allowlist. A persisted IP resolver is reset to `llm.pieter.com`, so Android's
  UDP/TCP fallbacks can no longer send prompts to a third party that the
  privacy disclosures do not name.
- Reject external links that contain a backslash, which iOS Foundation and the
  app's URL check parse to different hosts, and open the validated URL instead
  of the raw string.
- The Android legacy dnsjava rung uses a fresh cache per lookup, so an earlier
  answer is never replayed for an identical prompt.
- CI checkouts no longer keep the Git credential, and the `modules/dns-native`
  npm override that disabled npm's release-age protection is gone. Android
  backups are also disabled in `app.json`, so a clean prebuild keeps the
  manifest setting.

### Fixed

- Answers with accented characters are decoded correctly. The Android legacy
  rung returned dnsjava's escaped form (`n\195\163o`), and a multibyte
  character split across two TXT character-strings made iOS and Android reject
  the answer and JavaScript show replacement characters.
- A message that cannot be sent, such as emoji or punctuation only, stays in
  the composer with a message explaining why. Before, the text was erased, the
  error said the DNS request failed, and Retry resent an older, unrelated
  failed prompt.
- Chat errors are shown in the selected language on the chat list and the
  chat screen; the list could show raw English transport diagnostics, and a
  storage reset was reported as a DNS failure. Retry only resends the prompt
  whose request failed.
- A failed or in-progress DNS log load can no longer let the next write replace
  the stored history with the entries created since launch.
- Remove the stored "Allow Experimental Transports" preference, whose toggle
  was already gone. A stored `false` pinned an install to native-only DNS with
  no way back; every send and the Settings transport test now use the full
  native -> UDP -> TCP chain.
- Sharing from the chat screen uses the same transcript format and localized
  failure alert as sharing from the chat list, instead of hard-coded English
  "You"/"AI" labels and an unhandled share failure.
- Starting a new send clears the previous error, so an earlier failure's toast
  and Retry do not reappear while the new request runs.

### Changed

- CI runs `pnpm audit` and Expo Doctor in their own job, so an upstream
  advisory or Expo patch no longer skips lint and unit tests.
- Five UI accessibility and reduce-motion specs now render components and check
  behavior instead of matching source text (22 -> 40 tests, each shown to fail
  against a deliberate break). Dead sanitizer and thread-pool constants, an
  unused onboarding API and unrendered English onboarding step text are gone.

## [4.4.4] - 2026-09-05

Build `88` -> `89`. Cleanup, security and render-performance pass. No store
upload or production promotion.

### Security

- Remove two branches that shipped in the release bundle and could weaken
  encryption at rest. Both were gated on `process.env.JEST_WORKER_ID`, which
  Metro does not substitute, and returned a constant key and a constant
  AES-GCM nonce; reusing a nonce under one key leaks the authentication key,
  not only plaintext. Tests now supply their inputs through mocks, a test
  asserts that two encryptions of the same plaintext use different nonces, and
  a repository check fails if such a branch is reintroduced.
- Record the OWASP MASVS-NETWORK-1 result as a deliberate, unmitigated failure
  rather than implying a control, note that the traffic matches DNS-tunneling
  detection so filtered networks are an expected failure mode, and state the
  JavaScript AES timing caveat and the absence of key rotation.

### Performance

- Load the UDP and TCP transport libraries on first use instead of at import.
  They were pulled into startup through a root provider even for sessions that
  only reached the native transport or mock responses.
- Show the assistant answer before the encrypted history write rather than
  after it, and keep the DNS log store write off the message-send path.
- Coalesce DNS log notifications, which previously fired once per log entry and
  cloned the whole store each time.
- Build the Markdown parser once instead of on every render of every message;
  the renderer's own defaults were rebuilding it per bubble.
- Stop mounting the modal subtree of hidden bottom sheets, share one Reduce
  Transparency subscription across glass surfaces, and read window dimensions
  once per message list instead of once per row. A closed sheet still runs its
  own hooks, so its animated values and dimensions subscription are still
  created; only the modal and its children are skipped.
- Ship the in-app icon at the size it renders, cutting 1.1 MB from the bundle
  and its decoded bitmap from 4 MB to 256 KB.

### Changed

- Fix clipped chat paragraphs by constraining message content inside the native
  context menu; retain intrinsic sizing for short messages and copy/share
  actions.
- The transport-test throttle notice now follows the selected language; it was
  hardcoded Portuguese for every locale.
- Remove roughly 3,700 lines of dead weight: 26 test files that asserted on
  source text, comments or marketing copy rather than behavior, dead exports
  across services and theme tokens, 126 unreferenced translation keys, the
  unused end-to-end runner, a screen reachable only by deep link, superseded
  planning documents, and two development dependencies. The unreachable
  multi-server fallback in the DNS service is gone; the transport-level error
  already carried the network and settings guidance.
- Replace the test-count floor with a check that every spec on disk is
  discovered, and take the marketing video check out of the standard
  verification chain.

## [4.4.3] - 2026-09-05

Build `87` -> `88`. Release candidate following the full codebase audit.

- Tag `v4.4.3-beta1` identifies the verified source; signed archive/export and internal TestFlight upload passed, with build `88` processed `VALID` and strict validation at zero errors/warnings. The matching App Store draft is prepared; production remains `4.0.23` pending privacy/content decisions and authentication.
- Remove the nonfunctional profile export action, unused styling/haptic helpers and mock-only native tests; protect message-list behavior and reject empty Android bundles in alignment checks.
- Hash chat corruption-backup error metadata so malformed decrypted fields cannot be persisted in plaintext; preserve encrypted recovery payloads.
- Install hooks in valid empty-template Git checkouts without overwriting existing hooks or using external custom directories.
- Refresh the release runbooks and shared agent guidance with current verification evidence and explicit production prerequisites.

## [4.4.2] - 2026-09-04

Build `86` -> `87`. Codebase audit and maintenance update; no store upload or production promotion.

### Fixed

- Finish settings hydration on first install and make network recommendations immediately available, with bilingual save/error/retry feedback.
- Reject native DNS names above the expanded 255-octet wire limit and hash corruption-backup error metadata that could otherwise quote private content.
- Fix the decoder denial-of-service advisory with a scoped dependency override and tested Metro consumer migration; remove its suppression.
- Make version writes, interrupted linters, Android alignment checks and incomplete DNS harness responses fail visibly; preserve foreign Git hooks and support linked worktrees.
- Pin React Doctor and reject incomplete analysis even when its CLI reports a successful exit; keep diagnostic warnings visible.

### Changed

- Load chat history once at startup, remove a redundant serialization traversal and animation completion render, and delete unused contexts, APIs, constants and comment-only tests while retaining behavioral regressions.
- Remove broken Fastlane screenshot commands, unregistered screenshot-test sources and unused migration tooling; document compiled-app QA, debug access, worktree isolation and remaining production decisions.
- Consolidate shared agent instructions in AGENTS.md, make CLAUDE.md an entry point, and align CI with the supported Node version file.

## [4.4.1] - 2026-09-04

Build `85` -> `86`. Review follow-up to `4.4.0`: a link-spoofing fix in the one
control guarding untrusted model output, plus cross-platform parity and
dependency advisories.

### Release

- Tagged `v4.4.1-beta1` from the exact source that produced the signed archive
  and IPA. TestFlight processed build `86` as `VALID`, internal tester group
  only. No matching App Store version record exists, so this is a beta
  release, not production.
- Still no physical-device install proof: the authorized iPhone remained
  locked, so the developer disk image could not mount. On-device behavior is
  unverified for both `85` and `86`.
- **Correction.** The iOS cancellation-ordering finding carried from `4.4.0`
  does not apply, and the note published with this entry was wrong on its key
  premise: it claimed `queryTXT` and `cancelActiveQueries` are exported from
  different native modules with unordered method queues. They are not. Both are
  declared on `RNDNSModule` and exported by the one
  `RCT_EXTERN_MODULE(RNDNSModule)` block, so JS calls arrive in order on a
  single serial methodQueue; `RNDNSModule.queryTXT` forwards synchronously; and
  since SE-0431 a `Task` created in an actor-isolated context enqueues
  synchronously onto `MainActor`, which runs jobs in enqueue order. The query
  registers in `activeQueries` before its first `await`, so a cancel issued
  after it cannot be admitted first.
  `iosDnsResolver.policy.spec.ts` now gates that ordering by construction
  (registration must precede the first suspension, and the bridge must forward
  synchronously). This repo still has no iOS test target, so the conclusion is
  structural rather than executed.

### Security

- External links from model output can no longer carry userinfo.
  `https://llm.pieter.com@evil.example/` parses with host `evil.example` while
  reading as the trusted resolver, and the confirmation dialog printed the raw
  href -- so a hostile link returned by the DNS server, or substituted on-path
  into an unsigned TXT answer, could be approved by a user who checked it. The
  allowlist now rejects any URL carrying a username or password, and the dialog
  shows the resolved target instead of the raw href.
- Android now enforces the same 63-character label cap as iOS when pinning a
  query to its zone. Without it the two platforms disagreed on the same
  tampered bundle: iOS rejected an over-long label natively, Android did not.
- Resolved both `@xmldom/xmldom` advisories (GHSA-6gmq-8vp8-gcm6, XML fragment
  injection) by moving to patched releases on each line -- `0.8.15` where the
  `0.8` line is required and `0.9.12` for `plist@3` -- rather than suppressing
  them.
- `queryWithServer` no longer defaults its deadline. It is the retry loop, so a
  caller that omitted the argument silently received a fresh full budget on
  every entry, defeating the wall-clock bound `4.4.0` introduced.
- The iOS query-zone pin now has a policy gate. Android already asserted its
  equivalent, so the iOS guard could have been removed without failing a test.

### Fixed

- The `dns-native` CI job compiles and runs `DNSResolver.java` through `javac`
  but pinned no JDK, riding whatever the runner happened to ship. It now pins
  Temurin 17, matching the `android` job.
- The JVM gate discovers its Java stubs instead of listing them by hand. The
  hand-maintained list silently excluded a newly added stub, which surfaced as
  a bogus "DNSResolver.java does not compile" failure.
- Raised the JVM gate's spawn budgets. A compile that takes seconds when idle
  hit the 30-second bound on a loaded host, failing the gate for machine load.

### Changed

- Aligned the Expo SDK 57 patch set again (four packages) and re-resolved the
  iOS pods after the native module versions moved; `expo-doctor` is 19/19.
- Corrected the documented consequence of selecting an IP resolver. The
  Settings picker offers only the two LLM hostnames, so an IP resolver arrives
  only from a setting an older install persisted; with experimental transports
  off it is retried `MAX_RETRIES` times before failing, and succeeds anyway if
  Mock DNS is enabled. `DNS-PROTOCOL-SPEC.md` also still described the removed
  Android DNS-over-HTTPS rung.
- `ALLOWED_DNS_SERVERS` no longer claims the three allowlists stay set-equal;
  the invariant has been containment since `4.4.0`.

## [4.4.0] - 2026-09-02

Build `84` -> `85`. Native DNS transport hardening: the Android
DNS-over-HTTPS fallback is gone, the native bridge accepts only port 53, and
every native query is pinned to the allowlisted zone.

### Release

- Tagged `v4.4.0-beta1` from the exact source that produced the signed archive
  and IPA. TestFlight processed build `85` as `VALID`, distributed to the
  internal tester group only. No matching App Store version record exists, so
  this is a beta release, not production.
- No physical-device install proof for this build: the authorized iPhone stayed
  locked, so the developer disk image could not mount and `devicectl` could not
  install or launch. On-device behavior is unverified.
- Known issue, not fixed here: on iOS, `queryTXT` and `cancelActiveQueries`
  create independent unstructured Tasks, so a cancel can be admitted before a
  query that was requested first and report zero cancellations while that query
  proceeds. A stale result is still rejected by the JavaScript lifecycle guard,
  so no wrong data reaches the user. A correct fix needs a lock-protected
  cancellation generation read outside the MainActor, and this repo has no iOS
  test target to verify the ordering, so it is deliberately deferred.

### Security

- Removed the Android Cloudflare DNS-over-HTTPS fallback and the
  `HttpURLConnection` body reader behind it. The native resolver now speaks
  only DNS, so no DNS query leaves the device over HTTPS to a third party.
- The native bridge accepts port 53 and nothing else on both platforms. JS
  never sends another port -- every `DNS_SERVERS` entry uses 53 and
  `validateDNSServer` rejects `host:port` input -- so a non-53 port can only
  come from a tampered bundle aiming an allowlisted host at another service.
- Every native query name is pinned to the selected resolver's zone, mirroring
  `composeDNSQueryName`, so an allowlisted resolver cannot be used to reach a
  name outside that zone.
- The compiled-in native allowlist is now the two LLM zones only, never a
  public recursive resolver. It stays a strict subset of the JavaScript
  `ALLOWED_DNS_SERVERS`; the subset direction is enforced by test, and both
  platforms must narrow identically so one user setting cannot succeed on iOS
  and fail on Android.
- Aligned the Expo SDK 57 patch set (nine packages), returning `expo-doctor`
  to 19/19.
- Recorded a time-boxed audit suppression for `decode-uri-component`
  (GHSA-vcc3-ghjq-m6fr / CVE-2026-45822, moderate). Its only patched release,
  `0.5.0`, is ESM-only while `query-string` requires it from the Metro CommonJS
  bundle, so there is no version to move to; the entry carries the blocker and
  a recheck date, and every other advisory still fails the build.

### Changed

- Concurrent identical native DNS queries are no longer coalesced onto one
  in-flight request. Each query owns its own socket, deadline, and
  cancellation, so cancelling one caller can never silently cancel another.
- JavaScript and TypeScript tooling now uses Oxfmt for deterministic formatting
  and a broader Oxlint correctness profile alongside the existing ast-grep
  structural rules. Formatting is enforced by CI, `verify:*`, and pre-commit;
  the obsolete, unconfigured ESLint stack was removed from the native workspace.
  The supported Node floor is now 22.13, matching the installed React Native
  and Metro engine requirements.

### Fixed

- Each JavaScript transport rung now passes its own absolute deadline through
  the native bridge, where Android and iOS convert it once to a monotonic
  budget. Expired or background-cancelled queries cannot start later native
  fallbacks, and foreground queries remain reusable after cancellation. The
  native module now has an isolated TypeScript gate in `verify:all`.
- `verify:typed-routes` now deletes the generated declaration and polls for it,
  instead of trusting the promise returned by Expo's debounced generator. The
  gate was failing in CI on a clean checkout while passing locally against a
  stale file.
- Restored the Android JVM boundary harness after the DNS-over-HTTPS removal:
  the stub `android.util.Log` was missing the two-argument `e` overload the real
  API declares, which broke compilation of the resolver under test.

## [4.3.6] - 2026-08-31

Build `83` -> `84`. Pre-production correctness, security, release-tooling, and
accessibility audit for the TestFlight beta line.

### Release

- Tagged `v4.3.6-beta1` from the exact source used for the signed archive and
  IPA. The compiled Release app installed and remained running on an authorized
  physical iPhone, and TestFlight processed build `84` as `VALID` with bilingual
  test notes and strict validation at `0` errors and `0` warnings. No matching
  App Store version record exists, so this is a beta release, not production.

### Fixed

- Native DNS queries now share one monotonic deadline across Android hostname
  resolution, UDP, DoH, and legacy fallbacks; iOS cancellation can no longer
  strand a connection-ready continuation. Both native parsers now reject
  truncated answers, malformed TXT segments, invalid UTF-8, and incomplete names
  instead of returning partial data. A stuck Android platform hostname lookup no
  longer blocks every later query; one bounded recovery lane remains available,
  and saturation fails fast without unbounded thread creation.
- Encrypted storage now rejects malformed AES-GCM envelopes and preserves chats
  and DNS logs when SecureStore key access is corrupt or temporarily unavailable
  instead of silently rotating the key or deleting data. Chat recovery creates
  and verifies an encrypted backup before removing a damaged primary payload.
  Web queries consistently use the documented mock transport, and DNS-log
  initialization is single-flight with an explicit cleanup-scheduler lifecycle.
- Follow-up corrections to the flat redesign: grouped form sections are rounded
  again (the radius had travelled with the removed glass wrapper), the Logs
  method badge now meets the 4.5:1 small-text contrast bar in both themes, the
  last row of a log list and of the onboarding network list no longer draw a
  stray separator, the onboarding chat preview uses the same bubble text token
  as the real chat, user bubbles and onboarding actions now meet the WCAG AA
  small-text contrast bar in both themes, onboarding network rows no longer shift
  sideways as each stage activates, and the onboarding feature cards no longer
  carry accessibility labels that VoiceOver ignored.
- Logs now surface localized load failures without unhandled promise rejections
  or post-unmount updates. Haptics copy no longer claims a Reduce Motion behavior
  the app does not implement, marketing videos no longer expose prompt-derived
  DNS labels or advertise nonexistent conversation search, and site video
  captions follow the active locale.
- `LiquidGlassWrapper` now keeps one supported `GlassView` mounted while the
  asynchronous Reduce Transparency value resolves, switching the native effect
  between `none` and `regular` instead of replacing the element tree. The
  conservative first frame stays opaque, child state is preserved, and Expo's
  runtime availability guard is honored instead of being bypassed from the iOS
  version number.
- Updated the Expo SDK 57 patch set, including React Native `0.86.3`, to pick up
  current Hermes/startup fixes and realign the iOS pod graph.
- `pnpm run ios` crashed at `DOMParser.parseFromString: the provided mimeType
  "undefined" is not valid` before it could build. The unscoped
  `@xmldom/xmldom: '>=0.8.13'` security floor pulled `@expo/plist` (which
  declares `^0.8.8` and parses without a mimeType) onto xmldom `0.9`, where
  that became a hard error. `@expo/plist` is now scoped to the patched `0.8`
  line; `plist@3`, which genuinely wants `^0.9.10`, is unchanged.

### Security

- Model output Markdown now renders only through a hardened wrapper that removes
  images and confirms allowlisted external links. A structural lint rule and
  positive-control fixtures prevent direct renderer imports from bypassing it.
- Release-owned workspaces now share the root pnpm lock and audit policy, GitHub
  Pages actions are pinned to immutable commit SHAs, Corepack is enabled before
  pnpm-dependent setup, and the release gate builds and verifies the exact site
  output directory, videos, poster stills, and native-module tests.
- User-facing copy now also states that DNS responses are not authenticated and
  may be altered in transit. Packet validation rejects malformed responses but
  does not prove which provider produced a syntactically valid TXT answer.
- Android setup verification now validates the Metro port and passes both port
  and ADB serial values as process arguments instead of interpolating them into
  shell commands.
- Onboarding and chat-list copy now state that prompts reach a third-party DNS
  service whose retention may be outside DNSChat's control. Store release
  runbooks conservatively block submission until the provider's retention,
  secondary-use, deletion, and service-provider status is documented.
- Floored `nanoid` at `^3.3.18` (GHSA-2v37-7h3g-55p8, custom generators can
  loop indefinitely when size is zero). Caret-pinned rather than `>=` because
  every consumer here wants `^3` and `>=` would resolve to `6.x`.
- Suppressed the two high-severity `image-size` denial-of-service advisories
  (GHSA-w3rx-r6r6-pgpr ICNS, GHSA-5p2g-fcmc-qvqq JXL/HEIF) in
  `pnpm-workspace.yaml` with a `2026-09-12` recheck. No fixed release exists:
  both advisories declare `patched >=2.0.3` while npm's newest is `2.0.2`.
  `image-size` is Metro-only, used at bundle time on assets in this repository,
  and is not part of the shipped binary. See `SECURITY.md`.

## [4.3.5] - 2026-08-05

Build `82` -> `83`. Send button disc actually paints.

### Fixed

- Chat send button still showed only a lone ↑ after 4.3.4: `backgroundColor` on
  `Animated(PressableRipple)` was dropped at runtime because PressableRipple
  wraps `style` in a function. Disc chrome now lives on an `Animated.View`
  wrapper (solid `#636366` / `#C7C7CC` idle, `userBubble` when sendable);
  press handling stays on a plain child PressableRipple.

## [4.3.4] - 2026-08-05

Build `81` -> `82`. Security hardening (encryption key pinned to the device,
dependency floors for a published advisory), dependency alignment that also
fixes the iOS device build, and a chat send-button visibility fix.

### Security

- The local encryption key is no longer included in iCloud backups. The
  keychain item was written with the default accessibility class
  (`kSecAttrAccessibleWhenUnlocked`), which migrates on restore, while the
  ciphertext travels in the app's backup - together they defeat AES-GCM at
  rest. `generateAndPersistKey` now stores the key with
  `WHEN_UNLOCKED_THIS_DEVICE_ONLY`, so a restored backup cannot recover the key
  on another device. `__tests__/encryptionService.key.spec.ts` asserts the
  accessibility option on every key write.
- Raised the `brace-expansion` dependency floor to `5.0.9` (JS and the native
  module) for GHSA-rgw5-rvv9-x895. `pnpm audit` reports no known
  vulnerabilities.

### Fixed

- Chat send button was nearly invisible when idle on dark input: disabled state
  stacked translucent `palette.tint` × button opacity `0.4` × arrow opacity
  `0.55`. Idle is now solid `textTertiary`, sendable is solid `userBubble`, no
  opacity stack. Covered by `chatInput.behavior` / `chatInput.comprehensive`.
- `ios/Podfile.lock` drifted from `package.json`: it still pinned React Native
  `0.86.0` and the pre-alignment Expo patch versions while the manifest had
  moved to `0.86.2` / the expo-doctor-aligned set. A signed device build
  therefore failed to find `RNWorklets` headers, and `verify:ios-pods` did not
  catch it because it only tracked the `expo` and `expo-modules-core` pods.
  The lockfile is regenerated from the aligned manifest (React Native
  `0.86.2`, Hermes `250829098.0.16`, RNWorklets `0.10.1`, ExpoRouter
  `57.0.10`, EXConstants `57.0.9`), and the sync guardrail now also tracks
  `react-native` and `react-native-worklets` pods with a regression test, so
  RN core and worklets patch drift fails `verify:ios-pods` instead of
  surfacing as a device-build failure.

### Changed

- Aligned the Expo SDK 57 patch set with `expo-doctor` and `verify:sdk-alignment`:
  `expo` `57.0.10`, `react-native` `0.86.2`, `react-native-reanimated` `4.5.1`,
  `react-native-worklets` `0.10.1`, plus the `@expo/*` packages flagged by the
  doctor. `pnpm-workspace.yaml` documents that pnpm 11's `minimumReleaseAge`
  policy is active by default and lists the aligned packages in
  `minimumReleaseAgeExclude` so frozen installs resolve them.
- Corrected the iOS physical-device install recipe in `CLAUDE.md`. It specified
  `-configuration Debug`, which produces an app with no embedded
  `main.jsbundle` - installing it boots straight to the React Native redbox
  `No script URL provided` unless Metro is running and reachable. The recipe now
  uses Release, verifies `main.jsbundle` exists, distinguishes the CoreDevice id
  from the hardware UDID (they are different values used by different tools),
  and includes the survival/deep-link/screenshot proof commands. Adds Common
  Issues entries for that redbox and for development profiles that name the
  right certificate but embed a superseded one.
- Hardened the Remotion launch-video research docs (autoreview findings):
  `ffprobe` calls now use the Remotion-bundled binary via `pnpm exec remotion
  ffprobe` instead of assuming a system install, and the capture script creates
  the output directory before copying frames.

## [4.3.3] - 2026-07-28

Build `80` -> `81`. Audit-driven release: two gates that reported green while
checking nothing now enforce, and two real defects found behind them are fixed.

### Fixed

- The JS UDP transport could never send. `performNativeUDPQuery` created a
  socket and called `send()` without binding it, and `react-native-udp` throws
  `ERR_SOCKET_BAD_PORT` from `send()` on an unbound socket - so on Android the
  middle rung of the `native -> UDP -> TCP -> mock` chain failed instantly on
  every attempt. The error was then relabelled "UDP port 53 blocked by
  network/iOS", pointing debugging at the network instead of the missing bind.
  The socket now binds to an ephemeral port first, bind failures report
  `Failed to bind UDP socket:` and are no longer reclassified as a blocked
  port, and the test mock enforces the bound precondition so the regression
  cannot return.
- One corrupt message no longer hides the entire chat history. The
  `StorageCorruptionError` path called the recovery load, discarded the
  surviving chats it returned, and set the list to empty - and since the
  quarantine is not persisted for encrypted payloads, the history stayed
  invisible on every subsequent launch while remaining decryptable in storage.
  Recovered chats are now shown, `preserveChatId` resolves against them, and a
  full reset happens only when recovery itself fails. Both outcomes have
  localized copy in `en-US` and `pt-BR`.
- `pnpm run lint` now loads and enforces the ast-grep rules. It was passing a
  rule file to `ast-grep scan --config`, which expects a project config, so it
  loaded `effectiveRuleCount=0` and always exited 0 - in CI, in the pre-commit
  hook, and in `verify:all`. Adds `sgconfig.yml` with `ruleDirs`, converts the
  rules to ast-grep's single-rule format, and covers both banned patterns in
  `.ts` and `.tsx` (they are separate ast-grep languages, so one rule per
  pattern silently missed half the codebase). `__tests__/repo.lint.spec.ts` now
  runs the linter against real violation fixtures instead of asserting on
  script text, so an inert gate fails the suite.
- CI and the generated pre-commit hook no longer pass `--passWithNoTests` to
  Jest, so a broken `testMatch` fails instead of reporting a green no-op.
  `__tests__/repo.ci.spec.ts` asserts test discovery still finds at least 100
  files.

### Changed

- Optimized `CLAUDE.md` and `AGENTS.md` for current Claude 5 (Fable 5 / Opus 5)
  prompting guidance: the Argent/AXe runtime-verification policy is now stated
  once (in `CLAUDE.md`) with pointers elsewhere, the iOS platform notes are
  restructured into durable rules vs release-state history, and redundant
  emphasis was removed. Docs-only; no behavior or command changes.
- Corrected and completed `CLAUDE.md` against the current repo: added a Start
  Here doc map (`AGENTS.md`, `SPECIFICATION.md`, `docs/README.md`,
  `DESIGN.md`/`PRODUCT.md`), documented the toolchain pins and the missing
  `typecheck`/`verify:fast`/`verify:dnsresolver-sync`/`verify:sdk-alignment`
  commands, added an "Enforced Repo Policies" section for the `__tests__/`
  policy specs (no emoji, no `console.*` in `src/`, no pure-black literals,
  Plain Language Rule, hygiene/credentials), expanded the CI section to the
  real three-job gate, replaced a stale `dnsService.ts` line-number hint,
  refreshed the iOS release state to `4.3.2` build `80` on `main` with
  `4.2.3` build `77` as the last TestFlight release, and added Common Issues
  entries for the pnpm `--` forwarding trap, the local `DEVELOPMENT_TEAM`
  test failure, and the Node version pin.
- Corrected four `CLAUDE.md` statements that a follow-up audit proved false:
  `getLLMServers()` returns a single server (`llm.pieter.com`), not two, so
  there is no server-level fallback; `gitleaks` does run in CI via its own
  workflow (four workflows exist, not one); `pnpm run lint` was loading zero
  ast-grep rules and enforcing nothing (fixed in this same release, above);
  and the CI job inventory omitted the `sbom` job and the tracked
  `.env*.example` hygiene exception.
- Pinned `.node-version` to `24`. `verify:react-compiler` crashes on Node 26
  (`react-compiler-healthcheck` loads yargs, which fails with
  `require is not defined in ES module scope`); the full gate is verified
  clean on Node `24.18.0`.

## [4.3.2] - 2026-07-28

Build `79` -> `80`. Bun-to-pnpm migration close-out, refreshed transitive
dependency security floors, multipart TXT parsing fix, and additional
improve-deep audit correctness fixes. Working version on `main`; not a
TestFlight release.

### Changed

- Completed the package-manager migration from Bun to pnpm: removed tracked
  `bun.lock`/`bunfig.toml`, committed `pnpm-lock.yaml` and `pnpm-workspace.yaml`,
  and updated all scripts, CI, docs, and repo-policy tests to use pnpm.
- CI now enables Corepack so the `packageManager` field is the single source of
  truth for pnpm, and pins Node.js to `22.23.1` for reproducible builds.
- `expo-doctor` is now a pinned devDependency; the verify script uses
  `pnpm exec` instead of unpinned `npx`.
- Aligned the Expo SDK 57 dependency set to the versions `expo-doctor` requires
  (`expo` 57.0.8, `expo-router` 57.0.8, `react-native-screens` 4.26.0 and the
  related patches), restoring a 19/19 doctor run, and regenerated `Podfile.lock`.
- The web tab layout imports `Tabs` from `expo-router/js-tabs`; the root
  re-export is deprecated in SDK 57 and will be removed.
- `react-doctor` is wired into `verify:all`, with the false positives it reports
  recorded as justified per-file exemptions in `doctor.config.json` (the repo
  cannot use `finally` blocks — the React Compiler cannot lower them).

### Fixed

- Refreshed security version floors in `pnpm-workspace.yaml` so `pnpm audit`
  reports no known vulnerabilities (`brace-expansion`, `js-yaml`, `shell-quote`,
  `postcss`).
- Removed the stray `--` separator from pnpm script invocations in CI, the
  pre-commit hook, docs, and tests; pnpm forwards `--` literally to scripts,
  which broke jest flags and would have blocked commits/CI.
- Multipart TXT responses containing newlines are now parsed correctly instead
  of leaking the `1/N:` prefix or failing as mixed plain/multipart records.
- `scripts/run-ast-grep.js` no longer re-runs the `@ast-grep/cli` postinstall on
  every lint invocation when the binary is already present.
- `ChatInput` now enforces the sendable DNS-label limit (63 characters) instead
  of the larger pre-sanitization allowance, so text typed past the real limit
  is no longer silently destroyed on send.
- `ChatContext.sendMessage` sets the loading state before any early return, so
  in-flight UI feedback cannot be left stale when a second send is single-flighted.
- `GlassSettings` reset now restores every persisted setting (server, mock DNS,
  experimental transports, haptics, locale, theme, and accessibility) instead of
  only a subset, matching the "reset all settings" confirmation.
- `GlassSettings` clear-cache now resyncs the chat list even when an error
  occurs partway through, preventing the UI from showing chats that were already
  deleted.
- `GlassChatList` translates the untitled-chat sentinel at render time instead of
  showing the English "New Chat" string to pt-BR users.
- `DNSService` distinguishes a per-method timeout from overall query-budget
  exhaustion. Previously a transport that merely hung (the blocked-port case the
  fallback chain exists for) raised a budget error at 10s with 10s of budget
  left, which aborted the whole query — so UDP and TCP were never attempted.
- `StorageService` corruption recovery no longer recursively enqueues itself
  inside the operation queue, and now runs the backup plus a compare-and-delete
  through that queue, so concurrent recovery can no longer wipe a chat created
  in parallel.
- A message left in `sending` when the OS kills the app mid-query is hydrated as
  an error instead of rendering a typing indicator forever with no retry.
- `verify:typed-routes` now runs Expo's real typed-routes generator and fails
  when the declaration does not augment `expo-router`. It previously fell back
  to writing a comment-only stub over `.expo/types/router.d.ts` and passed with
  a warning, so `Href` never narrowed and CI typechecked with no router types.
- Removed the redundant `react-native-reanimated/plugin` entry from
  `babel.config.js`: `babel-preset-expo` already registers the worklets plugin
  it now re-exports, so every file was running the same visitors twice.
- Settings presents as a modal again: `presentation` is declared on the layout's
  `Stack.Screen` instead of from inside the route body, where it was applied by
  a layout effect after the native screen had already been pushed.
- A cold deep link (`dnschat://chat/<id>`) now builds a back stack behind the
  target screen via `unstable_settings.anchor`, instead of stranding the user on
  a screen with no back affordance.

## [4.3.1] - 2026-07-13

Build `78` -> `79`. Concurrency hardening for chat-storage corruption
recovery: closes a latent data-loss race without weakening encryption at rest.
Working version on `main`; not a TestFlight release.

### Fixed

- Chat-storage loads no longer perform a non-queued write to the primary chat
  key. Previously a corruption-quarantine or legacy-plaintext migration could
  persist from the read path, outside the serialized mutation queue, where it
  could overwrite a concurrent write and lose data. Legacy plaintext is now
  re-encrypted through the mutation queue (still guaranteed for read-only
  upgrades), and quarantine cleanup persists on the next queued mutation, so all
  writes to the chat key stay serialized.

## [4.3.0] - 2026-07-13

Build `77` -> `78`. Home-screen "Signal Path" redesign, cross-platform web
parity (working alerts and theme on web), plain-language copy, and resilient
chat-storage corruption handling. Working version on `main`; not a TestFlight
release.

### Added

- A clearer home-screen signal path from device to DNS resolver to TXT
  response, with an explicit reminder that DNS traffic is observable and must
  not carry sensitive data.
- Product and design contracts for the restrained, native-first visual system.
- A platform-aware alert wrapper so confirmation and destructive dialogs render
  on web (via native browser dialogs) instead of silently doing nothing.
- Shared color-scheme resolution so the theme preference (System/Light/Dark)
  is honored on web, where `Appearance.setColorScheme` has no effect.

### Changed

- The primary new-conversation action now has stronger hierarchy and consistent
  contrast-safe labeling and press feedback while preserving reduced-motion
  behavior; opaque Android controls use foreground ripples.
- Settings validation imports its narrow validation module directly instead of
  loading the DNS transport stack during provider initialization.
- User-facing copy was rewritten in plain language, removing promotional
  hyperbole in favor of factual descriptions of what the app does.

### Fixed

- Corruption handling in chat storage now quarantines individual malformed
  records instead of discarding the entire history: well-formed conversations
  survive when a single legacy or corrupt chat/message is present, the offending
  records are dropped (or repaired), and the original payload is backed up.
  Genuinely unparseable payloads still fail safe.
- Corrupt or structurally invalid encrypted chat records are rejected safely;
  supported legacy records receive normalized titles and message status.
- Invalid persisted onboarding progress is removed and reset instead of leaving
  the app on an impossible or blank step.
- Alert dialogs with no explicit buttons now stay dismissable on Android
  (the wrapper forwards the platform default instead of an empty action list).
- React Compiler/Doctor issues in keyed spreads, skeleton keys, Reanimated test
  state, and the oversized chat-list component. React Doctor is 100/100.

## [4.2.3] - 2026-07-10

Build `76` -> `77`. iOS 27 startup-crash recovery and TestFlight staging
release.

### Fixed

- iOS 27 launch crash for binaries linked with the Xcode 27 SDK. The app now
  adopts the required `UIScene` lifecycle, creates the React Native window from
  `SceneDelegate`, forwards Expo lifecycle events, and preserves cold-start and
  foreground deep-link routing. A repository contract test guards the native
  scene manifest and bootstrap wiring.

### Verification

- Build `76` was installed on a physical iOS 27 device and remained alive
  through normal, cold `dnschat://`, and foreground `dnschat://` launches.
- Final build `77` pre-archive gates passed on `2026-07-10`: `bun run
  verify:all` (125 suites and 983 tests passed; 1 suite and 13 tests skipped),
  native DNS module tests (8 suites and 65 tests passed), React Compiler
  healthcheck (101/101), Expo Doctor (19/19), `bun audit`, gitleaks, version
  synchronization, and `asc doctor`.
- Build `77` completed a signed App Store archive and IPA export, then uploaded
  to TestFlight and processed `VALID` on `2026-07-10`. Strict TestFlight
  validation reported `0` errors and `0` warnings; bilingual `What to Test`
  notes are present, the existing internal group receives the build, and
  non-exempt encryption is `false`.
- App Store submission remains separate: `asc validate` reported `app store
  version not found for version "4.2.3" and platform "IOS"`. No App Store
  version attachment or production submission is claimed.

## [4.2.2] - 2026-07-10

Build `74` -> `75` (absorbs the unshipped `4.2.1` dev bump). Deep-audit
hardening lane: Expo SDK 57 patch re-alignment (`expo` 57.0.4 line), a full
8-category advisor audit (plans `005`-`010`, all executed and reviewed), and
eight autoreview iterations whose accepted findings were fixed with regression
tests. Executors mixed per the orchestration policy (main session, Opus
subagents, codex); every diff reviewed in the main session.

### Added

- `verify:fast` script (typecheck + lint + test) for quick inner-loop gating.
- CI: `Typecheck` and `bun audit` steps in the test job.
- `dnsLogService.registerSensitiveValues()` — the sanitized DNS label and full
  query name are registered as redaction patterns before transport dispatch,
  with a regression spec in `dnsLoggingPrivacy.spec.ts`.
- New suites: `uiErrorPaths.contract.spec.ts`, `dnsService.udpDatagram.spec.ts`
  (incl. dropping a forged datagram then accepting the valid one),
  `chatContext.errorRecovery.spec.tsx`.

### Changed

- Expo SDK 57 patch alignment: `expo ~57.0.4`, `@expo/ui ~57.0.4`,
  `expo-router ~57.0.4`, `expo-linking ~57.0.2`; dropped the stale
  `overrides["expo-constants"]` pin; iOS pods refreshed.
- iOS native timeout budgets rebalanced to fit strictly inside the JS 10s
  `DNSService.TIMEOUT`: UDP 3.0s + TCP 6.0s, outer native `queryTimeout` 9.5s.
  The native side now always settles (and cleans up sockets) before the JS
  `Promise.race` abandons it, the TCP window keeps its original 6s (a TCP
  timeout is terminal; a UDP timeout falls through to TCP), and the old 8s
  outer budget no longer truncates a valid slow TCP fallback mid-flight.
- Native error classification (TS bridge): substring mapping now runs before
  the generic `DNS_QUERY_FAILED` code catch-all, ordered
  permission -> timeout -> network, so composed native messages carrying
  multiple indicators resolve to the actionable classification.
- iOS resolver: the composed UDP+TCP failure message preserves both causes
  instead of a hardcoded "timed out".
- Android resolver: label value no longer echoed in the byte-length error;
  empty-token filter after label split (iOS parity).
- `verify:all` reordered (fast static gates first).

### Fixed

- Chat route auto-create: bounded retry (`MAX_AUTO_CREATE_ATTEMPTS = 3`) so a
  persistent storage failure stops looping; guards reset on every successful
  creation and whenever the route target changes, so route-component reuse
  cannot strand a later visit after a failed burst.
- Chat list: double-tap "new chat" race guard; a mount load failure no longer
  leaves the skeleton up forever; the dismissed-error latch re-arms on both
  the chat-list and chat send paths.
- Logs pull-to-refresh no longer leaves the spinner stuck if `loadLogs`
  rejects.

### Removed

- `react-native-device-info` dependency (unused), `@types/react-native` from
  the dns-native workspace, dead `LiquidGlassCard`/`LiquidGlassNavBar`
  exports, orphaned `knip.json`.

### Docs / plans

- New self-contained plans `005`-`010` plus a refreshed `plans/README.md`
  (cycle-2 audit index, backlog, vetted-and-rejected findings).
- Release ledger corrected in `README.md`/`docs/README.md` (`4.2.0` build `73`
  is the latest `VALID` TestFlight build); `.env.development.example`
  rewritten (the app reads no custom env vars); `.firecrawl/` scrape cache
  gitignored.

### Release status

- Working version — NOT shipped to TestFlight and NOT built for device. Local
  gates green on `2026-07-10`: full `verify:all` (13 gates), dns-native
  workspace tests, and an 8-round codex autoreview loop converging on "no
  actionable findings".

## [4.2.0] - 2026-07-04

Build `72` -> `73`. iOS 26 HIG redesign pass across every screen, DNS transport
correctness hardening, storage write-amplification cleanup, dead-code removal,
and Expo SDK 57 patch alignment. The heavy backend/transport work was specified
as self-contained plans (`plans/001`-`004`) and implemented via a dispatched
`codex` (gpt-5.5) run, then reviewed and reconciled in the main session; the
frontend/visual redesign was authored in the main session. React kept at
19.2.3; migrations additive only.

### Added

- Shared SVG glyph components matching SF Symbol proportions — `ChevronIcon`,
  `CheckmarkIcon`, `CloseIcon` — replacing literal text glyphs (`›`, `•`, `X`)
  for correct optical centering and consistent stroke weight.
- Native pull-to-refresh (`RefreshControl`) support on `GlassForm`, wired into
  the chat list and the logs screen (the logs refresh handler was previously
  dead).
- Global wall-clock query budget (`TOTAL_QUERY_BUDGET_MS = 20000`) threaded
  through the DNS transport chain so a single `queryLLM` call cannot exceed 20s
  across all servers, retries, and transports.
- `StorageService.appendAndUpdateMessages` batched mutation entry point that
  coalesces the per-message encrypt+write cycles (write-amplification fix; the
  send path now performs at most two `setItem` writes per message).
- Anti-spoofing and framing test coverage: mixed plain/multipart rejection,
  TCP frame-length validation, DNS label boundary checks.

### Changed

- iOS 26 HIG redesign of every screen: flat iMessage-style message bubbles (drop
  shadows / Android elevation removed), `accessibilityRole="header"` on section
  and navigation titles, higher-contrast secondary text (tertiary -> secondary
  where it carried meaning), a 44pt bottom-sheet close target, an accent-locked
  "Latest" badge, success feedback moved from blocking alerts to a toast, a
  loading spinner in place of the send-button ellipsis, log status shown as
  vector check/close glyphs, and a decorative About logo hidden from VoiceOver.
- Tab bar no longer forces a single gray label color, restoring the native
  selected-tab accent tint (HIG "recognition over recall").
- Aligned Expo SDK 57 patch versions (`@expo/metro-runtime`, `@expo/ui`, `expo`,
  `expo-asset`, `expo-build-properties`, `expo-constants`, `expo-router`,
  `expo-splash-screen`) and refreshed the iOS CocoaPods graph so `expo-doctor`
  reports 19/19 checks passing.
- Replaced the `react-native-uuid` dependency with `expo-crypto` `randomUUID`.

### Fixed

- DNS UDP path on iOS now mirrors the TCP `defer`-based connection teardown
  (state handler cleared and connection cancelled), closing a native connection
  leak.
- TCP response framing now tracks whether the 2-byte length prefix was consumed
  (instead of overloading `expectedLength === 0`) and rejects frames shorter
  than the 12-byte DNS header.
- Mixed plain-and-multipart TXT record sets are rejected as invalid instead of
  being silently mis-reassembled.

### Removed

- Dead modules `src/components/layout/Screen.tsx` and
  `src/components/ui/LiquidGlassTextInput.tsx` (and their orphaned tests and
  `doctor.config.json` exemptions).

### Release status

- **SHIPPED to TestFlight — `VALID` on `2026-07-04`.** Bilingual "What to Test"
  notes (en-US + pt-BR) attached, and `asc validate testflight --strict`
  reporting `errors:0, warnings:0, blocking:0`. Signed with the Apple
  Distribution identity + App Store profile. This supersedes `4.1.3` build `70`
  as the latest `VALID` TestFlight build. (Build id, tester group, and signing
  identifiers are kept in private release notes per the redaction policy.)
- Local gates green before archive on `2026-07-04`: typecheck, ast-grep lint,
  react-compiler healthcheck (103/103), Jest (964 passing), dns-native workspace
  tests, DNSResolver sync, iOS pods sync, SDK alignment, `expo-doctor` (19/19),
  typed-routes, public-redaction, and security (`bun audit` + gitleaks).
- Direct install on the paired physical device and any App Store (production)
  submission remain separate claims not covered by this release.

## [4.1.5] - 2026-06-30

Build `71` -> `72`. SDK 57 staging target: Expo SDK 57 / React Native 0.86
upgrade, iOS CocoaPods refresh, release-doc sync, and app metadata bump for the
next TestFlight staging deployment.

### Changed

- Upgraded the app to Expo SDK 57 / React Native 0.86 using the stable Expo SDK
  57 release path, refreshed the iOS CocoaPods graph, and kept React pinned to
  19.2.3 per the SDK 57 release notes.
- Bumped Expo, iOS, and Android version metadata to `4.1.5` build/code `72`
  with `bun run sync-versions --bump-build`.

### Fixed

- Added the explicit React Native `PressableStateCallbackType` annotation needed
  by the SDK 57 / React Native 0.86 type surface in `PressableRipple`.

### Release status

- Staging/TestFlight deployment requires a fresh signed App Store archive/export,
  `asc publish testflight --wait` returning `VALID`, and `asc validate
  testflight` reporting `0` errors and `0` warnings after this final source/docs
  state is verified and pushed.

## [4.1.4] - 2026-06-23

Build `70` -> `71`. UI-polish pass applying the `make-interfaces-feel-better`
micro-detail principles and the Expo "professional design principles" article to
existing surfaces. JS/TS only — no native, transport, or behavior changes.

### Added

- Variant-gated tactile scale-on-press for iOS in `PressableRipple`: button-like
  variants (`primary` / `icon` / `destructive`) scale to `0.96` on press via a
  shared, critically-damped `SpringConfig.press` (no overshoot above `1.0`);
  surface variants (rows, cards, list items) keep the opacity dim — scaling a
  full-width row reads as cheap. A `pressScale` prop overrides the per-variant
  default; Reduce Motion and Android fall back to opacity feedback.
- Shared Jest mock for `react-native-reanimated`
  (`__tests__/mocks/react-native-reanimated.js`, wired via `moduleNameMapper`) so
  any suite that renders a reanimated-backed component gets a complete, working
  stub instead of hand-rolling a partial one.

### Changed

- Dynamic numeric text now uses tabular figures (`fontVariant: ["tabular-nums"]`)
  so widths stay stable as digits change: the chat input character counter, chat
  message timestamps (`HH:mm`), and the Logs screen clock times and latency
  durations.
- Canonical tactile press scale standardized to `0.96` (`buttonPressScale` and
  `AnimationConstants.scale.pressed`); the ChatInput send button's two inline
  press springs now reuse `SpringConfig.press`, and the button opts out of
  `PressableRipple`'s built-in scale (`pressScale={false}`) since it animates its
  own scale.

### Removed

- Dead `createButtonPressAnimation` helper (zero call sites) from
  `src/utils/animations.ts`.

### Verified

- `tsc --noEmit`, `lint` (ast-grep), and the full Jest suite pass (959 passing /
  13 skipped across 122 suites; the 4 rendering suites that exercised the new
  reanimated dependency were brought green by the shared mock). Codex structured
  review (`autoreview`) returned no accepted/actionable findings. The app was
  launched on an iOS 26.5 simulator and renders cleanly; the simulator instance
  served the previously-embedded bundle, so the static-style and interactive
  press deltas are verified by the test suite and review rather than
  pixel-confirmed at runtime. Not built for TestFlight; the latest `VALID`
  TestFlight build remains `4.1.3` build `70`.

## [4.1.3] - 2026-06-22

Build `69` -> `70`. Release-readiness and documentation-integrity pass on top of
the 4.1.2 premium-feel work (which was built into a Development-signed binary and
verified launching on a physical iOS device). No app-behavior change versus 4.1.2;
the substantive UX changes (keyboard drag-to-dismiss, calmer input spring, dead-code
removal) shipped under 4.1.2 and are carried forward here.

### Added

- Regression test locking the chat list's keyboard drag-to-dismiss contract
  (`__tests__/messageList.keyboardInset.spec.ts`): asserts `keyboardDismissMode`
  is `interactive` on iOS and `on-drag` on Android.

### Fixed

- Corrected contradictory release-state across changelog entries (flagged by a
  structured code review): the 4.1.1 entry now reflects that build `68` was built,
  uploaded to TestFlight, and processed `VALID` this cycle, and the 4.1.2 entry no
  longer claims to be source-only now that it was built and device-installed. This
  matters because the repo uses changelog entries as release-state evidence for
  future build/TestFlight decisions.

### Verified

- `tsc --noEmit`, `lint` (ast-grep), `verify:react-compiler`, `react-doctor`
  (100/100), full Jest suite, `verify:public-redaction`, and `verify:ios-pods` pass.
  `bun.lock` stays at lockfile v1 (CI-compatible). Built, signed (Apple
  Distribution), and uploaded to TestFlight; processed `VALID` for internal testers
  on `2026-06-22` with bilingual `What to Test` notes (`en-US`, `pt-BR`) — now the
  latest `VALID` TestFlight build, advancing from `4.1.1` (`68`). This carries the
  4.1.2 premium-feel work (keyboard drag-to-dismiss, calmer input spring, dead-code
  removal) to TestFlight, since 4.1.2 was only Development-signed onto a device.

## [4.1.2] - 2026-06-22

Build `68` -> `69`. Patch release: premium-feel audit follow-up and SDK
maintenance. Source-only — not yet built or uploaded. The last TestFlight build
is `4.1.1` (`68`), uploaded and processed `VALID`; `4.1.2` advances the build
number for version consistency.

### Added

- Interactive drag-to-dismiss keyboard on the chat message list
  (`src/components/MessageList.tsx`): iOS tracks the keyboard with the scroll
  gesture (`keyboardDismissMode="interactive"`); Android dismisses on drag.

### Fixed

- The chat loading placeholder (`src/components/SkeletonMessage.tsx`) now derives
  its shimmer/timestamp tints from a semantic `palette.isDark` signal instead of
  comparing `textPrimary` to a hard-coded `#FFFFFF`. The old hex comparison could
  silently pick the wrong tint under high-contrast palettes.

### Changed

- Aligned four Expo SDK 56 dependencies to the patch versions required by the
  installed SDK: `expo` `56.0.12`, `@expo/ui` `56.0.18`, `expo-build-properties`
  `56.0.19`, `expo-router` `56.2.11`. The `expo-doctor` version-match check now
  passes (18/20 -> 19/20; the remaining failure is a false positive — the local
  module's tracked `ios`/`android` dirs are misreported as gitignored).
- Exposed a semantic `isDark: boolean` on the iMessage palette
  (`src/ui/theme/imessagePalette.ts`) so consumers can make light/dark decisions
  without fragile hex string comparisons.
- Calmed the chat input auto-grow animation (`src/components/ChatInput.tsx`): the
  text field now uses the `stiff` (no-overshoot) spring preset instead of
  `bouncy`, so growing and collapsing no longer reads as toy-like. The
  Reduce-Motion path still snaps instantly.

### Removed

- Unused `errorShake` haptic helper (`src/utils/haptics.ts`) — uncancelable
  `setTimeout`-based dead code with no callers.
- Dead `GlassTabBar` component (~419 LOC, `src/components/glass/GlassTabBar.tsx`)
  plus its orphaned `GlassTabBarMetrics` token and barrel re-exports. The live app
  renders `NativeTabs`; this also deletes hard-coded hex that existed only in the
  unmounted component.

### Verified

- `tsc --noEmit`, `lint` (ast-grep), `verify:typed-routes`, `verify:react-compiler`,
  and `react-doctor` (100/100) all pass. Jest: 122 suites, 958 passed / 13 skipped.
  `dns-native`: 8 suites, 64 passed / 13 skipped. `bun install` kept `bun.lock` at
  lockfile v1 (CI-compatible); `pod install` re-synced `ios/Podfile.lock` for the
  bumped Expo pods (`verify:ios-pods` OK). The motion/keyboard changes are covered
  by the component unit suites (including the Reduce-Motion specs) and were
  subsequently built into a Development-signed binary that installed and launched
  cleanly on a physical iOS device (TestFlight upload not performed for this line).

## [4.1.1] - 2026-06-22

Build `67` -> `68`. Patch release: premium-feel and production-quality polish.
Built and uploaded to TestFlight this cycle and processed `VALID` for internal
testers — this is now the latest `VALID` TestFlight build, advancing from `4.1.0`
(`67`).

### Added

- Localized error boundary around the chat message list
  (`src/components/MessageListErrorFallback.tsx`). `ErrorBoundary` now accepts an
  optional `fallback` render-prop and `onError` callback; `Chat` wraps the list
  in a boundary keyed by chat id, so a render failure in one conversation shows a
  contained, retryable fallback (with `en-US` / `pt-BR` copy) instead of blanking
  the whole app via the root boundary, and never persists across thread switches.

### Fixed

- `LiquidGlassTextInput` focus / blur / error border now honors Reduce Motion —
  it snaps to the target color instead of animating, matching every other
  animated surface in the app (`src/components/ui/LiquidGlassTextInput.tsx`).

### Changed

- Tokenized hard-coded values with byte-identical rendered output: Android
  Liquid Glass fallback colors moved into the palette
  (`getAndroidGlassFallback`), and GlassTabBar height / item touch target / badge
  size moved into `GlassTabBarMetrics`.
- Renamed the deprecated React Doctor `failOn` config key to `blocking`
  (`doctor.config.json`), removing the per-run deprecation warning.

### Verified

- Full Jest suite: 121 suites / 955 passed / 13 skipped. `typecheck`, ast-grep
  `lint`, and React Doctor `100/100` green. Codex autoreview returned no
  actionable findings (patch correct). New specs:
  `errorBoundary.fallback.spec.tsx`, `liquidGlassTextInput.reduceMotion.spec.tsx`.

## [4.1.0] - 2026-06-22

Build `66` -> `67`. Minor release that promotes the New-Architecture DNS
transport repair to a tagged minor, and adds a native connection-leak fix, the
new adaptive app icon, and dependency security updates.

### Added

- Apple iOS 26+ adaptive launcher icon with light / dark / tinted appearance
  variants (iOS asset catalog: App-Icon-Dark / App-Icon-Tinted) and a refreshed
  Android adaptive foreground. Single-glyph terminal-in-a-chat-bubble mark, no
  text, identical silhouette across appearance modes per Apple's HIG.

### Fixed

- Native DNS TCP fallback leaked its `NWConnection` (and its retained
  `stateUpdateHandler`) on connect-ready / send / receive failure paths —
  teardown only ran after a successful receive. Cleanup now runs via `defer`
  at function entry, on every exit path
  (`modules/dns-native/ios/DNSResolver.swift`).

### Security

- Dependabot advisories resolved: `concurrent-ruby` -> `1.3.7`
  (`ios/Gemfile.lock`; 3 advisories incl. 1 high), `ws` -> `7.5.11` (high),
  `@babel/core` -> `7.29.7`, `js-yaml` 4.x -> `4.2.0` (dns-native lockfile).
- `faraday` remains on `1.10.x`: it is pinned to `~> 1.0` by the Ruby build
  tooling and the advisory's patch is in the `2.x` line; it is local
  build-only tooling (never shipped, no untrusted input), so it is tracked
  rather than force-upgraded through a breaking bump.

### Verified

- Real end-to-end DNS query returns an answer via the harness
  (`llm.pieter.com:53`, UDP). Full Jest suite 119 suites / 950 passed / 13
  skipped; lint, typecheck, react-compiler (107/107), dns-native (64) green.
- `4.0.32` build `66` shipped to internal TestFlight (`VALID`) prior to this
  minor; `4.1.0` build `67` is the staging build for this release.

## [4.0.32] - 2026-06-22

Build `65` -> `66`. Bug-fix beta shipped to internal TestFlight (`VALID`).
Repairs DNS transport on the New Architecture and an illegible Settings control.

### Fixed

- **DNS transport (iOS New Architecture).** All three client transports were
  failing client-side: the native `NWConnection` UDP/53 query timed out, the
  `react-native-udp` fallback reported the module was not loaded, and the
  `react-native-tcp-socket` fallback failed hostname resolution (`EAI_NONAME`).
  Hardened transport selection/guards and added a native
  TCP-over-`NWConnection` fallback so a working transport is reached
  (`src/services/dnsService.ts`, `modules/dns-native/ios/DNSResolver.swift`,
  `modules/dns-native/index.ts`).
- **Settings transport controls were illegible.** The "Test Selected
  Preference" button and the Native/UDP/TCP force pills rendered their labels
  in systemBlue on the systemBlue interactive fill (blue-on-blue). Switched to
  the white `bubbleTextOnBlue` token
  (`src/navigation/screens/GlassSettings.tsx`).

### Added

- Apple iOS 26+ adaptive launcher icon variants (light / dark / tinted) wired
  via `ios.icon`, plus a refreshed Android adaptive foreground. The new icon
  renders after the next native asset-catalog regeneration; build 66 still
  carries the prior icon.
- Regression and transport tests: `settings.transport-contrast.spec.ts`,
  `dnsService.iosNativeTransports.spec.ts`.

### Notes

- DNS fix is code-verified (lint + typecheck + unit/native suites green);
  on-device runtime validation is pending via this TestFlight build.

## [4.0.31] - 2026-06-13

Build `64` -> `65`. Security and CI hardening release. Resolves all open
Dependabot advisories, repairs the three failing CI jobs, aligns the Expo
SDK 56 packages, and reconciles the default branch with the 4.0.25-4.0.30
release prep that had only lived on the working branch.

### Security

- Resolved all 8 open Dependabot advisories:
  - `shell-quote` 1.8.3 -> 1.8.4 (GHSA-w7jw-789q-3m8p, critical) in the
    dns-native module lockfile.
  - `addressable` 2.8.8 -> 2.9.0 (GHSA-h27x-rffw-24p4) in `ios/Gemfile.lock`.
  - `activesupport` 7.2.3 -> 7.2.3.1 (GHSA-2j26-frm8-cmj9,
    GHSA-89vf-4333-qx8v, GHSA-cg4j-q9v8-6v38).
  - `aws-sdk-s3` 1.205.0 -> 1.225.1 (GHSA-2xgq-q749-89fq).
  - `faraday` 1.10.4 -> 1.10.5 (GHSA-33mh-2634-fwr2, SSRF).
  - `json` 2.16.0 -> 2.19.9 (GHSA-3m6g-2423-7cp3, format string injection).

### Fixed

- Android `assembleDebug` compile error: removed a redundant `executor`
  argument from three `supplyDnsAsync` call sites in both copies of
  `DNSResolver.java`. The wrapper takes a single `Supplier<T>` and binds
  the shared executor internally; the extra argument had failed `javac`
  since the wrapper was introduced.
- dns-native CI install: restored `modules/dns-native/package-lock.json`
  (CI runs `npm ci` there) and bumped its `typescript` to `~6.0.3` and
  `ts-jest` to `^29.4.9` so the `ignoreDeprecations "6.0"` tsconfig
  compiles under Node.
- `bun.lock` regenerated at `lockfileVersion 1` so the CI-pinned bun
  `1.3.9` can parse it (the dev machine's bun 1.4.0 emits v2).

### Changed

- Aligned 8 Expo SDK 56 packages to the expo-doctor expected patches
  (`expo` 56.0.11, `expo-router` 56.2.10, `expo-constants` 56.0.18,
  `expo-asset` 56.0.17, `expo-linking` 56.0.14, `expo-build-properties`
  56.0.18, `@expo/ui` 56.0.17, `@expo/metro-runtime` 56.0.15) and removed
  a stale `overrides["expo-constants"]` pin that had capped the tree.
- Removed stale `docs/GUIDELINES-REF` references from repo config
  (`.gitignore`, `knip.json`, `tsconfig.json`, doctor configs).
- Bumped version metadata to `4.0.31` build/code `65` with
  `bun run sync-versions`.

### Release status

- All four CI jobs (`dns-native`, `test`, `android`, `sbom`) green on
  `2026-06-13`; `bun run verify:expo-doctor` reports `20/20`.
- Uploaded to TestFlight on `2026-06-13`: build `65` processed as `VALID`
  and was distributed to the internal tester group, with `What to Test`
  notes set for `en-US` and `pt-BR`. `ITMS-90534` did **not** recur — the
  stable Xcode slot (`26.6`, build `17F109`) is GM-licensed, so App Store
  Connect accepted the binary. The earlier "beta seed" diagnosis was
  incorrect; the archive failures during the retry were self-inflicted by an
  invalid `DEVELOPER_DIR` override pointing at a non-existent toolchain, not
  by the toolchain in the stable slot. The proven lane uses the default
  `xcode-select` Xcode (no `DEVELOPER_DIR` override) and, under host
  overload, an incremental archive with limited concurrency (`-jobs 3`,
  `nice`) to avoid fork-storm `SIGKILL`s.

## [4.0.30] - 2026-06-10

Build `63` -> `64`. TestFlight staging release of the 4.0.29 review
hardening; no source changes beyond version metadata.

### Changed

- Bumped Expo, iOS, and Android version metadata to `4.0.30` build/code `64`
  with `bun run sync-versions` so the signed TestFlight archive is built from
  the verified post-review source state.

### Release status

- Signed App Store archive and IPA export succeeded for `4.0.30` build `64`.
- TestFlight upload committed, but App Store Connect processing rejected the
  binary with `ITMS-90534` (Invalid Toolchain): the machine's stable Xcode
  slot was updated to the `26.6` beta seed on `2026-06-02`, and the only
  other toolchain (Xcode 27 beta) cannot compile `expo-modules-jsi`. The
  upload will be retried from a GM toolchain (Xcode 26.5 reinstall or the
  26.6 GM when released); the next attempt should bump the build number.

## [4.0.29] - 2026-06-10

Build `62` -> `63`. Full security, architecture, and performance review of the
codebase with fixes applied across the DNS pipeline, native layer, storage,
and UI.

### Security

- Bumped `dnsjava` from 3.5.2 to 3.6.2 in both Android Gradle files
  (CVE-2024-25638, improper DNS response validation in the legacy fallback).
- Native server allowlist updates from JS are now subset-only on iOS and
  Android: `configureSanitizer` can narrow but never widen the compiled-in
  allowlist (hardens against a hijacked JS bundle).
- JS UDP fallback no longer fails the whole query on the first invalid
  datagram: the listener re-arms and keeps waiting for a valid, ID-matched
  response until timeout (anti-spoofing resilience).
- Inbound TXT responses are sanitized before persistence/rendering: C0/C1
  control characters and Unicode bidi override controls are stripped
  (display-spoofing defense for untrusted DNS servers).
- `toUint8Array` in the DNS wire decoder now respects typed-array view
  bounds (`byteOffset`/`byteLength`).
- Multipart TXT responses are capped at an explicit part limit instead of
  relying on a caught `RangeError` for absurd `n/N:` headers.
- Pinned the unmaintained fallback transports `react-native-udp` and
  `react-native-tcp-socket` to exact versions; forced `shell-quote >= 1.8.4`
  via overrides (GHSA-w7jw-789q-3m8p, critical).
- Enabled additional Clang security diagnostics in the Xcode project
  (`CLANG_ANALYZER_SECURITY_*`, `CLANG_WARN_IMPLICIT_FALLTHROUGH`,
  `GCC_TREAT_IMPLICIT_FUNCTION_DECLARATIONS_AS_ERRORS`).
- Replaced a personal device name in public docs with a neutral placeholder
  and extended `verify:public-redaction` with a device-name denylist rule.

### Performance

- Splash screen dismissal no longer waits for full DNS-log store decryption;
  log initialization happens off the critical startup path.
- Chat storage keeps a validated in-memory cache inside the serialized
  operation queue: message sends no longer re-read, re-decrypt, and
  re-validate the entire history for every mutation.
- Chat list rows no longer mount one hidden Modal action sheet each; a single
  shared action sheet serves the whole list.
- `MessageBubble` is memoized across the FlatList boundary (documented
  exception to the no-manual-memoization rule), eliminating markdown
  re-parses of all visible bubbles on every chat state update.
- `DNSLogService` skips log fan-out entirely when no listener is subscribed
  and caches compiled redaction regexes per query.
- ChatContext no longer recreates its value on unrelated settings changes
  (settings are read at call time via a ref), and the chat-title expression
  is computed once.
- Removed the manual `useMemo` in the root layout, the redundant rate-limit
  cleanup interval, per-render `Localization.getLocales()` calls, dead
  allocations in `Toast`, and eager allocation of 100 staggered-list animated
  values regardless of item count.
- Expensive `devLog` argument construction is now gated behind `__DEV__` at
  hot call sites so release builds skip it.

### Changed

- Consolidated the duplicated multipart TXT parser into a single
  implementation in `modules/dns-native`; `dnsService` delegates and wraps
  errors at the boundary.
- Extracted `validateDNSServer`/`normalizeDNSServerInput` into
  `src/services/dnsServerValidation.ts` so settings storage no longer pulls
  the full DNS transport stack (and its socket libraries) at module load.
- The default DNS server is derived from `getDefaultServer()` instead of
  being hardcoded in three places.
- Unified the duplicated `AccessibilityConfig` type into
  `settingsStorage.ts`; removed the TCP frame encoder duplication in
  `dnsWire.ts`.
- Bumped Expo, iOS, and Android version metadata to `4.0.29` build/code `63`
  with `bun run sync-versions`.

### Removed

- Dead `src/utils/dnsErrors.ts` (hardcoded pt-BR strings outside i18n) and
  its orphaned spec, the stale `__tests__/archive/` artifact, and the unused
  npm `package-lock.json` in `modules/dns-native`.

### Fixed

- Podfile now clamps every pod target to `IPHONEOS_DEPLOYMENT_TARGET >= 16.4`;
  newer Xcode toolchains reject the 9.0/12.4/13.4 values shipped by
  resource-bundle pod targets, which broke simulator Release builds.
- Cleared a local signing team identifier that had leaked into the Xcode
  project file (repo policy: `DEVELOPMENT_TEAM` stays empty for portability).
- Orphaned `doctor.config.json` exemptions for deleted components are now
  caught by a new policy spec that validates every listed path exists.

### Verified

- `npx react-doctor@latest --project chat-dns` reports `100 / 100`; the
  dns-native module reports `100 / 100`.
- React Compiler healthcheck compiles `107 / 107` components.
- Jest: `117` suites passed (`1` skipped), `941` tests passed (`13` skipped).
- dns-native workspace: `8` suites passed (`1` skipped), `65` tests passed.
- `bun run verify:expo-doctor` `20/20`; typecheck and lint clean;
  `gitleaks` no leaks; `bun audit` no vulnerabilities;
  `verify:public-redaction` clean.
- Simulator Release build succeeds with the stable Xcode toolchain
  (`DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer`); the Xcode 27
  beta toolchain cannot compile `expo-modules-jsi` yet.
- Compiled Release app verified on the iOS Simulator: clean launch and
  relaunch, storage corruption recovery, and a normal launch with Reduce
  Motion enabled (simctl screenshot evidence; Argent MCP simulator-server
  was unavailable this session — version mismatch fallback recorded).

## [4.0.28] - 2026-06-08

Build `61` -> `62`. TestFlight chat-error presentation repair and React Doctor
tooling drift cleanup.

### Fixed

- Replaced the oversized DNS failure toast shown in TestFlight with compact
  localized error copy, bounded toast layout, and a reachable retry action.
- Render failed assistant messages as concise localized text instead of showing
  raw DNS troubleshooting diagnostics in the chat bubble.
- Renamed root and native-module React Doctor configs to `doctor.config.json`
  so the current CLI reads the intended scoped rules.
- Removed React Doctor fail-level dependency churn in toast, onboarding, and
  text-input effects while keeping React Compiler conventions intact.

### Changed

- Bumped Expo, iOS, and Android version metadata to `4.0.28` build/code `62`
  with `bun run sync-versions --bump-build`.

### Verified

- `npx react-doctor@latest --project chat-dns` reports `100 / 100`.
- `cd modules/dns-native && npx react-doctor@latest --verbose` reports
  `100 / 100`.
- Targeted regression suites for toast, chat retry, message content,
  bottom-sheet accessibility, text input state sync, settings persistence, and
  message-list behavior passed.
- `cd modules/dns-native && bun run test` passed.

## [4.0.27] - 2026-06-08

Build `60` -> `61`. Expo SDK 56 patch alignment and TestFlight staging refresh
after the security review.

### Changed

- Bumped Expo, iOS, and Android version metadata to `4.0.27` build/code `61`
  with `bun run sync-versions --bump-build`.
- Aligned Expo SDK 56 patch packages and regenerated the Bun and CocoaPods lock
  state so Expo Doctor, JS dependencies, and native pods agree before the signed
  archive.
- Updated public release docs, App Store/TestFlight runbooks, security baseline,
  and implementation notes for the 4.0.27 TestFlight lane.

### Verified

- `bun run verify:all` passed, including public redaction, security, Expo
  Doctor `20/20`, SDK alignment, typed routes, typecheck, DNS resolver sync,
  iOS pods sync, React Compiler healthcheck, Android setup checks, lint, and
  Jest.
- `cd modules/dns-native && bun run test` passed.
- `asc doctor` passed.
- Xcode Debug simulator build passed after the pod refresh.
- Signed App Store archive/export and TestFlight upload/validation are the
  required distribution gates for this build. App Store version validation is a
  separate App Store-submission state check and remains not applicable until a
  matching App Store version record exists.

## [4.0.26] - 2026-06-05

Build `59` -> `60`. Release packaging and TestFlight staging pass for the
premium/react-doctor hardening line.

### Changed

- Bumped Expo, iOS, and Android version metadata to `4.0.26` build/code `60`
  with `bun run sync-versions --bump-build`.
- Updated public release docs, App Store/TestFlight runbooks, security baseline,
  and implementation notes to reflect the fresh verification and deployment
  evidence.
- Switched the AXe release E2E default simulator profile to iPhone 17 Pro Max
  after AXe 1.7.1 could not describe the visible UI on the plain iPhone 17
  simulator.

### Fixed

- Made the AXe E2E harness tolerate an allowed `xcrun simctl bootstatus`
  timeout instead of aborting before the app can be inspected on slower hosts.

### Verified

- `npx react-doctor@latest --project chat-dns` reports `100 / 100`.
- `bun run e2e:axe:release` passed 10 feature groups for `4.0.26` build `60`.
- `bun run verify:all` passed, including public redaction, security, Expo
  Doctor `20/20`, React Compiler `102/102`, lint, and Jest (`114` suites
  passed, `1` skipped; `919` tests passed, `13` skipped).
- `cd modules/dns-native && bun run test` passed (`7` suites passed, `1`
  skipped; `57` tests passed, `13` skipped).
- Xcode Debug simulator build, unsigned generic Release build, unsigned generic
  Release archive, signed App Store archive, and signed IPA export passed.
- TestFlight upload/processing passed for `4.0.26` build `60`; App Store
  Connect reported processing state `VALID`, and `asc validate testflight`
  reported `0` errors and `0` warnings.
- Direct physical-device install on the personal test device is blocked by local Xcode
  Development provisioning state: `No Accounts: Add a new account in Accounts
  settings` and no matching iOS App Development profile for
  `org.mvneves.dnschat`. TestFlight remains the verified staging path.

## [4.0.25] - 2026-06-05

Build `58` -> `59`. React Compiler cleanliness pass: drove `react-doctor` from
`93/100` to `100/100` by fixing the underlying code rather than blanket
suppression, with no intended behavior change.

### Changed

- Migrated every Reanimated shared-value access to the React Compiler-compatible
  `.get()`/`.set()` accessors across animated components and hooks.
- Replaced `finally` blocks the React Compiler cannot lower with
  `Promise.prototype.finally()` or a trailing cleanup statement, keeping the
  "cleanup always runs" guarantee on every exit path.
- Replaced "create once" `useRef(...).current` holders of animated values with
  `useState` initializers so they are safe to read during render.
- Removed manual `useCallback`/`useMemo` that the React Compiler now memoizes.
- Derived chat error toasts purely from state instead of mirroring them through
  an effect, and trimmed redundant synchronous load flags.
- Made `GlassSettings` import `DNSService` statically (the module is already
  eagerly loaded by the root providers, so the lazy import only blocked
  compilation).

### Fixed

- Chat-list corruption recovery now resets state and clears the loading flag
  even if the best-effort reload itself fails, instead of leaking an unhandled
  rejection.

## [4.0.24] - 2026-06-04

Build `57` -> `58`. Production-readiness hardening after the 4.0.23 App Store
submission.

### Fixed

- Made shared bottom-sheet content scrollable so long localized copy, small
  screens, web, and large text have a recovery path instead of clipping
  unreachable actions.
- Made onboarding progress and first-chat onboarding auto-scroll honor Reduce
  Motion.
- Moved DNS log redaction for active prompt/title values, composed DNS query
  names, and multipart TXT fragments into `DNSLogService` before entries reach
  memory or persistence.
- Kept chat error toasts visible until dismissal or retry and allowed error
  messages to wrap instead of truncating the only visible DNS failure details.
- Bounded font scaling only for fixed-size glyph controls and the message error
  badge while leaving normal message and toast text scalable.
- Restored WCAG AA contrast on the chat message error badge and all toast
  variants by drawing their label from a new `textOnChroma` palette token
  instead of low-contrast white-on-chroma or a hardcoded `#000000` literal.
- Capped Dynamic Type scaling on the bottom-sheet close glyph so the 32x32
  control cannot distort at the largest text sizes.
- Guaranteed DNS query-lifecycle cleanup: `queryLLM` now wraps its body in
  try/finally so a query whose setup throws after logging started is still
  finalized, dropping its raw prompt/title from the in-memory redaction map
  instead of retaining it indefinitely.
- Tightened the composed-DNS-query log redaction to RFC 1035 label bounds
  (no lookbehind, Hermes-safe) so it no longer over-redacts malformed domain
  fragments while still scrubbing well-formed queries.
- Cleared the active-query and sensitive-value maps symmetrically on log
  deletion so deleting any log can never strand in-memory state.

### Added

- Regression coverage for bottom-sheet scroll recovery, onboarding Reduce
  Motion behavior, DNS log boundary redaction, persistent/untruncated error
  toasts, and fixed-glyph font scaling.
- Regression coverage for the query-lifecycle cleanup guard, redaction-regex
  precision, error-badge contrast token, and close-glyph scaling cap.
- `textOnChroma` palette token and a documented lifecycle contract for the
  `sensitiveValuesByQueryId` redaction map.

### Documentation

- Added an "Apple Platforms (Swift / iOS 26)" section to `CLAUDE.md` and
  `AGENTS.md` pointing at Xcode's bundled iOS 26 documentation for native
  module / Liquid Glass work, since those APIs post-date the model cutoff.

### Verified

- `bun run typecheck`, `bun run lint`, `bun run test` (full Jest: 914 passed,
  13 skipped), `cd modules/dns-native && bun run test` (57 passed, 13 skipped),
  `bun run verify:react-compiler` (83/83 components), `gitleaks detect`
  (no leaks), and `bun run verify:public-redaction` all passed.
- A compiled Debug build of the working tree (Apple Development signing) was
  installed and launched successfully on a physical iOS device via `devicectl`,
  validating the startup Reduce Motion path on-device.

## [4.0.23] - 2026-06-04

Build `56` -> `57`. TestFlight and App Store submission refresh.

### Changed

- Bumped app metadata to version `4.0.23` build `57` across Expo, iOS, and
  Android via `bun run sync-versions --bump-build`.
- Renewed App Store screenshot sets for iPhone and iPad in `en-US` and `pt-BR`.
- Updated public release docs and implementation notes with sanitized
  TestFlight, App Store validation, and App Review submission evidence.

### Verified

- `bun run verify:all`, native DNS module tests, `gitleaks detect`,
  `bun audit`, and `asc doctor` passed for the 4.0.23 target.
- Signed App Store archive/export/upload processed to `VALID` in App Store
  Connect for build `57`.
- `asc validate testflight --strict` reported `0` errors and `0` warnings for
  build `57`.
- Pre-submit App Store validation reported `0` errors, `0` warnings, and `0`
  blocking findings; the App Store version is now submitted and
  `WAITING_FOR_REVIEW`.

## [4.0.22] - 2026-06-04

Build `55` -> `56`. Release-device metadata and documentation sync for the
4.0.21 production-readiness fixes.

### Changed

- Bumped app metadata to version `4.0.22` build `56` across Expo, iOS, and
  Android via `bun run sync-versions --bump-build`.
- Updated public release docs and implementation notes with sanitized evidence
  for the physical-device Release build/install/launch lane and TestFlight
  deployment.

### Verified

- `bun run verify:all`, native DNS module tests, `gitleaks detect`, `bun audit`,
  and `asc doctor` pass for the 4.0.22 target.
- A compiled iOS Release build installed on a physical device, reported
  `4.0.22` bundle version `56`, and launched successfully via `devicectl`.
- Signed App Store archive/export/upload processed to `VALID` in App Store
  Connect; `asc validate testflight --strict` reported `0` errors and `0`
  warnings for build `56`.

## [4.0.21] - 2026-06-03

Build `54` -> `55`. Production-readiness review pass after the 4.0.20
reduce-motion hotfix.

### Fixed

- Restored OS Reduce Motion support without reintroducing the 4.0.19 startup
  false-to-true animation transition: the provider now resolves the initial OS
  value before rendering children and subscribes to later
  `reduceMotionChanged` updates.
- Kept haptics independent from Reduce Motion per the repo interaction
  contract: reduced motion ends animations, while haptics still fire when the
  user enables them and hardware supports them.
- Applied the in-app font-size accessibility setting to shared typography
  styles instead of leaving the setting disconnected.
- Localized relative timestamps in the chat list and profile screens through
  the selected app locale.
- Exposed markdown links inside assistant bubbles to screen readers instead of
  letting the parent bubble swallow interactive link semantics.
- Added web dialog semantics and a keyboard focus trap to the shared bottom
  sheet, including Escape-to-close and focus restoration.
- Made the native DNS sanitizer fail closed when native sanitizer configuration
  fails, instead of falling through to unsanitized native DNS calls.
- Stopped automatic DNS fallback from trying the known-offline `ch.at` service;
  the server remains allowlisted for explicit user selection.

### Changed

- Default DNS harness checks now target `llm.pieter.com`, matching the app
  default and avoiding accidental dependence on the offline `ch.at` endpoint.
- Bottom sheet text/action colors now come from the shared iMessage palette so
  dark mode and high-contrast state apply consistently.
- Reduced screen-reader noise in chat input character-limit announcements,
  marked decorative tab/log-status icons as hidden, and improved loading/live
  region announcements.

### Added

- Regression coverage for OS Reduce Motion startup behavior, dynamic type,
  locale mapping, bottom-sheet accessibility/palette policy, markdown link
  exposure, native sanitizer fail-closed behavior, DNS fallback policy, and
  local DNS harness defaults.

## [4.0.20] - 2026-06-02

Build `53` -> `54`. Hotfix for a crash introduced in `4.0.19`.

### Fixed

- **Crash on launch for users with iOS Reduce Motion enabled** ("Maximum update
  depth exceeded"). `4.0.19` derived `isReduceMotionEnabled` from an async
  `AccessibilityInfo` probe that flips `false -> true` after mount; that runtime
  transition re-triggered motion-transition effects across animated screens and
  drove an infinite render loop. Reduce motion is now a stable, in-app preference
  for the whole session.

### Changed

- `AccessibilityContext` no longer mirrors `settings.accessibility` into local
  state via an effect (an update-loop hazard); `config` is now derived directly
  from settings as the single source of truth, and `updateConfig` persists
  through settings.
- Added a behavioral render test (`accessibility.reduceMotion.behavior.spec.tsx`)
  that mounts the provider and fails if the async OS-driven flip or the
  `reduceMotionChanged` subscription is reintroduced. (The previous reduce-motion
  "tests" only string-matched source and could not catch the regression.)

### Known limitation

- The app no longer auto-adopts the OS Reduce Motion setting; users enable reduced
  motion via in-app Accessibility settings. Safe OS auto-detection (without a
  post-mount transition) is deferred pending on-device/simulator verification.

## [4.0.19] - 2026-06-01

Build `52` -> `53`. First distributed build carrying the React Doctor `100/100`
dead-code cleanup and the reduce-motion / retry UX fixes; it also rolls up the
previously-undistributed build `52` changes below.

### Added

- Chat failed-send errors now surface a non-blocking error toast with a localized
  **Retry** action that resends the last failed user prompt, replacing the blocking
  `Alert.alert` dialog.

### Fixed

- `Toast` snaps to its end state and skips spring/timing animations when reduce motion
  is enabled (haptics still fire), and now honors the OS-level reduce-motion setting via
  `AccessibilityInfo` in addition to the in-app accessibility toggle.
- `SkeletonMessage` now adopts the responsive `useResponsiveLayout().messageMaxWidth`
  (phone `75%`, tablet `60%`, desktop `560`) instead of a hardcoded `maxWidth: "75%"`.
  Previously the loading placeholder was wider than the `MessageBubble` that replaced
  it on tablet/desktop, causing a visible layout shift when a response arrived. Now
  matches the documented chat-content width rule and `MessageBubble`'s pattern. Build
  `51` -> `52`.

### Changed

- Corrected the `react-doctor.config.json` ignore overrides to use the current
  `deslop/*` rule namespace (root + `modules/dns-native`). The overrides previously
  targeted obsolete `react-doctor/*` / bare ids that no longer matched react-doctor
  v0.2.6 output, so no dead-code ignore applied; `chat-dns` now scores `100/100`
  with no detection rule disabled globally. Pruned the matching `knip.json` entries.
- Aligned five Expo SDK packages to the versions required by the installed SDK so
  `expo-doctor` returns `20/20`: `expo` `56.0.6`->`56.0.8`, `expo-router`
  `56.2.7`->`56.2.8`, `expo-linking` `56.0.12`->`56.0.13`, `expo-build-properties`
  `56.0.15`->`56.0.16`, `@expo/ui` `56.0.14`->`56.0.15`. Installed with a per-command
  `--minimum-release-age=0` override for only these packages (global Bun supply-chain
  policy unchanged).

### Removed

- Deleted 9 unreferenced dead-code files (verified zero repo-wide imports):
  `ChatListItem`, `InfoIcon`, `icons/LogsIcon`, `icons/SettingsIcon`,
  `ui/LiquidGlassButton`, `ui/LiquidGlassCard`, the unwired `navigation/screens/Home`
  screen, and the unused `onboarding/index` and `ui/hooks/index` barrels. Net `-715`
  lines; source file count `262` -> `253`.
- Dropped the obsolete `expo-modules-autolinking@56.0.13` Bun patch. `expo@56.0.8`
  pulls `expo-modules-autolinking@56.0.14`, which ships the Swift macro-plugin
  resolution fix upstream, so the local patch was no longer applied or needed.
- Removed the unused `@react-native-async-storage/async-storage` dependency from the
  `@dnschat/dns-native` workspace `package.json` (not imported anywhere in the module).

## [4.0.18] - 2026-05-28

### Added

- User-facing theme picker in Settings (System / Light / Dark). Selection is
  persisted alongside other preferences and applied globally via
  `Appearance.setColorScheme` so palette, navigation, and system controls all
  observe the override.
- `useResponsiveLayout` hook driving message-bubble max-width and web tab icon
  size so iPad/landscape and large desktop windows no longer leave chat bubbles
  stretched or icons disproportionately small.
- Accessibility-grouped `accessibilityRole="summary"` containers on onboarding
  Feature cards and the Ready card so screen readers announce each item once
  with full context instead of per-text-node.

### Changed

- Removed hard-coded hex colours from `ErrorBoundary`, `SkeletonMessage`,
  `Toast`, and the web `NativeMenu` fallback. All four now resolve colours
  through `useImessagePalette()` so dark mode and high-contrast preferences
  apply consistently.
- `useImessagePalette`, `useMotionReduction`, `useScreenReader`, `useFontSize`,
  and `useHighContrast` now fall back to safe defaults when no
  `AccessibilityProvider` is mounted (kept the explicit-throw contract only on
  the top-level `useAccessibility` hook).
- Honoured the reduce-motion preference on `ChatInput` send-button press,
  height resets, opacity transitions, `LiquidGlassButton` press scale, and
  `GlassBottomSheet` enter/exit timings.
- Onboarding NetworkSetup loading and recommendation panels now announce via
  `accessibilityLiveRegion` so the screen reader hears completion without
  re-focus.
- Settings transport test/force buttons now size to the platform minimum touch
  target via `getMinimumTouchTarget()` (44pt iOS / 48dp Android) instead of a
  hardcoded 44, matching `ChatInput`/`Chat`/`LiquidGlassButton`.

### Fixed

- Corrupted chat storage with a `null` or non-primitive `createdAt`/`updatedAt`/
  `timestamp` is now rejected as `StorageCorruptionError` instead of being
  silently coerced to the 1970 epoch by `new Date(null)` (which would reorder
  the chat list). Date reviver validates value type before constructing `Date`.
- Web preview now emits a one-time runtime warning when the encryption key is
  persisted to browser storage, making explicit that web storage is not a secure
  at-rest boundary (already documented in `SECURITY.md` / `docs/data-inventory.md`;
  native builds continue to use SecureStore).

### Migration

- Settings schema bumped to `SETTINGS_VERSION = 5` with a new
  `themePreference: 'system' | 'light' | 'dark'` field (default `system`).
  Migrations from v1–v4 backfill the field and preserve existing values.

### Verified

- `bun run typecheck` passes.
- Focused regression sets pass: i18n parity, settings migration, onboarding
  accessibility, ChatInput behavior, and native menu fallback.
- Post-review hardening (build 51): `bun run verify:all` passes (871 tests,
  13 skipped), `modules/dns-native` tests pass (56), `gitleaks` reports no
  leaks, and an independent code review found no critical/high/medium issues.
- TestFlight: signed archive and IPA export succeeded; `asc publish testflight`
  processed build 51 to `VALID`; `asc validate testflight --strict` reports
  0 errors / 0 warnings with bilingual "What to Test" notes. App Store version
  validation is not applicable (no 4.0.18 App Store version record exists).

## [4.0.17] - 2026-05-28

### Changed

- Removed `expo-dev-client` from the release dependency graph and refreshed the
  iOS pod/project references so TestFlight builds no longer carry Expo dev
  launcher/menu resources.
- Rolled `GlassBottomSheet` back to the React Native modal implementation and
  removed the hidden native bottom-sheet adapter surface implicated by the
  build 47 startup-crash investigation.
- Updated Settings, onboarding, and web chat layout copy/spacing to reduce
  overclaiming, expose selected language state, keep desktop chat/form width
  readable, and avoid dark-mode diagnostic text contrast failures.

### Fixed

- Made the root error boundary provider-independent so startup/render failures
  below `I18nProvider` can show a recovery UI instead of throwing again.
- Kept DNS query success independent from DNS-log persistence failures while
  preserving user-visible failure reporting for explicit log deletion.
- Cleared corrupted chat/log backup payloads when users clear local data, and
  made log deletion mutate in-memory state only after storage deletion succeeds.
- Hardened Android legacy DNS fallback parsing so accepted TXT records must
  match the requested owner name and IN class.
- Replaced missing chat deep links with an explicit "conversation not found"
  state instead of silently creating a blank conversation.

### Verified

- Focused regression set passed: `10` Jest suites and `102` tests.
- `bun run typecheck` passed after the startup-crash and persistence fixes.

## [4.0.16] - 2026-05-27

### Added

- Added regression coverage for Markdown link routing, DNS TXT answer owner/class
  validation, sanitized multipart conflict errors, onboarding transport copy, and
  accessibility actions on message/chat/log/settings surfaces.
- Added selective Expo UI adapter coverage for native menu and bottom-sheet
  fallbacks, including stricter Jest mocks for native UI surfaces.
- Added React Doctor configuration for the app and native module workspaces so
  `npx react-doctor@latest` reports a clean 100/100 score for both projects.

### Changed

- Extended the DNS resolver sync gate to cover the tracked iOS prebuild resolver
  copy as well as Android.
- Updated onboarding copy so DNS is described as observable infrastructure and
  the TypeScript transport chain is limited to Native, UDP, and TCP.
- Migrated supported action menus and bottom sheets through local Expo UI
  adapter boundaries while keeping web and test fallbacks explicit.
- Bumped app metadata to `4.0.16` build `47` across Expo, iOS, and Android via
  `sync-versions`.

### Fixed

- Routed Markdown links from assistant DNS responses through the shared external
  URL allowlist instead of the markdown library's raw opener.
- Hardened JS and iOS TXT parsing so accepted answers must match the requested
  owner name and IN class.
- Removed TXT payload fragments from multipart conflict errors before they can
  reach encrypted DNS logs.
- Fixed onboarding's DNS demo so it probes each displayed transport directly
  instead of reporting fallback success as Native DNS success.
- Added explicit assistive-technology actions and labels for Settings switches,
  message copy/share, chat open/share/delete, and DNS log summaries.
- Fixed React Doctor error-level findings covering Reanimated hook creation,
  accessibility listener cleanup, and chat input animated layout warnings.

### Verified

- `npx react-doctor@latest` reports `100 / 100` for both `chat-dns` and
  `@dnschat/dns-native`.
- `bun run typecheck`, `bun run test`, and native DNS module tests pass before
  the TestFlight release lane.

## [4.0.15] - 2026-05-24

### Added

- Added focused regression coverage for the shared glass form scroll contract so
  the chat list cannot regress into a non-scrollable content container.
- Added privacy and release-policy tests covering encrypted key fallback
  handling, DNS log redaction, dependency override expectations, web runtime
  boundaries, bottom-sheet accessibility, and visual design guardrails.

### Changed

- Consolidated DNS packet encoding, TCP framing, response validation, and TXT
  extraction behind a dedicated wire-format module so transport orchestration
  stays smaller without changing DNS behavior.
- Aligned the Expo SDK 56 patch package set and regenerated CocoaPods after
  `expo-doctor` reported package-version drift.
- Pinned the React Compiler healthcheck as a dev dependency so the verification
  script runs from a local binary instead of transient `bunx` resolution.
- Bumped app metadata to `4.0.15` build `45` across Expo, iOS, and Android via
  `sync-versions`.

### Fixed

- Fixed the main chat list on iOS so long conversation history scrolls normally
  above the floating native tab bar.
- Hardened encrypted storage key handling, DNS resolver logging, Liquid Glass
  form controls, skeleton surfaces, toast/error states, and bilingual user-facing
  copy without changing DNS protocol behavior.

### Verified

- `bun run verify:all`, native DNS module tests, `gitleaks detect`,
  `bun audit`, and `asc doctor` passed before the TestFlight release lane.
- Signed App Store archive/export, App Store Connect TestFlight upload, and
  `asc validate testflight` passed for build `45`; App Store version validation
  is not applicable until a matching App Store version record exists.

## [4.0.14] - 2026-05-22

### Changed

- Upgraded the app baseline to Expo SDK `56.0.3`, React Native `0.85.3`,
  React `19.2.3`, and TypeScript `6.0.3`.
- Raised the iOS deployment baseline to `16.4` and regenerated CocoaPods for
  the SDK 56 native module graph.
- Migrated app navigation theme imports to Expo Router SDK 56 entry points and
  removed unused direct React Navigation packages.
- Bumped app metadata to `4.0.14` build `44` across Expo, iOS, and Android via
  `sync-versions`.

### Fixed

- Replaced the removed React Native `StyleSheet.absoluteFillObject` usage in
  the glass bottom-sheet backdrop.

### Verified

- Lint (`ast-grep`), `verify:ios-pods`, and the full Jest suite (816 passed /
  13 skipped, 95 of 96 suites) passed against the SDK 56 baseline.
- Debug + Release iOS device builds compiled and installed on a physical
  iPhone 17 Pro Max via `xcrun devicectl`; the Release build is Apple
  Development signed (team-only) and launched on-device.
- Signed App Store archive, IPA export, and TestFlight upload are intentionally
  not part of this entry — those gates were not run for `4.0.14` build `44`.

## [4.0.13] - 2026-05-17

### Added

- Added Clawpatch-driven regression coverage for chat input behavior, message
  list auto-scroll/footer inset behavior, screen safe-area layout, staggered-list
  API shape, haptics configuration, i18n parity, route gates, native DNS port
  validation, and release-script policies.
- Added an app TypeScript `typecheck` script to the release verification gate.

### Fixed

- Hardened native DNS resolvers by validating TXT answer owner/class, rejecting
  invalid ports, avoiding prompt-derived native logs, and failing closed when
  resolver executors are saturated.
- Hardened release scripts for Android 16KB checks, version/build validation,
  ADB reverse serial handling, DNS harness transport parsing, and AXe success
  screenshot capture.
- Fixed cold chat deep-link hydration, chat deletion races, plaintext migration
  overwrite risk, DNS log subscription timing, Secure RNG bootstrap failure
  handling, haptics availability retries, and visible DNS log redaction.
- Fixed bilingual user-facing copy gaps across chat list, share, logs, skeletons,
  error states, profile clear-all, onboarding progress/navigation, and toast
  dismissal accessibility.
- Fixed UI edge cases in GlassForm navigation, bottom-sheet drag reset, tab-bar
  safe-area/accessibility semantics, text-input focus state, glass card styling,
  async button press containment, empty-state accessibility, and loading states.

### Security

- Disabled Android application backup for local encrypted-history storage while
  keeping SecureStore key material excluded from backup/device-transfer rules.
- Removed debug-optimized Android overlay/cleartext overrides and JitPack
  dependency resolution from the native DNS module.

### Changed

- Bumped app metadata to `4.0.13` build `43` across Expo, iOS, and Android via
  `sync-versions`.
- Shipped `4.0.13` build `43` through signed iOS archive/export and TestFlight
  processing, with TestFlight and App Store version validations returning no
  errors or warnings.
- Updated release docs, App Store/TestFlight notes, and verification baseline
  for the Clawpatch hardening release.

## [4.0.12] - 2026-05-15

### Fixed

- Fixed native navigation chrome theme alignment so chat detail toolbar icons,
  titles, and header surfaces resolve from the app palette in light and dark
  modes instead of falling back to mismatched React Navigation defaults.
- Fixed chat detail auto-scroll after keyboard/input inset changes so the final
  message stays visible above the composer.

### Security

- Hardened external link handling by routing app-opened URLs through a shared
  `https:` / `mailto:` allowlist with failure handling instead of direct native
  opener calls.

### Changed

- Bumped app metadata to `4.0.12` build `42` across Expo, iOS, and Android via
  `sync-versions`.
- Updated release docs, App Store/TestFlight notes, and verification baseline
  for the dark-mode navigation release.

## [4.0.11] - 2026-05-15

### Changed

- Bumped app metadata to `4.0.11` build `40` across Expo, iOS, and Android via
  `sync-versions`.
- Updated release docs, App Store/TestFlight notes, and agent guidance for the
  Expo Router route-resolution release.

### Fixed

- Fixed dynamic chat routes so the navigation title, share action, and delete
  action resolve from the route `threadId` instead of a stale `currentChat`.
- Removed duplicate chat-list route ownership so chat rows navigate through the
  existing route handler without nesting an extra `Link` around the pressable
  item.

## [4.0.10] - 2026-05-15

### Added

- Added a repeatable AXe simulator E2E loop with a source-backed feature
  manifest, human coverage checklist, package scripts, and failure artifacts
  for screenshots, accessibility dumps, and simulator diagnostics.
- Added AXe/Jest coverage for 10 declared feature groups: onboarding, chat
  list, chat thread, DNS transport settings smoke, settings, DNS logs, About,
  profile, not-found fallback, and localization/accessibility context.

### Changed

- Bumped app metadata to `4.0.10` build `39` across Expo, iOS, and Android via
  `sync-versions`.
- Updated release docs, App Store/TestFlight notes, and agent guidance for the
  AXe-verified release workflow.
- Improved chat/onboarding/settings/logs/About/profile/not-found surfaces with
  stable accessibility identifiers and AXe-visible controls for runtime E2E
  validation.
- Made `verify:expo-doctor` preload Ruby `logger` so local CocoaPods `1.16.2`
  is detected reliably by Expo Doctor on this machine.
- Aligned `expo-dev-client` to `55.0.34` with the Expo SDK 55 Doctor baseline
  and refreshed iOS pods.

### Fixed

- Fixed AXe harness handling for delayed iOS deep-link confirmation prompts by
  waiting through the full prompt window and tapping the actual `Button`
  element.
- Fixed AXe route assertions that targeted non-accessible root containers by
  asserting visible labels and child controls instead.

## [4.0.9] - 2026-05-14

### Fixed

- Light/dark mode mismatch on the chat thread navigation header. The root
  `<Stack>` in `app/_layout.tsx` now sets theme-aware `headerStyle`,
  `headerTintColor`, `headerTitleStyle`, `headerShadowVisible: false`, and
  `contentStyle` driven by `useImessagePalette()`. The chat header (back
  arrow, title, three-dot toolbar) now matches the screen body in both modes
  instead of rendering on a white background while the chat content is dark.
- Hardcoded color leaks across screens migrated onto the existing palette
  tokens: Home / Logs DNS-status indicator (`#34C759` → `palette.success`),
  Logs status text and active card surface, Home chat badge surface, and
  GlassSettings option cards (DNS picker, destructive surface, about card)
  now resolve correctly in both light and dark themes. The DNSLogViewer
  badge text now uses `palette.bubbleTextOnBlue` instead of a hardcoded
  `#fff`.

### Changed

- Added a reusable public-release redaction policy, local verification script,
  CI workflow, PR checklist, and docs guidance so release evidence stays split
  between placeholder-based public runbooks and private operator notes.
- Documented the completed DNSChat `4.0.8` TestFlight release evidence across
  README, install, security, App Store, TestFlight, and agent guidance docs:
  physical-device compiled install, signed archive/export, TestFlight
  validation, App Store version attachment, and public-doc redaction rules for
  local release identifiers.

## [4.0.8] - 2026-05-14

### Changed

- Documented the latest iOS CLI release smoke across README, install,
  TestFlight, App Store Connect, and agent guidance: Xcode `26.5` Debug simulator
  build passes, generic iOS Release build/archive pass unsigned, `asc doctor`
  passes local checks, and TestFlight release notes are prepared for build `36`.
- Documented current verification and release expectations across README,
  install, architecture, Android, App Store, and agent guidance surfaces.
- Revised App Store marketing and ASO copy to avoid implying that DNS prompt
  transport is private, end-to-end encrypted, or serverless.
- Clarified product privacy language across docs and screenshot-mode fixtures:
  local history is encrypted at rest, but DNS prompts travel over observable DNS
  infrastructure and must not be described as private or end-to-end encrypted.
- Hardened onboarding, settings, and chat state transitions to fail closed on persistence errors, keep thread selection stable after send failures, and apply onboarding network recommendations atomically.
- Localized onboarding accessibility labels and hints across navigation, DNS demo, first-chat, network setup, GitHub CTA, and the chat-list compose toolbar button.
- Updated the DNS protocol spec to match the shipped resolver behavior and response-validation contract.
- Aligned Expo SDK 55 patch packages with the current Expo Doctor baseline:
  Expo `55.0.24`, Expo Dev Client `55.0.33`, SecureStore `55.0.14`,
  Crypto `55.0.15`, Localization `55.0.14`, Splash Screen `55.0.21`,
  Build Properties `55.0.14`, and System UI `55.0.18`.
- Added an explicit 2026 review plan comparing DNSChat against the current
  Evan Bacon `chat-template`, Expo SDK 55 docs, React Native 0.83 security
  guidance, and the app's DNS privacy contract.
- Pinned the React Compiler healthcheck script to Bun execution so the full
  verification gate avoids Node 26 CommonJS/ESM runner failures.

### Added

- Added Android SecureStore backup/data-extraction policy tests and XML rules so
  encrypted key material is excluded from cloud backup and device transfer.
- Added `firebase-debug.log` patterns to `.gitignore` to keep local debug
  artifacts out of the repo.
- Added repository policy tests that block misleading DNS privacy/encryption
  claims and tracked Gradle cache folders.

### Removed

- Removed historical execution plans and completed engineering specs:
  `docs/plans/` directory (23 EXECPLANs from Jan 2026, all completed),
  `docs/architecture/EXPO-ROUTER-INTEGRATION.md` and
  `docs/architecture/ENGINEERING-EXEC-SPEC-BEST-PRACTICES-ALIGNMENT.md`
  (both marked Status: Implemented), and `docs/engineering-exec-spec.md` /
  `docs/engineering-todo.md` (Jan 6 work logs with all phases complete).
- Removed version-pinned App Store materials superseded by 4.0.x: all
  `docs/App_store/Apple_App_Store/*_v3.0.x*.md` and the entire
  `docs/App_store/Google_Play_Store/` directory (replaced by current
  `docs/ANDROID_GOOGLE_PLAY_STORE.md`).
- Removed root-level transient artifacts: `INSTALL.md` (pointer duplicate of
  `docs/INSTALL.md`), `progress.md`, `test_plan.md`, `audit_report.md` (Dec
  2025 v3.4.0 audit), `firebase-debug.log`, and `remediation_checklist.json`.

### Fixed

- Fixed the onboarding GitHub link to point at the public repository
  repository.
- Removed false screenshot-mode examples that claimed DNS TXT queries provide
  end-to-end encryption or make interception impossible.
- Removed tracked Android `.gradle` cache artifacts from the repository index.
- Updated dependency overrides and native-module dev tooling so `bun audit` and
  `npm audit` in `modules/dns-native` report no vulnerabilities.
- Fixed stale `ch.at` references in `docs/technical/DNS-PROTOCOL-SPEC.md`,
  `docs/technical/SPECIFICATION.md`, and `modules/dns-native/README.md` so the
  default zone, settings-migration target, and example queries all reflect the
  current `llm.pieter.com` default.
- Corrected the documented Android DoH fallback condition in
  `docs/technical/SPECIFICATION.md` and `modules/dns-native/README.md` to match
  the shipped behavior (DoH is only used when the selected resolver is
  Cloudflare `1.1.1.1`).
- Fixed broken cross-references in `CLAUDE.md` (`Thread.tsx` → `app/chat/[threadId].tsx`)
  and added Expo Router bootstrap, React Compiler, typed-routes, babel-plugin-order,
  and version-sync sections.
- Rewrote `docs/README.md` as a clean index without dead links to deleted plans
  and architecture docs.
- Removed stale Android release permissions for legacy storage and overlay windows.
- Declared iOS non-exempt encryption status in Expo config and native Info.plist.
- Fixed strict TypeScript/runtime defects in stack options, onboarding
  translations, markdown/skeleton optional styles, glass form props, chat
  clearing, Home navigation actions, screen entrance/list animation typing, and
  DNS harness buffer handling.
- Serialized DNS log persistence so concurrent query completion/settings events/deletes cannot overwrite each other on disk, and fixed final-method / retry attribution in DNS logs.
- Tightened JS UDP/TCP DNS response validation to enforce ID, QR/opcode/TC, RCODE, single TXT question matching, and source metadata checks for IPv4 resolvers.
- Rejected inconsistent multipart TXT totals in `parseTXTResponse()` to match native parser behavior.
- Restored public-repo portability by clearing committed iOS `DEVELOPMENT_TEAM`, which unblocks `repo.noCredentials`, `sync-versions`, and the full verification gate.
- Restricted Android native Cloudflare DoH fallback to the actual Cloudflare resolver (`1.1.1.1`) and reclassified `<12`-byte DNS packets as malformed responses instead of empty answers.
- Migrated legacy plaintext chat/log payloads to encrypted storage on read and
  encrypted corrupted plaintext backup payloads before writing recovery copies.
- Redacted prompt-derived chat titles, DNS labels, query names, and responses
  from persisted DNS logs.
- Kept local Expo module native sources explicitly trackable in `.gitignore`
  so Expo Doctor does not misclassify the owned `modules/dns-native` sources.

## [4.0.7] - 2026-03-03

### Added

- **NativeTabs**: Adopted Expo Router v5.5 `NativeTabs` API with SF Symbols (iOS) and Material Symbols (Android), replacing JS tabs with PNG icons on native platforms. Web fallback via `_layout.web.tsx` platform extension.
- **Color API**: New `platformColors.ts` with system color mappings via `expo-router` Color API. Added `useNativeColors()` hook for native `ColorValue` in style props. Colors auto-adapt to light/dark mode and Android 12+ dynamic colors.
- **Stack declarative headers**: Migrated to inline `Stack.Screen.Title` in chat, settings, and not-found screens for co-located header declarations.
- **Stack.Toolbar (iOS)**: Native iOS toolbar actions — share/clear menu in chat thread, new-chat button in chat list, close button in settings modal. Renders nothing on Android/Web.
- **Zoom transitions (iOS 18+)**: `Link.AppleZoom` on chat list items with `Link.AppleZoomTarget` on chat screen for native zoom animation. Graceful push fallback on older platforms.
- **Toolbar translations**: Added `navigation.toolbar` i18n keys (newChat, share, clearChat, dnsInfo) in en-US and pt-BR.
- `createAndNavigateToChat` helper exposed from `ChatContext` for toolbar integration.

### Fixed

- Fixed NativeTabs import path for expo-router v55.0.2 (`unstable-native-tabs` instead of `native-tabs`), resolving iOS bundling failure.
- Fixed "(tabs)" leaking into iOS back button title by setting explicit `headerBackTitle` on chat route.
- Removed opaque blue background from About screen header card — let LiquidGlassWrapper handle tinting instead of doubling `palette.surface` over glass.

## [4.0.6] - 2026-02-26

### Changed

- Bumped app version metadata to `4.0.6` (build `34`) across `package.json`, `app.json`, iOS project settings, Android Gradle config, and release docs.
- Squashed release work into one consolidated changelog entry for this patch line.
- Expanded verification gates in CI and local workflows: Expo Doctor, SDK alignment, typed routes, DNS resolver sync, React Compiler health, and Android 16KB alignment.

### Fixed

- Fixed iOS `Bundle React Native code and images` failures caused by Xcode script sandboxing by disabling user script sandboxing for the app target.
- Hardened SDK alignment checks to detect drift between declared deps, lockfile resolution, and installed `node_modules` versions.
- Switched iOS `Info.plist` version keys to build settings (`$(MARKETING_VERSION)`, `$(CURRENT_PROJECT_VERSION)`) to prevent future version drift.

## [4.0.5] - 2026-02-26

### Changed

- Bumped app version metadata to `4.0.5` (build `33`) across `package.json`, `app.json`, iOS project settings, and Android Gradle config.
- Merged Expo SDK 55 migration into `main` with dependency and native-project alignment.
- Upgraded stack to Expo `55.0.0`, React `19.2.0`, and React Native `0.83.2`.
- Removed obsolete SDK54 `patch-package` patches after validating SDK55 compatibility.
- Updated typed routes verification to support Expo Router 55+ generation paths.
- Updated README and docs metadata to reflect the shipped SDK55 stack.

### Fixed

- About and Settings now display runtime app version/build from Expo-native metadata (with safe fallback) instead of relying on a static package version import.
- Fixed iOS runtime startup issue caused by StrictMode (`findHostInstance_DEPRECATED`) by removing StrictMode at root layout.
- Fixed tab chat list runtime navigation error by removing focus-hook dependency that relied on missing navigation context during startup.

## [4.0.2] - 2026-01-07

### Fixed

- **CRITICAL**: Fixed data race on static `allowedServers` variable using `@MainActor` isolation
- **CRITICAL**: Fixed Unicode sanitization mismatch (Swift `.isDiacritic` vs JS `\p{M}`) by using `generalCategory` for combining marks
- Fixed missing `@available(iOS 16.0, *)` annotations on `createQueryTask` and `withTimeout` functions
- Fixed force unwrap in `withTimeout` with safe `guard let` pattern
- Fixed `CancellationError` not mapped to `DNSError.cancelled` for consistent error handling
- Added defensive iOS 16+ guard in `queryTXT` to prevent runtime crashes on older iOS versions
- Added `.waiting(let error)` handling in NWConnection state handler for early network unreachable detection
- Replaced deprecated `Task.sleep(nanoseconds:)` with `Task.sleep(for:)` API
- Added `Task.checkCancellation()` in retry loop for faster cancellation response
- Added comprehensive doc comments on concurrency-sensitive code paths
- **CRITICAL**: Fixed NWConnection resource leak on timeout/cancellation using `withTaskCancellationHandler`
- Fixed potential main thread blocking by marking `performUDPQuery` as `nonisolated` for Swift 6.2+ compatibility
- Fixed `cleanup()` to use proper `@MainActor` isolation instead of fire-and-forget Task
- Fixed `RNDNSModule.invalidate()` to dispatch to MainActor for cleanup
- Replaced global queue with dedicated serial queue for NWConnection callbacks

### Changed

- Enabled Android edge-to-edge and predictive back gesture support via Expo config.
- Set explicit Android build properties (compile/target SDK 35, NDK r28) and aligned native module fallbacks.
- Aligned Android build properties to SDK 36 in Expo config and native module fallbacks.
- Standardized Android dnsjava dependency version across app and native module.
- Updated `sync-versions` script parsing to handle Gradle assignment syntax.
- Docs: added guidelines compliance + code review exec spec.
- Docs: added data inventory/model registry and updated engineering exec tracking.
- Removed manual memoization in `ChatInput` for React Compiler support and updated static tests.
- Added explicit `useEffect` justification comments for external side effects.
- Simplified Android native sanitizer config to store compiled patterns with equality based on pattern + flags.
- Added DNS server health tracking in `DNSService` to record successes/failures per host:port.
- Docs: refreshed exec plan verification logs and aligned DNS server migration notes to port 53 default.
- Relaxed Android startup diagnostics to warn (not fail) when the native module registry is incomplete in dev runtimes.
- Aligned Android versionCode with iOS build number (31) to keep version sync no-op.
- Added a 16KB page-size alignment verification script for Android native libraries.
- Added glass style sanitization to keep shadow/border props off native glass views.
- Aligned Android NDK configuration to r29 and added checks for installed NDK versions.
- Added typed routes verification/generation for Expo Router.
- Added React Compiler healthcheck command for verification.
- Docs: recorded final verification run (lint/tests + Android/typed routes/React Compiler checks) in engineering exec spec.

### Fixed

- Fixed patch-package parsing for @react-native-menu/menu and react-native-screens patches.
- Added AsyncStorage dev dependency to `modules/dns-native` to unblock Jest mocks in module tests.
- Updated `modules/dns-native/package-lock.json` so CI installs the AsyncStorage devDependency.
- Stabilized chat loading and error alert behavior to avoid repeated alerts.
- Gated native DNS debug logging behind explicit debug flags in runtime and tests.
- Removed remaining `any`/`@ts-ignore` usage in production and test code paths.
- Hid route group names from iOS back button titles (no more "(tabs)" in header).
- Synced Android `DNSResolver.java` sources between `modules/dns-native` and the Expo prebuild output to prevent drift.
- Fixed Android DNS query deduplication so only one execution runs per unique query.
- Normalized DNS server hostnames (trim/lowercase/strip trailing dots) to stabilize cache keys and socket targets.
- Hardened Android sanitizer config validation to enforce the 63-byte DNS label limit.
- Cleanup logging now reports the correct number of cleared queries.
- Added Android JVM unit tests for resolver cleanup, sanitizer bounds, and host normalization.
- Added `verify:dnsresolver-sync` script to guard against resolver source drift.
- Replaced deprecated dnsjava resolver timeout API and URL construction in Android DNS resolver.
- Ensured DNS-over-HTTPS connections always close and Expo `createExpoConfig` gets a default `NODE_ENV` during Gradle builds.
- Updated project Gradle scripts to use assignment syntax to avoid upcoming Gradle 10 Groovy DSL deprecations.
- Patched dependency Gradle scripts to replace deprecated Groovy space-assignment syntax.
- Removed debug signing from Android release builds and wired release signing config to keystore.properties (android/ or repo root).
- Registered ExpoLinkingPackage via ModuleRegistryAdapter for stable deep-link lifecycle in Expo dev-client builds.
- Added iOS native DNS module cleanup on invalidation to cancel pending tasks.
- Aligned iOS Unicode normalization with JS/Android (NFKD compatibility decomposition).
- Enforced DNS server allowlist inside native resolvers using shared constants.
- Migrated Android DNS-over-HTTPS fallback to RFC 8484 wireformat (application/dns-message).
- Hardened native UDP DNS response validation on Android/iOS (transaction ID, header flags, QDCOUNT, and question name/type/class matching).
- Added Android JVM test stub for `android.util.Log` to unblock unit tests.
- Added JVM tests for resolver dedup reuse, bounded thread pool, and Unicode flag handling.
- Added DNSService fallback and server health coverage in Jest tests.
- Added default-export handling for UDP/TCP socket module loading to reduce false negatives in dev clients.

## 4.0.1 - 2026-01-05

### Fixed

- **CRITICAL**: Fixed memory leak in static `activeQueries` map - queries now properly cleared on module invalidation
- **CRITICAL**: Fixed thread pool management - replaced unbounded `newCachedThreadPool()` with fixed-size pool based on CPU cores
- **CRITICAL**: Fixed query deduplication race condition using atomic `ConcurrentHashMap.compute()` method
- Fixed `Pattern.UNICODE_CHARACTER_CLASS` usage for proper Unicode text support in international character sanitization
- Added domain validation in `queryTXT()` to reject null or empty domain parameters
- Removed unused `DNS_SERVER` constant that was causing confusion with actual default server configuration
- Added domain normalization (trim + lowercase) for consistent deduplication keys

### Changed

- Improved `cleanup()` method to cancel all pending futures before clearing the activeQueries map
- Refactored query deduplication logic into separate `executeQueryChain()` method for better code organization
- Updated thread pool to use bounded queue (50 capacity) with CallerRunsPolicy for backpressure
- Enhanced comments and documentation throughout DNSResolver.java for maintainability

### Technical Details

- **Memory Leak Fix**: Static `activeQueries` map now cleared in `cleanup()` with proper cancellation of pending futures
- **Thread Pool**: Fixed size equals CPU cores (min 2) with bounded queue preventing unbounded thread creation
- **Deduplication**: Atomic `compute()` prevents race conditions where multiple threads create duplicate queries
- **Unicode Support**: `UNICODE_CHARACTER_CLASS` flag properly used for Unicode-aware regex patterns
- **Domain Validation**: Rejects null/empty domains and normalizes to lowercase for consistent cache keys

### Sources

- [Stack Overflow - UNICODE_CHARACTER_CLASS behavior](https://stackoverflow.com/questions/72236081/different-java-regex-matching-behavior-when-using-unicode-character-class-flag)
- [Android DNS Resolver AOSP Docs](https://source.android.com/docs/core/ota/modular-system/dns-resolver)
- [React Native Native Modules Lifecycle](https://reactnative.dev/docs/0.80/the-new-architecture/native-modules-lifecycle)
- [Medium - Memory Leaks in React Native](https://medium.com/@umairzafar0010/debugging-and-resolving-react-native-app-memory-leaks-the-ultimate-challenge-690f9f49a39c)
- [Software Mansion - Hunting JS Memory Leaks](https://blog.swmansion.com/hunting-js-memory-leaks-in-react-native-apps-bd73807d0fde)

## 4.0.0 - 2026-01-05

### Changed

- Bumped app version metadata to 4.0.0 (build 30) across iOS and Android configs.
- Updated release and store documentation for the 4.0.0 major release.

## [3.x] - Historical

Versions 3.2.0 through 3.8.9 established the core feature set:

- **3.8.x**: Screen entrance animations, skeleton loading, empty states, Expo Router migration, encrypted local storage (AES-GCM), DNS log redaction, React Compiler activation, local DNS responder for smoke tests, privacy policy
- **3.7.0**: Android platform parity (tab bar icons, typography, glass fallback colors)
- **3.6.0**: Google Play Store launch guide and release documentation
- **3.5.0**: DNS response ID validation (RFC 5452), memory leak fixes, React Compiler, storage corruption detection, capabilities TTL cache
- **3.4.0**: Cryptographic DNS IDs, TCP buffer limits, storage corruption detection, socket cleanup guarantees, async error handling fixes
- **3.3.0**: Android CI, release signing policy, Java 17 auto-detection
- **3.2.x**: Public repo hardening (secrets scanning, policy tests, version sync gates), DNS server allowlist

[Unreleased]: https://github.com/<owner>/dnschat/compare/v4.0.28...HEAD
[4.0.28]: https://github.com/<owner>/dnschat/compare/v4.0.27...v4.0.28
[4.0.27]: https://github.com/<owner>/dnschat/compare/v4.0.26...v4.0.27
[4.0.26]: https://github.com/<owner>/dnschat/compare/v4.0.25...v4.0.26
[4.0.25]: https://github.com/<owner>/dnschat/compare/v4.0.24...v4.0.25
[4.0.24]: https://github.com/<owner>/dnschat/compare/v4.0.23...v4.0.24
[4.0.23]: https://github.com/<owner>/dnschat/compare/v4.0.22...v4.0.23
[4.0.22]: https://github.com/<owner>/dnschat/compare/v4.0.21...v4.0.22
[4.0.21]: https://github.com/<owner>/dnschat/compare/v4.0.20...v4.0.21
[4.0.20]: https://github.com/<owner>/dnschat/compare/v4.0.19...v4.0.20
[4.0.19]: https://github.com/<owner>/dnschat/compare/v4.0.18...v4.0.19
[4.0.18]: https://github.com/<owner>/dnschat/compare/v4.0.17...v4.0.18
[4.0.17]: https://github.com/<owner>/dnschat/compare/v4.0.16...v4.0.17
[4.0.16]: https://github.com/<owner>/dnschat/compare/v4.0.15...v4.0.16
[4.0.15]: https://github.com/<owner>/dnschat/compare/v4.0.14...v4.0.15
[4.0.14]: https://github.com/<owner>/dnschat/compare/v4.0.13...v4.0.14
[4.0.13]: https://github.com/<owner>/dnschat/compare/v4.0.12...v4.0.13
[4.0.12]: https://github.com/<owner>/dnschat/compare/v4.0.11...v4.0.12
[4.0.11]: https://github.com/<owner>/dnschat/compare/v4.0.10...v4.0.11
[4.0.10]: https://github.com/<owner>/dnschat/compare/v4.0.9...v4.0.10
[4.0.9]: https://github.com/<owner>/dnschat/compare/v4.0.8...v4.0.9
[4.0.8]: https://github.com/<owner>/dnschat/compare/v4.0.7...v4.0.8
[4.0.7]: https://github.com/<owner>/dnschat/compare/v4.0.6...v4.0.7
[4.0.6]: https://github.com/<owner>/dnschat/compare/v4.0.5...v4.0.6
[4.0.5]: https://github.com/<owner>/dnschat/compare/v4.0.2...v4.0.5
[4.0.2]: https://github.com/<owner>/dnschat/compare/v4.0.0...v4.0.2
[3.x]: https://github.com/<owner>/dnschat/compare/v3.2.0...v4.0.0

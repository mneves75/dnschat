# DNSChat agent contract

Shared project instructions for Codex and Claude Code; `CLAUDE.md` imports this file. Global operating, delegation, and verification discipline live in `~/.claude/AGENTS.md`.

## Start and scope

1. Inspect `git status -sb`. Preserve unrelated changes; stay in the requested checkout.
2. Read `MEMORY.md` and the relevant `memory/` journal for current state.
3. Read `docs/technical/SPECIFICATION.md` for behavior; `docs/README.md` indexes supporting references.
4. Read `docs/agents/development.md` for build, debug, worktree and verification mechanics.
5. Read workflow/release docs as needed: `docs/agents/issue-tracker.md`, `docs/agents/triage-labels.md`, `docs/agents/domain.md`, and `docs/App_store/Apple_App_Store/TESTFLIGHT.md`.
6. For networking, storage, logging or release work, also read `SECURITY.md`, `docs/data-inventory.md`, `docs/model-registry.md` and `docs/technical/DNS-PROTOCOL-SPEC.md`.

Serialize native builds and device interaction. For iOS/Swift changes, verify the active Xcode SDK (`xcodebuild -version`) and check Xcode's `AdditionalDocumentation`. Model and effort configuration belong to the harness, not this repository.

## Product and code map

DNSChat sends short prompts as DNS TXT queries. No accounts, API keys or tracking; local history is encrypted. DNS itself is observable and unauthenticated.

- Stack: Expo SDK 58 (`expo@58.1.5`), React Native 0.88.2, React 19.3.0, TypeScript 6, Hermes, New Architecture.
- Default resolver: `llm.pieter.com:53`, the only automatic-chain server. `ch.at:53` is selectable but not an automatic fallback.
- `entry.tsx` bootstraps crypto before `expo-router/entry`; `app/_layout.tsx` owns providers and initialization.
- Routes exist only under `app/`. `src/navigation/screens/` contains screen components consumed by routes.
- `src/machines/` holds explicit state-machine models paired with TLC TLA+ specs under `specs/tla/` (checked by `pnpm run verify:tla`).
- `src/services/dnsService.ts` owns transport orchestration; `dnsWire.ts` owns DNS encoding, decoding, TCP framing and response validation.
- `src/services/storageService.ts`, `encryptionService.ts`, `dnsLogService.ts` own persistence, encryption and logs.
- `src/context/settingsStorage.ts` owns defaults and settings migration.
- `modules/dns-native/` owns native DNS and shared constants. Resolver mirrors also exist in `ios/DNSNative/` and `android/app/src/main/java/com/dnsnative/`; keep each platform's two copies identical.
- `src/i18n/messages/en-US.ts` and `pt-BR.ts` own bilingual text.
- `src/ui/theme/` and `DESIGN.md` own design tokens; `PRODUCT.md` owns product intent.

## Behavior and security invariants

- Keep the transport order native -> UDP -> TCP -> optional mock. Web uses mock; neither JS nor Android has DNS-over-HTTPS.
- One absolute 20-second budget covers retries, backoff and transports. Each rung is capped at 10 seconds; native converts the deadline once to a monotonic budget capped at 9.5 seconds.
- Backgrounding invalidates in-flight work and closes sockets/cancels native work. An expired or cancelled lifecycle cannot start another fallback or accept a stale result.
- Prompt limit is 120 before sanitization; output is one lowercase alphanumeric/dash label of at most 63 characters. Assembled TXT responses are capped at `MAX_TXT_RESPONSE_CHARS` (`16384`). Do not change limits or sanitizer without native + JS tests and docs.
- Resolver choices stay allowlisted in `modules/dns-native/constants.ts`. Never add arbitrary server input. Native accepts port 53 and the two LLM zones only; native allowlists must match each other and be a subset of the JS allowlist.
- Keep Android native exchanges under the owned raw UDP operation; do not reintroduce an unowned alias-following resolver. Pin every query to its selected zone and preserve DNS label boundaries with ASCII-only case normalization. Validate packet/question/answer boundaries and expanded DNS-name length.
- Never log prompts, TXT responses, keys, credentials or device identifiers in production. Corruption handling must not store plaintext payload fragments in diagnostic metadata.
- Render untrusted Markdown only through `SafeMarkdown`; no automatic remote images or uncontrolled external navigation. Review installed renderer defaults when upgrading it.
- Native encryption keys live in SecureStore. Preserve Android backup/transfer exclusions. Browser storage is preview-only and is not a production secure-storage boundary.
- A missing key must preserve existing ciphertext and backups. Decryption never generates a replacement key; new-key creation first checks every encrypted history store.
- No credentials, signing assets, `.env*` secrets, Firebase configs, device IDs, local paths or internal App Store identifiers in tracked files. Follow `docs/public-release-redaction.md`.
- `DEVELOPMENT_TEAM` stays empty in the public Xcode project. Supply signing configuration locally at build time.
- Dependency suppressions require an actual fix blocker, reachability argument and recheck date. Remove them when a compatible fix exists; preserve the consumer major in version floors. `pnpm audit` reads only the pnpm lockfile: before calling dependencies clean, also list open Dependabot alerts with `gh api 'repos/{owner}/{repo}/dependabot/alerts?state=open'`.

## Implementation conventions

- Use pnpm exclusively; `pnpm-lock.yaml` is authoritative. Install with `pnpm install --frozen-lockfile`; never hand-edit the lockfile or installed dependencies.
- Prefer deleting unused code and redundant ownership over adding wrappers. Keep validation at external boundaries and meaningful error/data-loss handling.
- Add a failing behavioral regression before a bug fix. Do not assert comments, endorsements or implementation spellings as a substitute for behavior. Keep useful native/security structural gates and prove their positive controls.
- React Compiler stays enabled. Add manual memoization only after profiling proves a compiler bailout and a benefit.
- Reanimated shared values use `.get()`/`.set()`. Create render-used animated values with lazy `useState`; avoid render-time ref reads. Use compiler-supported cleanup rather than `finally` blocks in component/hook code.
- Never pass a style function to an `Animated` component; Reanimated drops it and every style with it (`project-rules/astgrep-animated-function-style.yml`).
- Never add `react-native-reanimated/plugin`: `babel-preset-expo` already registers the worklets transform.
- Use `useImessagePalette()`, `useResolvedColorScheme()` and `useResponsiveLayout()` for colors, theme and sizing; raw `useColorScheme()` ignores the web theme setting.
- Use `appAlert()` instead of `Alert.alert`, which does not work on web. Preserve reduce-motion behavior, accessible labels/roles and touch targets.
- Update both locales together. Do not add emoji/pictographic glyphs to tracked source or docs.
- Register new routes under `app/`, then verify generated typed routes.
- ast-grep uses `sgconfig.yml` with `ruleDirs: project-rules`; never pass a rule as the scan config. Bans need both TypeScript/Tsx rules and violation fixtures.

## Validation and review

Use the smallest relevant check while editing. The full closeout gate is `pnpm run verify:all`; run it before committing. It includes native module tests, `verify:tla` (skips if `everystate` is absent; run locally with `pnpm run verify:tla -- --require-everystate`) and security scans. Run `pnpm run verify:video` only when `marketing/video` changes. For a full source/security sweep also run `asc doctor`, the local DNS harness, and the native build/runtime proof described in `docs/agents/development.md`. A skipped artifact check is not build evidence.

Visible changes require a real compiled-app UI pass. Prefer a running simulator/emulator with accessibility/component-tree frames for taps rather than deriving tap coordinates from screenshots; Expo Go and Expo dev-client are not valid proof. Stop only automation services started for devices used by this session.

For broad audits, inventory `app/`, `src/`, `modules/`, `scripts/`, tests, plugins, native config, site/marketing sources, CI and release/security docs. Map findings to the specification. Performance claims need a same-workload baseline, build mode, actual work counts and load-aware timings.

Run `$autoreview` through P3 after non-trivial edits. Verify findings against real code, fix in-scope defects, then rerun affected proof and one review pass.

## Version and release

`package.json` is the version source. Edit it first, then run `pnpm run sync-versions --bump-build`; inspect `sync-versions:dry`. Never manually edit version fields in app.json, Xcode or Gradle; Info.plist uses build variables. Update CHANGELOG.md under Unreleased during work and relevant behavior docs.

A push is not an App Store release. TestFlight requires separate authorization and `docs/App_store/Apple_App_Store/TESTFLIGHT.md`: final verified source, signed archive, IPA export, processed VALID upload, strict validation with zero errors/warnings. Use `vX.Y.Z-betaN` for staging; clean version tags require production promotion. Before production submission, run `asc validate --strict` for the exact version and verify App Privacy in an authenticated web session.

iOS scenes belong to Expo: `SceneDelegate` subclasses `ExpoAppSceneDelegate` and `AppDelegate` provides the React Native factory. iOS 27 aborts at launch without this or `UIApplicationSceneManifest`; after any prebuild, pass `__tests__/iosSceneLifecycle.spec.ts`.

Keep current release state and unresolved provider-policy/authentication decisions in `MEMORY.md` and `SECURITY.md`. A green gate does not settle them: check the App Privacy and age rating answers in `docs/App_store/Apple_App_Store/AppStoreConnect.md` before a submission.

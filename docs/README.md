# DNSChat docs

Developer documentation for DNSChat. Code is the source of truth — these docs explain *why* and *how it fits together*.

## Start here

- `docs/INSTALL.md` — setup, build, and verification commands
- `docs/architecture/SYSTEM-ARCHITECTURE.md` — what talks to what
- `docs/technical/DNS-PROTOCOL-SPEC.md` — DNS query/response rules (current behavior)
- `docs/technical/SPECIFICATION.md` — product behavior + repo invariants
  and migration plan
  and runner notes
- `docs/technical/SCREEN-MOUNT-PERF.md` — per-screen mount budget, measurement protocol, current baseline
- `docs/troubleshooting/COMMON-ISSUES.md` — known issues and fixes

## Reference

- `docs/technical/EXPO-DOCTOR-CONFIGURATION.md` — why specific Expo Doctor warnings are intentional
- `docs/data-inventory.md` — on-device data storage, retention, encryption
- `docs/model-registry.md` — model usage policy (currently: none)
- `docs/public-release-redaction.md` — public-doc redaction policy and release
  evidence split

## Verification and release state

Current candidate proof and known blockers live in `MEMORY.md`; older build
results do not establish the state of a newer binary. The December 2026
security audit report is in `docs/technical/AUDIT-REPORT-2026-12.md`; the
September audit plan and its decisions are in
`docs/technical/AUDIT-PLAN-2026-09.md`.

Use `docs/agents/development.md` for focused checks, full gates, compiled-app QA,
profiling and worktree isolation. Argent MCP is the only runtime proof surface.
There is no configured iOS XCTest target. Privacy and unauthenticated-DNS production decisions are tracked in
`SECURITY.md` and `docs/model-registry.md`.

## Release

- `docs/ANDROID_RELEASE.md` — Android release checklist + signing
- `docs/ANDROID_GOOGLE_PLAY_STORE.md` — Play Store publishing guide
- `docs/App_store/Apple_App_Store/AppStoreConnect.md` — App Store listing materials
- `docs/App_store/Apple_App_Store/TESTFLIGHT.md` — TestFlight upload steps

## External

- React Native: https://reactnative.dev/docs/getting-started
- Expo: https://docs.expo.dev/
- Expo Router: https://docs.expo.dev/router/introduction/
- DNS RFC 1035: https://www.rfc-editor.org/rfc/rfc1035
- DNS-over-TCP RFC 7766: https://www.rfc-editor.org/rfc/rfc7766

# TestFlight Upload Guide for DNSChat

To upload your DNSChat iOS app to TestFlight, you'll need to follow these steps:

## Release state

- **Latest validated TestFlight artifact, 2026-12-30:** 5.0.2 (98) from
  `6485777` processed as `VALID` and reached `IN_BETA_TESTING` internally.
  Archive and distribution signatures, privacy manifest and entitlements
  passed verification. No source maps or ATS local-network exception.
  Both locales have testing instructions. Strict validation returned zero
  errors and warnings for TestFlight and the App Store draft with URL checks.
  Apple has build 98 attached to the draft with automatic release after approval.
  Authenticated App Privacy matched the signed manifest. Both publication
  flags were true and every declaration was representable.
- **5.0.2 (98), 2026-12-29:** the development-signed Release build installed
  and launched on a physical iPhone. The simulator passed the isolated navigation, invalid
  input and dismissal checks. This device pass preceded the onboarding press adjustment.

- **App Store submission, 2026-12-28 (São Paulo time):** both the iOS version and
  review submission reported `WAITING_FOR_REVIEW` for `5.0.1` build `97`.
  Release mode is `AFTER_APPROVAL`. The age answers and both locales were updated.
  `asc validate --app "$APP_ID" --version 5.0.1 --platform IOS --strict --check-urls`
  returned zero errors and warnings.
- **App Privacy** needs a separate [web check](AppStoreConnect.md#release-state).
  Run `asc web privacy pull --app "$APP_ID"` in an authenticated session. Compare
  every usage to the signed manifest, require zero unrepresentable values and
  check that both `publishedKnown` and `published` are true. A successful edit
  alone cannot establish publication. Verify the public listing separately.
- **When preparing a new draft**, read back the attached build and each
  locale's `whatsNew`. Apple can copy the previous version's notes even when
  the new build is correct. Check that the keywords avoid terms already in
  the localized name and subtitle, then run strict validation.
- **Previous validated TestFlight artifact:** `5.0.1` build `97`, tagged
  `v5.0.1-beta1` from `4b66433`, processed `VALID` on `2026-12-26`. Archived by the
  `ios` workflow and signed locally, like `5.0.0`. No source maps, no ATS
  local-networking exception. Strict validation reports `0` errors and `0` warnings,
  and both test notes are saved.
- **Previous validated TestFlight artifact:** `5.0.0` build `96`, tagged
  `v5.0.0-beta1` from `fc958bd`, processed `VALID` on `2026-12-24`. The `ios`
  workflow archived it unsigned with Xcode `27.3` (`27C47`); it was signed locally
  with the existing store profile. No source maps, no ATS local-networking
  exception. Strict validation reports `0` errors and `0` warnings, both test
  notes are saved, and Apple reports `IN_BETA_TESTING`. Internal testers only.
  `4.5.0` build `95` was never uploaded.
- **Earlier validated TestFlight artifact:** `4.4.9` build `94`, tagged
  `v4.4.9-beta1` from `1ddfe09`, processed `VALID` on `2026-09-30`.
  Stable Xcode `27.0` (`27A266a`), strict signing verification, no source maps,
  no ATS local-networking exception, and preserved historical signing/keychain
  namespace. Strict TestFlight validation reports `0` errors and `0` warnings;
  `en-US` and `pt-BR` notes are saved. Apple reports `IN_BETA_TESTING`, with
  complete internal-group membership lookup. External beta review and production
  submission were not performed.
- **Earlier validated TestFlight artifact:** `4.4.8` build `93`, tagged
  `v4.4.8-beta1` at `157659e` and processed `VALID` on `2026-09-23`.
  Archived with stable Xcode `27.0` (the host's selected Xcode was a beta, so
  the build used `DEVELOPER_DIR`). Strict validation reports `0` errors and
  `0` warnings; both `en-US` and `pt-BR` test notes are present. Distribution
  is internal only. The exported IPA passes `codesign --verify --deep --strict`,
  contains no source maps, and its Info.plist has no App Transport Security
  local-networking exception. It replaces `4.4.7` build `92`. Build `90`
  (`4.4.5`) was never uploaded.
- **Latest production App Store release:** `5.0.1` build `97`, observed as
  `READY_FOR_SALE` in App Store Connect and live in Brazil and the US on `2026-12-29`. TestFlight validation does not prove
  production publication.

## TestFlight upload process

### 1. **Prerequisites**

- **Apple Developer Account** (paid - $99/year)
- **Xcode** installed on macOS
- **App Store Connect** access
- **Code signing certificates** and provisioning profiles

### 2. **Set Up App Store Connect**

```bash
# First, create your app in App Store Connect
# Go to: https://appstoreconnect.apple.com
```

1. **Create App Record**:
   - Log into App Store Connect
   - Click "My Apps" → "+" → "New App"
   - **Platform**: iOS
   - **Name**: DNS Chat
   - **Bundle ID**: `<BUNDLE_ID>` (from your app.json)
   - **Language**: English
   - **SKU**: Any unique identifier (e.g., "dnschat-ios-2025")

### 3. **Configure Xcode Project for Distribution**

```bash
# From the repository root, install/update pods
cd ios && pod install --clean-install && cd ..

# Build commands below use this task-owned Derived Data directory
# /tmp/dnschat-testflight-derived-data
```

### 4. **Open Xcode and Configure Signing**

```bash
# Open workspace in Xcode
open ios/DNSChat.xcworkspace
```

**In Xcode**:

1. **Select Project** → Select "DNSChat" target
2. **Signing & Capabilities** tab
3. **Team**: Select your Apple Developer team
4. **Bundle Identifier**: Ensure it matches `<BUNDLE_ID>`
5. **Signing**: Select "Automatically manage signing"

### 5. **Build for Archive**

**In Xcode**:

1. **Device Selection**: Choose "Any iOS Device" (not simulator)
2. **Scheme**: Ensure "DNSChat" scheme is selected
3. **Build Configuration**: Set to "Release"

**Menu**: Product → Archive

### 6. **Upload to App Store Connect**

**After successful archive**:

1. **Organizer** window opens automatically
2. **Select your archive** → **Distribute App**
3. **App Store Connect** → **Next**
4. **Upload** → **Next**
5. **Automatically manage signing** → **Next**
6. Review and **Upload**

### 7. **Command-line build validation**

Run these before a signed upload when you want CLI evidence outside Xcode:

```bash
# Check available destinations
xcodebuild -workspace ios/DNSChat.xcworkspace -scheme DNSChat -showdestinations

# Debug simulator build
xcodebuild clean build \
  -workspace ios/DNSChat.xcworkspace \
  -scheme DNSChat \
  -configuration Debug \
  -derivedDataPath /tmp/dnschat-testflight-derived-data \
  -destination 'platform=iOS Simulator,name=iPhone 17'

# Release compile/archive smoke without local signing credentials
xcodebuild clean build \
  -workspace ios/DNSChat.xcworkspace \
  -scheme DNSChat \
  -configuration Release \
  -derivedDataPath /tmp/dnschat-testflight-derived-data \
  -destination 'generic/platform=iOS' \
  CODE_SIGNING_ALLOWED=NO

xcodebuild clean archive \
  -workspace ios/DNSChat.xcworkspace \
  -scheme DNSChat \
  -configuration Release \
  -derivedDataPath /tmp/dnschat-testflight-derived-data \
  -destination 'generic/platform=iOS' \
  -archivePath /tmp/DNSChat.xcarchive \
  CODE_SIGNING_ALLOWED=NO
```

Historical validation for `4.3.6` build `84` (`2026-08-31`):

- `pnpm run verify:all`, native DNS tests, audit, secret scan, version sync, and
  `asc doctor` passed for the final source tagged `v4.3.6-beta1`.
- Signed archive/IPA export and physical-device Release install/launch passed.
- TestFlight processed the build `VALID`; bilingual test notes are present and
  strict validation reported `0` errors and `0` warnings.
- `4.3.6` build `84` was not attached to an App Store version. Validation reported
  that no matching iOS version record exists.
- Internal App Store Connect IDs, tester group names, device names, device identifiers, local paths, team IDs, profile names, and certificate IDs are intentionally omitted from public docs.

Earlier 4.0.14 baseline evidence (`2026-05-22`, Xcode `26.5` / `17F42`, SDK 56 baseline):

- Lint (`ast-grep`), `verify:ios-pods`, and the full Jest suite (816 passed /
  13 skipped, 95 of 96 suites) passed for version `4.0.14` build `44`.
- Physical-device Debug build (Apple Development signing) compiled and installed
  via `xcrun devicectl` on an iPhone 17 Pro Max for version `4.0.14` build `44`.
- Physical-device Release build (Apple Development signing) compiled and
  installed via `xcrun devicectl` on the same device for version `4.0.14`
  build `44`, and the bundle launched successfully.
- Signed App Store archive, signed IPA export, and App Store Connect TestFlight
  upload were NOT run for `4.0.14` build `44` because no Apple Distribution
  identity was available locally.

Prior signed-release evidence (`2026-05-17`, Xcode `26.5` / `17F42`):

- Debug simulator build passed on iOS 26.5.
- Generic iOS Release build passed unsigned.
- Generic iOS Release archive passed unsigned.
- Physical-device compiled app install passed for version `4.0.8` build `36`.
- Signed App Store archive passed for version `4.0.13` build `43`.
- Signed IPA export passed for version `4.0.13` build `43`.
- App Store Connect metadata was applied for `en-US` and `pt-BR` release fields.
- App Store Connect TestFlight upload passed for version `4.0.13` build `43`.
- TestFlight build processing completed as `VALID`; non-exempt encryption is `false`.
- TestFlight validation passed with `0` errors and `0` warnings.
- App Store version validation is not applicable until a matching App Store
  version record exists; App Privacy publish-state remains API-unverifiable.
- `asc doctor` passed local checks.
- `xcodebuild test` did not run because the `DNSChat` scheme has no XCTest bundles.

If Xcode script phases fail with a missing Node binary, inspect
`ios/.xcode.env.local`. It is ignored by Git and can contain a stale local
`NODE_BINARY` override.

### 8. **Alternative: EAS command-line upload**

If you prefer command line or need automation:

```bash
# Install Expo CLI tools
pnpm add -g @expo/cli
pnpm add -g eas-cli

# Configure EAS (Expo Application Services)
eas login
eas build:configure

# Build and submit
eas build --platform ios --profile production
eas submit --platform ios
```

### 9. **Configure TestFlight in App Store Connect**

**After upload processes**:

1. Go to **App Store Connect** → **Your App** → **TestFlight**
2. **Processing**: Wait for Apple to process your build (5-30 minutes)
3. **Compliance**: Answer export compliance questions
4. **Internal Testing**: Add internal testers (up to 100)
5. **External Testing**: Create test groups for external testers

### 10. **Add TestFlight Testers**

**Internal Testers** (App Store Connect users):

- Automatically added, no review needed
- Can test immediately after processing

**External Testers**:

- Add via email addresses
- Requires Apple review (24-48 hours)
- Up to 10,000 testers

### Troubleshooting common issues

#### Code Signing Problems:

```bash
# Clean only this runbook's task-owned Derived Data directory
xcodebuild clean \
  -workspace ios/DNSChat.xcworkspace \
  -scheme DNSChat \
  -derivedDataPath /tmp/dnschat-testflight-derived-data

# Regenerate certificates
# Go to Xcode → Preferences → Accounts → Download Manual Profiles
```

#### Native Module Issues:

```bash
# Ensure native DNS module builds properly
cd ios && pod install && cd ..

# Check native module compilation
pnpm run ios --verbose
```

#### Bundle Identifier Conflicts:

- Ensure `<BUNDLE_ID>` is unique in App Store Connect
- Check it matches exactly in `app.json` and Xcode

### Pre-upload checklist

- **Apple Developer Account** active
- **App Store Connect** app record created
- **Code signing** configured correctly
- **Bundle ID** matches (`<BUNDLE_ID>`)
- **Version numbers** consistent with the repository target (`package.json`)
- **Native DNS module** compiles successfully
- **Xcode CLI smoke** passed:
  - Debug simulator build
  - Generic iOS Release build/archive, or signed equivalent
- **ASC local health** checked with `asc doctor`
- **Universal landscape support** enabled
- **App Store screenshots** (current requirements):
  - iPhone screenshots uploaded for `en-US` and `pt-BR`
  - iPad screenshots uploaded for `en-US` and `pt-BR`
- **App icons** and metadata ready
- **Privacy Policy** URL (required for App Store)

### Quick start commands

```bash
# Clean and prepare
cd ios && pod install --clean-install && cd ..

# Build in Xcode
open ios/DNSChat.xcworkspace

# Or use EAS (recommended for Expo projects)
eas build --platform ios --profile production
```

### TestFlight distribution

Historical TestFlight distribution (`4.4.3` build `88`):

- Version/build: `4.4.3` / `88`; tag: `v4.4.3-beta1`
- Processing state: `VALID`; signed archive/export and upload succeeded, and
  strict TestFlight validation reports `0` errors and `0` warnings.
- Archive: stable Xcode `26.6` (`17F113`), SDK `26.5`; code-sign verification
  passes and source maps remain outside the exported app/IPA.
- Physical-device state: unverified for build `88`; paired iOS devices were
  unavailable. Earlier simulator and build `84` hardware proof do not establish
  this binary's behavior on hardware.
- App Store state: iOS `4.4.3` is `PREPARE_FOR_SUBMISSION`, attached to build
  `88`, with bilingual description and release notes. Strict API readiness
  reports `0` errors and `0` warnings, but cannot verify App Privacy publication.
  Web authentication requires 2FA; provider privacy/content declarations and
  unsigned-response risk acceptance remain prerequisites in `SECURITY.md`.
- Tester groups: configured in App Store Connect; internal group names are intentionally omitted from public docs.
- Exact build IDs and App Store Connect version IDs belong in private release notes, not public runbooks.

After upload:

1. **Internal Testing**: Immediate access for team members
2. **External Testing**: Public beta testing after Apple review
3. **Feedback**: Collect user feedback through TestFlight
4. **Iterate**: Upload new builds for continuous testing

### What to test for 5.0.2 build 98

- Double-tap New Conversation, return to the list and count one new row.
  Reopen an older chat and confirm it retains focus.
- Submit punctuation alone. Expect an error with the draft intact. Dismiss
  it, then open a conversation's action sheet and cancel without deleting.
- Check Reduce Motion and the fixed touch target at the edge of the send
  button. Developers cover delayed sends and retries with local test fixtures.
- Confirm About reports 5.0.2 (98).

### Historical testing scope for 5.0.1 build 97

- Update in place, then confirm existing chats open after a cold restart.
- Ask for a table and confirm that it fits the bubble, also with Display Zoom on.
- Ask for a reply with `2 ** 3` and confirm that the chat list shows the operator.
- Confirm that Logs shows no query of 0 ms from an old settings change.
- Confirm About reports 5.0.1 (97).

### Historical testing scope for 5.0.0 build 96

- Update in place, then confirm existing chats open and remain available after
  a cold restart. Do not uninstall or reset storage to test an upgrade.
- Ask for a bulleted list and confirm that it fits the bubble.
- Change the theme and language, and confirm that sheets show the current choice.
- Confirm that the chat list shows the last activity and does not jump on load.
- Confirm that changing a setting adds no query to Logs.
- Confirm About reports 5.0.0 (96).

### Historical testing scope for 4.4.9 build 94

- Update in place, then confirm existing chats open and remain available after
  a cold restart. Do not uninstall or reset storage to test an upgrade.
- Confirm About reports 4.4.9 (94), and exercise navigation and native menus.
- Send a short, non-sensitive prompt and check native DNS replies and localized
  retry behavior. DNS traffic remains observable and unauthenticated.
- Confirm an unsuccessful send preserves its draft and a failed settings save
  reports an error instead of success.
- Test haptics on supported physical hardware and Reduce Motion behavior.
- Check Portuguese and English labels. Report the device/OS and reproducible
  steps privately; do not include prompts or chat history in public logs.

### Historical testing scope for 4.4.3 build 88

- Launch the app on iOS 27 and confirm it remains open instead of returning to
  the Home Screen.
- Cold-start the app from a `dnschat://` link, then open another `dnschat://`
  link while the app is already running.
- Complete onboarding from a fresh install and confirm the app lands on the chat list.
- Open native menu actions and React Native modal sheet actions from chat, logs,
  messages, and settings; confirm they remain accessible and dismiss cleanly.
- Open a stale chat deep link and confirm the conversation-not-found state
  appears instead of a blank chat.
- Confirm settings/About version metadata reports `4.4.3` build `88`.
- Send short prompts through the default DNS service and confirm responses render.
- Force or observe a DNS failure and confirm the chat shows a compact localized
  retry prompt instead of an oversized diagnostic overlay.
- Confirm DNS failures, invalid settings, and unsupported server choices fail
  closed without exposing prompt text or TXT responses.
- Type in a long chat thread and confirm new messages follow the bottom while
  manual scrollback is not forced down by background updates.
- Open onboarding/help, Settings, and About external links and confirm allowed
  `https:` and `mailto:` destinations open normally.
- Confirm Logs show resolver attempts and failures without exposing prompt text or TXT responses.
- Confirm existing local chat history loads after update and remains available offline.
- Check onboarding, settings, About, and language/accessibility labels in English and Portuguese.
- Toggle supported DNS settings and confirm unsupported server choices fail closed.
- Turn on system Reduce Motion before launch and confirm onboarding, chat, and
  settings render without startup loops or unexpected motion.
- Increase the in-app font-size preference and confirm chat list, profile, and
  message surfaces scale text without clipping.
- In Portuguese, confirm chat-list and profile relative timestamps localize
  instead of using English date phrasing.

**Next Steps**: After TestFlight testing, you can submit for full App Store review and release!

## Useful links

- [App Store Connect](https://appstoreconnect.apple.com)
- [Apple Developer Portal](https://developer.apple.com)
- [TestFlight Documentation](https://developer.apple.com/testflight/)
- [EAS Build Documentation](https://docs.expo.dev/build/introduction/)
- [App Store Review Guidelines](https://developer.apple.com/app-store/review/guidelines/)

## Support

If you encounter issues during the upload process:

1. Check the [Apple Developer Forums](https://developer.apple.com/forums/)
2. Review Expo documentation for native builds
3. Verify all native modules compile correctly with `pnpm run ios`
4. Ensure code signing certificates are valid and not expired

---

_The current target, beta and production versions are under "Release state" at the top._

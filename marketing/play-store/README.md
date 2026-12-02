# Google Play Store Release & Assets

Everything needed to build, package, and publish **Horizon Time & Calendar** (`com.ordinaryshapes.horizoncalendar`) on the Google Play Store.

## What's in this folder

- `metadata/en-US/` — Fastlane `supply`-compatible Play Store listing:
  - `title.txt`, `short_description.txt`, `full_description.txt`
  - `changelogs/1.txt` — release notes for `versionCode 1`
  - `images/icon.png` — 512×512 store icon (from `apps/ios/AppIcon.svg`)
  - `images/featureGraphic.png` — 1024×500 24-bit PNG feature graphic
  - `images/phoneScreenshots/` — Android emulator screenshots captured in `DemoMode`
- `render-graphics.mjs` — regenerates `icon.png` and `featureGraphic.png`
- `capture.sh` — builds debug APK with `DemoMode` and recaptures all phone screenshots
- `play-console-declarations.md` — exact answers for every Play Console form (Data Safety, Content Rating, Permissions, Closed Testing)

## Building a signed release `.aab`

Release signing reads `apps/android/keystore.properties` (gitignored) or the `ANDROID_KEYSTORE_*` environment variables.

```bash
pnpm android-bundle                                  # builds & verifies signed .aab
VERSION_CODE=2 VERSION_NAME=1.0.1 pnpm android-bundle
```

Output is written to `apps/android/release/horizon-calendar-<version>-<code >.aab` along with its R8 `mapping.txt`.

> **Back up your upload keystore!** Copy `apps/android/upload-keystore.jks` and `apps/android/keystore.properties` into a password manager (e.g., 1Password / iCloud Keychain). Never commit either file.

## Shareable Beta Checklist (Step by Step)

Google Play does not allow creating a brand-new app purely via API. Follow these steps in [Google Play Console](https://play.google.com/console) to get a shareable beta link out:

### 1. Back up your upload key & deploy the privacy policy

- [ ] Back up `apps/android/upload-keystore.jks` and `apps/android/keystore.properties` to a password manager (1Password / iCloud Keychain). Never commit them.
- [ ] Merge and deploy the legal pages PR (`claude/app-store-legal-pages`, PR #65) so `https://<your-domain>/privacy-policy` and `/help` are live and cover Android.

### 2. Create the app in Google Play Console (one-time)

- [ ] Open [Google Play Console](https://play.google.com/console) → **Create app**:
  - **App name:** `Horizon Time & Calendar`
  - **Default language:** English (United States)
  - **App or game:** App · **Free or paid:** Free
- [ ] Complete **Policy → App content** (Privacy Policy URL, App Access, Ads, Content Rating, Target Audience, Data Safety, News/Gov/Health/Finance) using the exact answers in [`play-console-declarations.md`](./play-console-declarations.md).
- [ ] Fill out **Grow → Store presence → Store settings** (Category: `Productivity`, email: `hey@ordinaryshapes.com`) and **Main store listing** using `metadata/en-US/`:
  - Title (`title.txt`), Short description (`short_description.txt`), Full description (`full_description.txt`)
  - App icon (`images/icon.png`, 512×512)
  - Feature graphic (`images/featureGraphic.png`, 1024×500)
  - Phone screenshots (`images/phoneScreenshots/01-day-sunrise.png` through `04-week-dark.png`)

### 3. Get a shareable beta link out

- **Fastest shareable link (minutes, no Google review wait — up to 100 testers):**
  - [ ] Go to **Test and release → Testing → Internal testing** → **Create new release**.
  - [ ] Under **App integrity / Play App Signing**, accept **Use Google-generated key** (your first `.aab` signed with `upload-keystore.jks` automatically registers it as your Upload key).
  - [ ] Upload `apps/android/release/horizon-calendar-1.0-1.aab` (built by `pnpm android-bundle`) and paste `metadata/en-US/changelogs/1.txt` as the release notes.
  - [ ] Save & roll out to Internal testing.
  - [ ] Under the **Testers** tab, add an email list of your testers, save, and copy the **Join on Android / Join on the web** link to share!
- **Closed Beta track (required for Personal accounts to unlock Production — 12 testers / 14 days):**
  - [ ] Go to **Test and release → Testing → Closed testing** → select/create a track (e.g., **Alpha / Closed testing**), and promote the Internal testing release (or upload the `.aab`).
  - [ ] Add **at least 12 testers** by email (or Google Group), send the release for Google Play review (typically 1–3 days), and share the Closed testing opt-in link.
  - [ ] Once **12 testers have opted in**, keep the closed test running continuously for **14 days**, then click **Apply for production** on the Dashboard.

### 4. _(Optional)_ Enable one-command CLI uploads for future builds

- [ ] In Play Console → **Users and permissions** (or **Setup → API access**), link a Google Cloud project and create a service account with **Release Manager** access for `Horizon Time & Calendar`.
- [ ] Download the JSON key to `apps/android/play-service-account.json` (gitignored) or `~/.config/google-play-service-account.json`.
- [ ] Validate and upload from your terminal:

```bash
pnpm playstore:dry-run                        # validate without publishing
pnpm android-upload                           # build signed .aab & upload to internal track
TRACK=alpha pnpm android-upload               # build & upload to closed testing (alpha)
pnpm playstore:upload --metadata-only         # sync store copy, icon, feature graphic & screenshots
```

## Regenerating assets

```bash
pnpm playstore:graphics   # re-render 512x512 icon & 1024x500 feature graphic
pnpm playstore:capture    # rebuild debug APK and recapture emulator screenshots
```

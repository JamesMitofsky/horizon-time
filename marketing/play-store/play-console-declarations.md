# Google Play Console Declarations — Horizon Time & Calendar

Ready-to-use answers for every one-time declaration required in **Google Play Console → App content** and **Store settings** for `com.ordinaryshapes.horizoncalendar`.

---

## 1. Create App (initial setup)

- **App name:** `Horizon Time & Calendar`
- **Default language:** English (United States) — `en-US`
- **App or game:** App
- **Free or paid:** Free
- **Declarations:** Confirm Developer Program Policies & US export laws.

---

## 2. Privacy Policy

- **URL:** `https://<your-horizon-time-domain>/privacy-policy`
  - Deploy the updated `privacy-policy.astro` (which covers the Android app, including approximate location, read-only calendar access, exact alarm setting, and zero network/tracking behavior) before submitting.

---

## 3. App Access

- **Answer:** **All functionality in my app is available without any access restrictions.**
- _(No login, no account, no paywall, no demo credentials needed.)_

---

## 4. Ads

- **Does your app contain ads?** **No, my app does not contain ads.**

---

## 5. Content Rating (IARC)

- **Email address:** `hey@ordinaryshapes.com`
- **Category:** **Utility, Productivity, Communication, or Other**
- **All content questions** (violence, sexuality, language, controlled substances, user-generated content, sharing location with others, digital purchases, web browser/search): **No** to all.
  - Note: Even though the app reads approximate location on-device to compute sunrise/sunset, it does **not** share your location with other users → answer **No** to _"Does the app share the user's current physical location with other users?"_.
- **Expected rating:** ESRB Everyone / PEGI 3 / USK 0.

---

## 6. Target Audience and Content

- **Target age group:** **18 and over** (or **13–15, 16–17, 18 and over**).
  - Avoid selecting under-13 unless intentionally targeting children, so Families Policy requirements don't apply.
- **Could your store listing unintentionally appeal to children?** **No.**

---

## 7. News Apps / COVID-19 / Government / Financial / Health

- **News app:** No
- **Government app:** No
- **Financial features:** My app doesn't provide any financial features
- **Health features:** My app does not have any health features

---

## 8. Data Safety

Horizon Time & Calendar makes **zero network requests** (`INTERNET` is not even declared in the manifest), has no analytics/crash SDKs, no accounts, and keeps everything strictly on-device.

- **Does your app collect or share any of the required user data types?** **No**
  - _(Under Google Play's Data Safety definitions, "collect" means transmitting data off the user's device. Reading calendars and approximate location strictly on-device without transmitting them off the device is NOT data collection under Play policy.)_
- Save and submit.

---

## 9. Permissions & Exact Alarms

Permissions in the release manifest (`app/src/main/AndroidManifest.xml`):

| Permission               | Why it's needed                                                                                                                                                                                                      | Play Console action                                                                                                                                                                                                                                                           |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `READ_CALENDAR`          | Read-only access to display the user's calendar events on the sunrise-to-sunrise timeline. Never writes or modifies events.                                                                                          | Standard runtime permission — no special form.                                                                                                                                                                                                                                |
| `ACCESS_COARSE_LOCATION` | Foreground approximate location only, used on-device to calculate local sunrise/sunset times.                                                                                                                        | Standard runtime permission — no background location form required.                                                                                                                                                                                                           |
| `SCHEDULE_EXACT_ALARM`   | Optional user-granted setting (_Settings → Widgets on the minute_) so the Home Screen widget updates on the exact minute Horizon Time changes. Guarded by `canScheduleExactAlarms()` with graceful inexact fallback. | Not restricted like `USE_EXACT_ALARM`; if Play Console asks for a justification, explain: _"Optional user-enabled exact alarms update the Horizon Time home screen widget on the exact solar-relative minute crossing; the app falls back to inexact alarms if not granted."_ |
| `RECEIVE_BOOT_COMPLETED` | Re-schedules the next widget update alarm after device reboot.                                                                                                                                                       | Standard normal permission — no special form.                                                                                                                                                                                                                                 |

---

## 10. Store Settings

- **App category:** Productivity
- **Tags (up to 5):** Calendar, Productivity, Tools, Time, Widgets
- **Developer contact details:**
  - **Email address:** `hey@ordinaryshapes.com`
  - **Website:** `https://<your-horizon-time-domain>` (or `https://paragonday.systems/`)
  - **Phone:** optional (leave blank unless required)

---

## 11. Personal Account Closed Testing Requirement (12 testers / 14 days)

Because your Google Play Developer account is a **Personal account**:

1. Create a **Closed testing** track release first (Upload `apps/android/release/horizon-calendar-1.0-1.aab`).
2. Under **Play App Signing**, choose **"Use Google-generated key"** (recommended) — your first `.aab` signed with `apps/android/upload-keystore.jks` automatically registers that key as your **Upload key**.
3. Create an email list (or Google Group) of **at least 12 testers** and send them the **Join on Android / Join on the web** opt-in link.
4. Once **12 testers have opted in**, keep the closed test running continuously for **14 days**.
5. After 14 days, click **Apply for production** on the Dashboard, answer the short closed-testing feedback questions, and promote the build to **Production**!

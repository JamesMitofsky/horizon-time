# Horizon Time for Google Calendar

A Chrome extension that shows Horizon Time down the left of Google
Calendar's day and week views in place of Calendar's own hours, with the
clock time in small type beneath each line, as the Horizon Time & Calendar
apps' gutter reads. Each sunrise and sunset is named, and between them the
whole hours since or until the nearer one (`3:00 PR` is three hours
pastrise). Calendar's grid lines stay on the clock's hours, so the marks
fall between them.

In a week, the column reads today where today is shown, or else the week's
first day.

## Install it

From the repository root:

```bash
pnpm install
pnpm --filter @horizon-time/chrome build
```

Then, in Chrome, open `chrome://extensions`, turn on **Developer mode**, choose
**Load unpacked** and pick `apps/chrome/dist`. After a rebuild, press the
extension's reload button there and reload Calendar.

## Set it up

Once installed, the extension asks Chrome for the computer's location and
asks again every hour. If Chrome can't give it one (on a Mac, Chrome must be
allowed under System Settings → Privacy & Security → Location Services), the
options page opens, with Chrome's error under **Locate**; allow Chrome there
and press it again. Open the page any time from the extension's toolbar
button.

If Google Calendar shows its hours in a time zone other than the computer's
(Calendar's Settings → Time zone → Primary time zone), choose the same one
on the options page, or the column will be off by the difference.

The place stays in the browser, rounded to about a kilometre, and goes
nowhere; sunrise and sunset are worked out in the browser.

## Develop

```bash
pnpm --filter @horizon-time/chrome test       # the gutter's model, under Node
pnpm --filter @horizon-time/chrome test:e2e   # the built extension in Chromium, on a mock calendar
pnpm --filter @horizon-time/chrome typecheck
pnpm --filter @horizon-time/chrome package    # build/horizon-time-chrome-<version>.zip, for the Chrome Web Store
```

`test:e2e` needs Playwright's Chromium once:
`pnpm --filter @horizon-time/chrome exec playwright install chromium`. It
runs against a stand-in for Calendar holding only the markup the extension
relies on, so a change to the content script still wants a look at the real
Calendar.

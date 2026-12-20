# Sunful Timekeeping for Google Calendar

A Chrome extension that shows Horizon Time down the left of Google
Calendar's day and week views in place of Calendar's own hours, with the
clock time in small type beneath each line, as the Sunful Timekeeping
apps' gutter reads. Each sunrise and sunset is named, and between them the
whole hours since or until the nearer one (`3:00 PR` is three hours
pastrise). The grid is ruled the same way: Calendar's lines on the clock's
hours give way to a line at each of those marks, each day at its own.

In a week, the column reads today where today is shown, or else the week's
first day. Behind the grid, each day is tinted by its light (day, golden
hour, twilight, night) with its own sunrise and sunset ruled across it, and
the moment under the pointer is read in a tag at the day's right edge,
or just past it while an event is dragged, clear of the event's chip.
Each event's times on its chip in the grid read in Horizon Time too, over
Calendar's clock times. The toolbar button reads Horizon Time now, and
opens its flipside and the clock.

Where Calendar draws its current-time line somewhere other than the zone
the extension uses would put it, the column draws nothing and offers
**Time zone**, which opens the options page with the zones that agree
listed first.

## Events in Horizon Time

- **Alt-drag** on the grid draws an event out, in quarter hours from the
  nearest sunrise, solar noon, sunset or solar midnight, and opens a sheet
  that enters each end as a reading, `2:00 pastrise`, with the clock beneath.
- **Click an event** and a card beside Calendar's popover reads its start and
  end, each with its flipside, with **Edit** to open it in the sheet.
- **Tied to** keeps an event to the sun: to its reading, its distance to a
  crossing, or its share of the daytime, as the iPhone app offers. A new
  event is tied to its reading unless you choose **Clock**, and an event
  already in Calendar keeps the tie it has. Every occurrence of a tied repeat
  for the next three months is moved to read the same as the sun moves; an
  occurrence you move or change alone is left where you put it. A one-time
  event you move to another date in Calendar keeps its place in the day
  there.

The sheet and card need the extension connected to your Google Calendar,
which only a build given an OAuth client can be (below). Without one, the
sheet is still there for new events, without **Tied to**, and **Save** hands
its times to Calendar's own editor.

Ties made here and in the iPhone app don't see each other: the app keeps its
own where Apple's calendar framework can't read what the extension stores on
an event.

## Install it

Add it to Chrome from its
[Chrome Web Store listing](https://chromewebstore.google.com/detail/horizon-time-for-google-c/kmpiikonpkbddggldbkpogbibanmcbdk).

To run a build of your own instead, from the repository root:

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

## Connect it to Google Calendar

Chrome signs the extension in to Google with an OAuth client of the "Chrome
Extension" type, which Google ties to the extension's ID, and an unpacked
extension's ID is only stable when its manifest carries a key. So, once:

1. Make a key and find the ID it gives. Either upload a first zip
   (`pnpm --filter @horizon-time/chrome package`) to the Chrome Web Store
   dashboard and copy the public key from the item's Package page, or make
   one yourself:

   ```bash
   openssl genrsa 2048 | openssl pkcs8 -topk8 -nocrypt -out horizon-time.pem
   openssl rsa -in horizon-time.pem -pubout -outform DER | openssl base64 -A   # the key
   openssl rsa -in horizon-time.pem -pubout -outform DER | shasum -a 256 | head -c32 | tr 0-9a-f a-p   # the ID
   ```

   Keep the `.pem` out of the repository (`.gitignore` already does).

2. In a Google Cloud project, enable the Google Calendar API. Under Google
   Auth Platform, set up the consent screen, add the scope
   `https://www.googleapis.com/auth/calendar.events.owned` under Data
   access, and, while it's in Testing, add yourself under Audience as a
   test user. Then create a client of the type **Chrome Extension** with the
   ID from step 1 as its item ID.

3. Build with both:

   ```bash
   HORIZON_OAUTH_CLIENT_ID=<client id>.apps.googleusercontent.com \
   HORIZON_EXTENSION_KEY=<the key> \
   pnpm --filter @horizon-time/chrome build
   ```

Reload the extension, open an event in Calendar and press **Connect**.
`calendar.events.owned` lets the extension see and change events only on
calendars you own. Google counts it as sensitive, so a build for anyone
beyond the consent screen's test users needs the app verified by Google
first.

## Develop

```bash
pnpm --filter @horizon-time/chrome test       # the models, under Node
pnpm --filter @horizon-time/chrome test:e2e   # the extension in Chromium, on a mock calendar and a fake of its API
pnpm --filter @horizon-time/chrome typecheck
pnpm --filter @horizon-time/chrome package    # build/horizon-time-chrome-<version>.zip, for the Chrome Web Store
```

`test:e2e` needs Playwright's Chromium once:
`pnpm --filter @horizon-time/chrome exec playwright install chromium`. It
builds the extension itself, into a temporary directory rather than `dist/`,
pointed at a fake of Calendar's API on localhost, and runs it against a
stand-in for Calendar holding only the markup the extension relies on. So a
change to the content script still wants a look at the real Calendar, and a
change to what it asks of the API a try against the real one, signed in.

Some of that markup is assumed and not yet checked against Calendar itself:
the current-time line (a red rule at most 4 px tall in today's column), an
event chip's `data-eventid`, and the popover as a `[role="dialog"]`. If the
column hides itself with **Time zone** while the zones agree, or no card
appears beside an event, start there.

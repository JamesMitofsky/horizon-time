#!/usr/bin/env bash
# Vercel's "Ignored Build Step" for the site (wired up in apps/web/vercel.json).
# Exit 0 skips the deployment, anything else builds it.
#
# Skips only when every file changed since the last deployment lives in a
# project the site doesn't build from (the iOS app, the Apple Watch app, the
# Android app, the Garmin and Watchy watch faces, the Chrome extension, the
# call service, the App Store artwork).
# Written as "skip when nothing outside these paths changed" rather than
# "build when the site's paths changed", so a new shared directory deploys by
# default instead of silently never deploying.
#
# Compared against VERCEL_GIT_PREVIOUS_SHA — the commit of this branch's last
# deployment — rather than HEAD^, so a push of several commits whose last one
# only touches an app still deploys the site changes before it. If that commit
# isn't in Vercel's shallow clone, or there is no previous deployment, git
# fails, and a failure builds.
set -uo pipefail

SITE_INDEPENDENT='^apps/(ios|watch|android|garmin|watchy|chrome|call|app-store)/'

base="${VERCEL_GIT_PREVIOUS_SHA:-}"
[ -n "$base" ] || exit 1

changed="$(git diff --name-only "$base" HEAD)" || exit 1
[ -n "$changed" ] || exit 1

if grep -qv -E "$SITE_INDEPENDENT" <<<"$changed"; then
  exit 1
fi
echo "Only site-independent files changed since $base; skipping the site build."
exit 0

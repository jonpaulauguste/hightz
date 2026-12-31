#!/usr/bin/env bash
# Vercel's Ignored Build Step: exit 0 skips the build, exit 1 runs it.
#
# The snapshot job commits every three hours, and until this existed each of
# those commits was a full production deploy — about 270 a month, most of them
# publishing nothing but a CSV the site never reads. Snapshots still have to be
# committed (the transfer-rate data cannot be recovered later), but committing
# data and publishing the site are different jobs.
#
# So: skip a build when everything changed since the last successful deploy is
# snapshot data. Anything else — code, the daily export, the weekly refresh —
# builds as normal, and picks up the accumulated snapshots when it does.
#
# One exception. price_watch.json is recomputed with every snapshot, and FPL
# changes prices overnight (midnight UK time). A snapshot committed from 21:00
# UTC onwards is let through, so the price page is fresh before the changes
# land, and the 04:30 daily export freshens it again after them.
#
# Every uncertain case builds. A skipped deploy that should have happened is a
# stale site; an extra deploy is only a few megabytes.

set -uo pipefail

PUBLISH_FROM_HOUR_UTC=21

previous="${VERCEL_GIT_PREVIOUS_SHA:-}"

if [ -z "$previous" ]; then
  echo "No previous deployment to compare against: building."
  exit 1
fi

# Vercel clones shallowly. If the last deployed commit is out of reach, the
# diff cannot be trusted to be complete.
if ! git cat-file -e "${previous}^{commit}" 2>/dev/null; then
  echo "Previous deployment ${previous} is not in the clone: building."
  exit 1
fi

if ! changed="$(git diff --name-only "$previous" HEAD)"; then
  echo "git diff failed: building."
  exit 1
fi

if [ -z "$changed" ]; then
  echo "Nothing changed since ${previous}: skipping."
  exit 0
fi

while IFS= read -r path; do
  case "$path" in
    data/snapshots/* | data/exports/price_watch.json) ;;
    *)
      echo "Changed: ${path}: building."
      exit 1
      ;;
  esac
done <<<"$changed"

# The commit's own time, not the build's: a queued build should make the same
# decision whenever it happens to run.
hour="$(TZ=UTC git log -1 --format=%cd --date=format-local:%H HEAD)"

if [ "$((10#$hour))" -ge "$PUBLISH_FROM_HOUR_UTC" ]; then
  echo "Snapshot data only, committed at ${hour}:00 UTC: building the evening price watch."
  exit 1
fi

echo "Snapshot data only: skipping."
exit 0

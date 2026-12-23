#!/usr/bin/env bash
# Push a data job's commit, even if main moved while the job was running.
#
#     bash scripts/push_data.sh
#
# A PR merged mid-run makes a plain `git push` fail, which throws the whole
# refresh away. This replays the commit on top of the new main and tries
# again. If both changed the same lines the rebase stops and the job fails:
# mixing two versions of a data file would be worse than a missed refresh.
set -euo pipefail

# A function, so bash has read all of it before a rebase can change this file.
main() {
  local attempt
  for attempt in 1 2 3 4 5; do
    if git push; then
      return 0
    fi
    echo "Push $attempt failed; catching up with the remote."
    sleep "${PUSH_RETRY_SECONDS:-$((attempt * 3))}"
    git pull --rebase
  done
  git push
}

main
exit

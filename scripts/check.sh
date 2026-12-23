#!/usr/bin/env bash
# Single pre-commit entry point. Run manually any time: scripts/check.sh
set -e
cd "$(git rev-parse --show-toplevel)"
scripts/check-whats-new.sh
node scripts/check-html.js
node scripts/check-security.js
node tools/genre-map-layout.js --check >/dev/null
if git diff --cached --name-only | grep -q '^worker/'; then (cd worker && npm test --silent); fi
node scripts/test-manual-carry.js >/dev/null
node scripts/test-home-order.js >/dev/null
node scripts/test-blend-gains.js >/dev/null
node scripts/test-official-video.js >/dev/null
node scripts/test-first-play.js >/dev/null
node scripts/test-house-vibes.js >/dev/null
node scripts/test-move.js >/dev/null
node scripts/test-dj2-seek.js >/dev/null
node scripts/test-vibe-window.js >/dev/null
node scripts/test-vibe-window-chrome.js >/dev/null
node scripts/test-first-timer-start.js --no-browser >/dev/null
node scripts/test-comeback-email.js >/dev/null
node scripts/test-playlist-export.js >/dev/null
node scripts/test-flux-close.js >/dev/null
node scripts/test-art-swapper.js >/dev/null
node scripts/test-album-page.js >/dev/null
node scripts/test-decline-notsong.js >/dev/null
node scripts/test-user-lyrics.js >/dev/null
node scripts/test-uploads.js --no-browser >/dev/null
node scripts/test-radio-and-skip.js >/dev/null
node scripts/test-radio-now.js >/dev/null
node scripts/test-has-rules.js >/dev/null
node scripts/test-upgrade-prompt.js --no-browser >/dev/null

#!/usr/bin/env bash
# Sync this repo into the Safari port, build the macOS app (Debug, ad-hoc
# signed) and open it so Safari picks up the new extension.
#
# Usage: scripts/safari-build.sh [--no-open] [--poll-test]
#   --poll-test  lower the poll minimum to 10s and log the seconds
#                between polls (Develop > Web Extension Background Content);
#                poll times are also kept in storage.local "pollLog"
#   SAFARI_DIR overrides the Safari port location
#   (default: ../safari-adblock-fast next to this repo).
#
# Does not quit or restart Safari.
set -euo pipefail

SRC_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SAFARI_DIR="${SAFARI_DIR:-$(cd "$SRC_DIR/.." && pwd)/safari-adblock-fast}"
EXT_DIR="$SAFARI_DIR/extension"
PROJ_DIR="$SAFARI_DIR/AdBlock-Fast Controller"
SCHEME="AdBlock-Fast Controller (macOS)"
APP="$PROJ_DIR/build/Build/Products/Debug/AdBlock-Fast Controller.app"

OPEN_APP=1
POLL_TEST=0
for arg in "$@"; do
	case "$arg" in
		--no-open) OPEN_APP=0 ;;
		--poll-test) POLL_TEST=1 ;;
		*) echo "Unknown option: $arg" >&2; exit 2 ;;
	esac
done

[[ -d "$PROJ_DIR" ]] || { echo "Xcode project not found: $PROJ_DIR" >&2; exit 1; }

echo "==> Syncing $SRC_DIR -> $EXT_DIR"
mkdir -p "$EXT_DIR"
rsync -a --delete \
	--exclude .git --exclude .github --exclude design --exclude scripts \
	--exclude .DS_Store \
	"$SRC_DIR/" "$EXT_DIR/"

if (( POLL_TEST )); then
	echo "==> Poll test: minimum 10s, logging poll intervals"
	sed -i '' 's|const POLL_INTERVAL_MIN = 30;|const POLL_INTERVAL_MIN = 10;|' "$EXT_DIR/lib/state.js"
	sed -i '' 's|^async function pollStatus() {$|let lastPollAt = 0;\
async function pollStatus() {\
	const now = Date.now();\
	console.log("[poll-test] " + new Date(now).toLocaleTimeString() + (lastPollAt ? " +" + Math.round((now - lastPollAt) / 1000) + "s" : " (first since load)"));\
	lastPollAt = now;\
	chrome.storage.local.get({ pollLog: [] }).then((r) => chrome.storage.local.set({ pollLog: r.pollLog.concat(now).slice(-100) }));|' "$EXT_DIR/background.js"
	grep -q "const POLL_INTERVAL_MIN = 10;" "$EXT_DIR/lib/state.js" \
		&& grep -q "poll-test" "$EXT_DIR/background.js" \
		|| { echo "poll test patch failed" >&2; exit 1; }
fi

echo "==> Building $SCHEME (Debug)"
cd "$PROJ_DIR"
xcodebuild \
	-scheme "$SCHEME" \
	-configuration Debug \
	-derivedDataPath build \
	CODE_SIGN_IDENTITY=- \
	CODE_SIGN_STYLE=Manual \
	DEVELOPMENT_TEAM= \
	-quiet \
	build

[[ -d "$APP" ]] || { echo "Built app not found: $APP" >&2; exit 1; }
echo "==> Built $APP"

if (( OPEN_APP )); then
	open "$APP"
fi

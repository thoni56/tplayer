#!/bin/bash
# Build and publish a release to GitHub.
# Uses GH_TOKEN if already set, otherwise reads it from ~/.gh_release_token,
# so the token only lives in this process and not in the interactive shell.
set -e
: "${GH_TOKEN:=$(cat ~/.gh_release_token 2>/dev/null)}"
export GH_TOKEN
bash check-token.sh
npx vue-cli-service electron:build --publish always

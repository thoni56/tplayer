#!/bin/bash
if ! curl -sf -H "Authorization: token $GH_TOKEN" https://api.github.com/user > /dev/null; then
  echo "Error: GH_TOKEN is invalid or missing"
  exit 1
fi

#!/usr/bin/env bash
set -euo pipefail

# pnpm exits 1 both for vulnerabilities and some registry errors.
status=0
raw=$(npm exec --yes --package pnpm@10.30.0 -- pnpm audit --prod --json) || status=$?
if (( status > 1 )); then exit "$status"; fi

report=$(jq -ce --argjson status "$status" '
  .metadata as $m | $m.vulnerabilities as $v |
  if .error or (.advisories | type != "object") or
     ($m.totalDependencies | type != "number" or . <= 0) or
     ([$v.info,$v.low,$v.moderate,$v.high,$v.critical] | any(type != "number" or . < 0)) or
     ((.advisories | length > 0) != (($v | add) > 0)) or
     ($status != 0 and (.advisories | length == 0))
  then error("Invalid or incomplete production audit")
  else {
    dependencies: $m.totalDependencies,
    counts: $v,
    advisories: (.advisories | length),
    top: ([.advisories[] | {module_name,severity,title,url,patched_versions,
      findings: [.findings[] | {version,paths: .paths[:3]}]}]
      | sort_by(.severity | {critical:0,high:1,moderate:2,low:3,info:4}[.]) | .[:12])
  } end
' <<< "$raw")

jq -r '"## Production dependency audit\n\nChecked \(.dependencies) dependencies. Found \(.advisories) advisories.\n",
  (.counts | "Critical: \(.critical) · High: \(.high) · Moderate: \(.moderate) · Low: \(.low) · Info: \(.info)")' \
  <<< "$report" >> "$GITHUB_STEP_SUMMARY"
echo "report=$report" >> "$GITHUB_OUTPUT"
echo "count=$(jq .advisories <<< "$report")" >> "$GITHUB_OUTPUT"

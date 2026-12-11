#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."
project_ref="${SUPABASE_PROJECT_REF:-}"
if [[ -z "$project_ref" && -f supabase/project-ref.local ]]; then
  project_ref="$(tr -d '[:space:]' < supabase/project-ref.local)"
fi
if [[ -z "$project_ref" ]]; then
  echo "SUPABASE_PROJECT_REF is required (or create the ignored supabase/project-ref.local file)." >&2
  exit 2
fi

supabase functions deploy recommendations movie-search --project-ref "$project_ref" --use-api --yes

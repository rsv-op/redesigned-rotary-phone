#!/usr/bin/env bash
# Build hook used by GitHub Actions (and runnable locally).
# Add your application source to this repository and adjust this script as needed.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

OUT="dist"
rm -rf "$OUT"
mkdir -p "$OUT"

echo "==> Building in $ROOT"

if [[ -f package.json ]]; then
  echo "==> Detected Node.js project"
  if [[ -f package-lock.json ]]; then
    npm ci
  elif [[ -f yarn.lock ]]; then
    yarn install --frozen-lockfile
  elif [[ -f pnpm-lock.yaml ]]; then
    pnpm install --frozen-lockfile
  else
    npm install
  fi

  npm run build --if-present

  for dir in dist build out; do
    if [[ -d "$dir" && "$dir" != "$OUT" ]]; then
      cp -a "$dir/." "$OUT/"
      break
    fi
  done

elif [[ -f pyproject.toml || -f setup.py ]]; then
  echo "==> Detected Python project"
  python3 -m pip install --upgrade build
  python3 -m build --outdir "$OUT"

elif [[ -f Cargo.toml ]]; then
  echo "==> Detected Rust project"
  cargo build --release
  for artifact in target/release/*; do
    if [[ -f "$artifact" && -x "$artifact" ]]; then
      cp "$artifact" "$OUT/"
    fi
  done

elif [[ -f go.mod ]]; then
  echo "==> Detected Go project"
  go build -o "$OUT/" ./...

elif [[ -f index.html ]]; then
  echo "==> Detected static web project"
  shopt -s nullglob
  for item in "$ROOT"/* "$ROOT"/.*; do
    base="$(basename "$item")"
    case "$base" in
      .|..|.git|.github|scripts|dist|.gitignore) continue ;;
    esac
    cp -a "$item" "$OUT/"
  done

else
  echo "==> No application source detected yet; producing a placeholder package."
  cat > "$OUT/README.txt" <<'EOF'
This package was produced by the empty starter pipeline.

Add your application source to this repository and update scripts/build.sh so
that it places the finished build output in the dist/ directory. GitHub Actions
will then package dist/ as a downloadable .zip and .tar.gz, and attach both to
a GitHub Release when you push a v* tag.
EOF
fi

echo "==> Contents of $OUT:"
find "$OUT" -maxdepth 2 | sort

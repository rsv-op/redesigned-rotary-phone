# redesigned-rotary-phone

Clean repository ready for a new application, with a GitHub Actions pipeline that builds the app and publishes downloadable packages.

## How the build works

1. Add your application source to this repository.
2. `scripts/build.sh` detects common project types (Node.js, Python, Rust, Go, or a static `index.html` site) and builds them, or you can edit the script to run your own build commands.
3. The script must leave the finished, ready-to-run output in `dist/`.
4. `.github/workflows/build.yml` runs on every push, pull request, and manual trigger (`Run workflow` in the Actions tab). It packages `dist/` into a `.zip` and `.tar.gz` and uploads them as downloadable workflow artifacts.
5. Pushing a version tag such as `v1.0.0` additionally creates a GitHub Release with both archives attached, so they can be downloaded from the Releases page.

## Build locally

```bash
bash scripts/build.sh
```

The generated `dist/` directory is ignored by Git; only source files should be committed.

## Downloading a build

- **Latest tagged release:** open the repository's **Releases** page and download the `.zip` or `.tar.gz`.
- **Any branch or manual run:** open **Actions → Build and publish**, select a run, and download the build artifact from the run summary.
- **Via `gh`:** `gh release download <tag>` or `gh run download <run-id>`.

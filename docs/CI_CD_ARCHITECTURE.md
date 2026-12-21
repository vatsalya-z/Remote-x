# RemoteX — CI/CD & Semantic Release Architecture

- **Continuous Integration:** [.github/workflows/ci.yml](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/.github/workflows/ci.yml)
- **Release Automation:** [.github/workflows/release.yml](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/.github/workflows/release.yml)

## Workflows
1. **`ci.yml` (PR & `main`/`develop` pushes)**:
   - Runs ESLint, Prettier format verification, TypeScript `typecheck`, full `pnpm build` (including `@remotex/web`, `@remotex/dashboard`, `@remotex/admin`, `@remotex/api`, `@remotex/desktop`), Vitest suites, `pnpm audit --prod` reporting, Rust `fmt`/`clippy -D warnings`/`test --workspace` on `ubuntu-latest`, `macos-latest`, and `windows-latest`, plus isolated Phase 1 PoC compilation checks.
2. **`release.yml` (Semantic tag `v*` or manual dispatch)**:
   - Native runners for `windows-x86_64` (`x86_64-pc-windows-msvc`), `macos-arm64` (`aarch64-apple-darwin`), and `linux-x86_64` (`x86_64-unknown-linux-gnu`).
   - Invokes OS-native Tauri bundle targets, guards optional signing/notarization environment secrets via GitHub Secrets without echoing credentials, generates `SHA256SUMS-<target>.txt`, and uploads artifacts.
- **Honesty Policy**: GitHub Actions runner builds confirm artifact packaging & compilation only; cross-platform OS runtime QA requires physical hardware test runs.

# pix-static-brcode

This TypeScript library generates, parses, and validates Brazilian Pix static BR Code payloads. It ships CommonJS and ESM builds and has no runtime dependencies.

## Development

- Use the Node.js version in `.nvmrc` for development. The package declares its consumer Node.js minimum in `package.json`.
- Run `npm ci`, `npm test`, `npm run typecheck`, and `npm run build` to verify changes.
- The public API and TLV logic live in `src/index.ts`. The UTF-8 CRC implementation lives in `src/crc16.ts`. Regression tests live in `test/index.test.ts`.
- Regenerate `src/municipalities.ts` from the IBGE API with `npm run update:municipalities`. Keep the generator and runtime city projections consistent.
- For Pix format changes, check the relevant Banco Central references in `README.md` and use an independent payload or checksum when testing interoperability.

## Releases

- Record user-facing changes under **Unreleased** in `CHANGELOG.md`. When cutting a release, move those entries to the dated version section.
- Verify matching versions in `package.json`, `package-lock.json`, and the intended `vX.Y.Z` tag. Check the package contents with `npm pack --dry-run`.
- Tag pushes trigger `.github/workflows/release.yml` in the tagged commit. The workflow uses npm Trusted Publishing (OIDC). The npm-side trust configuration is maintained in the package settings.
- When diagnosing a failed release, inspect the tagged workflow and use `gh run view <run-id> --log-failed`. Check OIDC status in npm package settings when publication authentication fails.
- Verify the public npm version with `npm view @thiagoprazeres/pix-static-brcode dist-tags` and the GitHub release with `gh release view <tag>`. A tag, a public npm package, and a published GitHub release are separate states.

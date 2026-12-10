# Changelog

## Unreleased

### Changed

- GitHub Actions now uses npm Trusted Publishing (OIDC) for releases triggered by version tags.

## [1.1.0] - 2026-12-10

### Added

- Bundled the IBGE municipality list, exposed the original and projected city data, and added a command to refresh the list.
- Exported BR Code field limits and helpers for Pix key normalization, description and reference label projection, and receiver city validation.

### Changed

- Generation normalizes receiver fields and common Pix key masks, enforces BR Code limits, and fits the optional description into the space left by the Pix key.
- The parser validates field lengths, amount format, reference label, and the projected receiver city. Custom city labels that do not match the bundled list may now be rejected.
- Updated the development and CI toolchain to Node.js 26, TypeScript 7, tsup 9, and Vitest 5. The package still supports Node.js 18 and later.

### Fixed

- Canonicalized city names that are truncated at a space so they remain valid through generation and parsing.
- Preserved complete Unicode characters when truncating descriptions and computed CRC-16 over UTF-8 bytes. Regenerate older payloads with non-ASCII descriptions if their checksum fails validation.

## [1.0.1] - 2026-04-08

### Changed

- Moved package metadata to the standalone repository and included the README and license in the npm distribution.
- Declared Node.js 18 as the minimum supported version.

## [1.0.0] - 2026-04-08

- Initial npm release with static Pix BR Code generation, parsing, and CRC-16 validation.

[1.1.0]: https://github.com/thiagoprazeres/pix-static-brcode/releases/tag/v1.1.0
[1.0.1]: https://www.npmjs.com/package/@thiagoprazeres/pix-static-brcode/v/1.0.1
[1.0.0]: https://www.npmjs.com/package/@thiagoprazeres/pix-static-brcode/v/1.0.0

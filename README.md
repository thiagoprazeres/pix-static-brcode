# @thiagoprazeres/pix-static-brcode

[![npm](https://img.shields.io/npm/v/@thiagoprazeres/pix-static-brcode)](https://www.npmjs.com/package/@thiagoprazeres/pix-static-brcode)
[![license](https://img.shields.io/npm/l/@thiagoprazeres/pix-static-brcode)](./LICENSE)

Generate, parse and validate Brazilian Pix **static BR Code** (EMV QRCPS-MPM) — CRC-16/CCITT included, zero runtime dependencies.

Implements the [Manual do BR Code](https://www.bcb.gov.br/content/estabilidadefinanceira/ativosdosite/Manual%20do%20BR%20Code.pdf) and [Manual de Padrões para Iniciação do Pix](https://www.bcb.gov.br/content/estabilidadefinanceira/pix/Regulamento_Pix/II_ManualdePadroesparaIniciacaodoPix.pdf) published by BACEN.

## Install

```bash
npm install @thiagoprazeres/pix-static-brcode
```

## Usage

### Generate

```ts
import {
  generateStaticBrCode,
  projectReceiverName,
  projectCity,
  buildBrCodeRef,
} from '@thiagoprazeres/pix-static-brcode';

const payload = generateStaticBrCode({
  pixKey: '11999998888',
  receiverName: projectReceiverName('João da Silva'),  // → 'JOAO DA SILVA'
  receiverCity: projectCity('São Paulo'),               // → 'SAO PAULO'
  referenceLabel: buildBrCodeRef(crypto.randomUUID()),
  amount: 99.90,
  description: 'Pedido #1234',
});
// → '000201...<EMV payload>...6304XXXX'
```

`generateStaticBrCode` applies the Pix/BR Code projections before encoding: it trims strings, projects
`receiverName`, `receiverCity`, `referenceLabel` and `description`, truncates fields with BACEN limits,
and rejects values that cannot be safely fixed, such as an empty/overlong Pix key or invalid amount.
`receiverCity` must match a Brazilian municipality from the bundled IBGE list after projection.

### Parse

```ts
import { parseStaticBrCode } from '@thiagoprazeres/pix-static-brcode';

const parsed = parseStaticBrCode(payload);
// {
//   pixKey: '11999998888',
//   receiverName: 'JOAO DA SILVA',
//   receiverCity: 'SAO PAULO',
//   referenceLabel: '...',
//   amount: 99.90,
//   description: 'Pedido #1234'
// }
```

Throws `Error` if the payload is malformed or the **CRC-16 checksum is invalid**.

### Validate

```ts
import { validateCrc16, isValidBrCode } from '@thiagoprazeres/pix-static-brcode';

validateCrc16(payload); // true / false — checksum only
isValidBrCode(payload); // true / false — full validation, never throws
```

## API

### `generateStaticBrCode(params: BrCodeParams): string`

Generates a static Pix BR Code EMV payload with CRC-16/CCITT checksum.

```ts
interface BrCodeParams {
  pixKey: string;         // trimmed, CPF/CNPJ masks removed, 1..77 chars
  receiverName: string;   // projected to no accents, uppercase, max 25
  receiverCity: string;   // projected to max 15 and validated against Brazilian municipalities
  referenceLabel: string; // alphanumeric txid, max 25; empty projection becomes ***
  amount?: number;        // finite non-negative BRL, formatted with 2 decimals, max 13 chars
  description?: string;   // trimmed, max 72, and shortened further if the Pix key needs room
}
```

Throws `Error` if a required field is empty after normalization, if `receiverCity` does not project to a
Brazilian municipality accepted by Pix field `60`, if `pixKey` is outside `1..77`, or if `amount` cannot
fit BR Code field `54`.

### BACEN field limits applied

| Field | Limit | Behavior |
|-------|-------|----------|
| `26/01` Pix key | `1..77` | trimmed, CPF/CNPJ masks removed, validated and never truncated |
| `26/02` infoAdicional | `1..72` | trimmed and truncated; may be shortened further so field `26` stays <= `99` |
| `54` Transaction Amount | `1..13` | formatted as decimal BRL and validated |
| `59` Merchant Name | `1..25` | projected with `projectReceiverName` |
| `60` Merchant City | `1..15` | projected with `projectCity` and checked against municipalities |
| `62/05` Reference Label / txid | `1..25` | projected to ASCII alphanumeric; empty becomes `***` |

### `parseStaticBrCode(payload: string): ParsedBrCode`

Parses a static BR Code payload. Validates CRC-16 before parsing. Throws on invalid input.

```ts
interface ParsedBrCode {
  pixKey: string;
  receiverName: string;
  receiverCity: string;
  referenceLabel?: string;
  amount?: number;
  description?: string;
}
```

### `validateCrc16(payload: string): boolean`

Returns `true` if the last 4 chars match the CRC-16/CCITT checksum of the rest. Never throws.

### `isValidBrCode(payload: string): boolean`

Full validation (CRC + required fields). Never throws.

### Projections

```ts
normalizePixKey(pixKey: string): string
// Trim, remove CPF/CNPJ masks, normalize +55 phone masks and enforce length 1..77.

projectReceiverName(name: string): string
// Remove accents, strip non-alphanumeric, uppercase, truncate to 25 chars

projectCity(city: string): string
// Remove accents, strip non-alphanumeric, uppercase, truncate to 15 chars

projectDescription(description: string): string
// Trim and truncate the optional Pix infoAdicional to 72 chars

projectReferenceLabel(referenceLabel: string): string
// Remove accents, keep only letters/digits, truncate to 25 chars, fallback to ***

isValidReceiverCity(city: string): boolean
// True when projectCity(city) is in the bundled Brazilian municipality list

assertValidReceiverCity(city: string): void
// Throws when projectCity(city) is not a valid Brazilian municipality

buildBrCodeRef(id: string): string
// Strip hyphens from UUID, uppercase, truncate to 25 chars
```

### Brazilian municipalities

The package bundles the official municipality list from the IBGE Localidades API and exports:

```ts
BRAZILIAN_MUNICIPALITIES
// [{ code: '3550308', uf: 'SP', name: 'São Paulo', receiverCity: 'SAO PAULO' }, ...]

BRAZILIAN_RECEIVER_CITIES
// Unique projected values accepted for Pix receiverCity / EMV field 60
```

Refresh the generated list with:

```bash
npm run update:municipalities
```

## EMV field map

| Tag | Field | Value |
|-----|-------|-------|
| `00` | Payload Format Indicator | `01` |
| `26` | Merchant Account Info | `br.gov.bcb.pix` + key + description |
| `52` | Merchant Category Code | `0000` |
| `53` | Transaction Currency | `986` (BRL) |
| `54` | Transaction Amount | omitted if open-value |
| `58` | Country Code | `BR` |
| `59` | Merchant Name | projected receiver name |
| `60` | Merchant City | projected city |
| `62/05` | Reference Label | charge reference |
| `63` | CRC-16/CCITT | 4-char hex checksum |

## Motivation

Generating a valid Pix static BR Code requires correct EMV TLV encoding, specific field ordering, string normalization per BACEN spec, and a CRC-16/CCITT checksum. No standalone, zero-dependency package covered all three aspects (generation, parsing, and CRC validation) before this one.

## Scope

- Generates static Pix BR Code payloads per BACEN spec
- Parses static BR Code payloads back to structured objects
- Validates CRC-16/CCITT checksums
- Normalizes receiver name, city, and reference label per spec
- Validates receiver city against Brazilian municipalities from IBGE
- Applies Pix/BR Code field limits during generation

## Out of scope

- Does **not** generate QR Code images (use a QR library on top)
- Does **not** validate Pix key format semantically (CPF checksum, email format, etc.), beyond BR Code length/mask normalization
- Does **not** handle dynamic BR Code / Pix cobrança com vencimento
- Does **not** make any network requests

## References

- [Manual do BR Code (BACEN)](https://www.bcb.gov.br/content/estabilidadefinanceira/ativosdosite/Manual%20do%20BR%20Code.pdf)
- [Manual de Padrões para Iniciação do Pix (BACEN)](https://www.bcb.gov.br/content/estabilidadefinanceira/pix/Regulamento_Pix/II_ManualdePadroesparaIniciacaodoPix.pdf)
- [API de Localidades do IBGE](https://servicodados.ibge.gov.br/api/docs/localidades)
- [CRC-16 validation discussion — bacen/pix-api #189](https://github.com/bacen/pix-api/issues/189)

## License

[Apache 2.0](./LICENSE)

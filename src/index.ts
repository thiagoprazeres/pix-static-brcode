import { crc16 } from './crc16.js';
import { BRAZILIAN_RECEIVER_CITIES } from './municipalities.js';

export {
  BRAZILIAN_MUNICIPALITIES,
  BRAZILIAN_RECEIVER_CITIES,
  IBGE_MUNICIPALITIES_ENDPOINT,
  type BrazilianMunicipality,
} from './municipalities.js';

export const BR_CODE_LIMITS = {
  tlvValue: 99,
  pixKey: 77,
  receiverName: 25,
  receiverCity: 15,
  referenceLabel: 25,
  description: 72,
  amount: 13,
} as const;

const PIX_GUI = 'br.gov.bcb.pix';
const ALPHANUMERIC_SPACE = /[^A-Za-z0-9 ]/g;
const ALPHANUMERIC = /[^A-Za-z0-9]/g;
const MASKED_DOCUMENT_KEY = /^[\d\s./-]+$/;
const MASKED_INTERNATIONAL_PHONE_KEY = /^\+[\d\s().-]+$/;

// ─── Helpers ────────────────────────────────────────────────────────────────

function field(id: string, value: string): string {
  if (!/^\d{2}$/.test(id)) {
    throw new Error(`Invalid BR Code field id: "${id}". Field ids must have 2 digits.`);
  }

  const length = Array.from(value).length;
  if (length === 0) {
    throw new Error(`Invalid BR Code field ${id}: value must not be empty.`);
  }

  if (length > BR_CODE_LIMITS.tlvValue) {
    throw new Error(
      `Invalid BR Code field ${id}: value has ${length} characters, maximum is ${BR_CODE_LIMITS.tlvValue}.`,
    );
  }

  return `${id}${String(length).padStart(2, '0')}${value}`;
}

function parseField(payload: string[], pos: number): { id: string; value: string; next: number } | null {
  if (pos + 4 > payload.length) return null;
  const id = payload.slice(pos, pos + 2).join('');
  const len = parseInt(payload.slice(pos + 2, pos + 4).join(''), 10);
  if (isNaN(len) || pos + 4 + len > payload.length) return null;
  return { id, value: payload.slice(pos + 4, pos + 4 + len).join(''), next: pos + 4 + len };
}

function assertLength(fieldName: string, value: string, min: number, max: number): void {
  const length = Array.from(value).length;
  if (length < min || length > max) {
    throw new Error(
      `Invalid ${fieldName}: value has ${length} characters, expected ${min}..${max}.`,
    );
  }
}

function assertNotEmptyAfterProjection(fieldName: string, value: string): void {
  if (value.length === 0) {
    throw new Error(`Invalid ${fieldName}: empty after normalization.`);
  }
}

// ─── Projections ─────────────────────────────────────────────────────────────

export function removeAccents(str: string): string {
  return str.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

export function normalizePixKey(pixKey: string): string {
  const trimmed = pixKey.trim();
  const digits = trimmed.replace(/\D/g, '');
  const normalized =
    MASKED_DOCUMENT_KEY.test(trimmed) && (digits.length === 11 || digits.length === 14)
      ? digits
      : MASKED_INTERNATIONAL_PHONE_KEY.test(trimmed)
        ? `+${digits}`
        : trimmed;

  assertLength('Pix key', normalized, 1, BR_CODE_LIMITS.pixKey);
  return normalized;
}

/**
 * Normalizes a receiver name to BR Code spec:
 * removes accents and non-alphanumeric chars, uppercases, truncates to 25 chars.
 */
export function projectReceiverName(name: string): string {
  return removeAccents(name)
    .replace(ALPHANUMERIC_SPACE, '')
    .trim()
    .substring(0, BR_CODE_LIMITS.receiverName)
    .toUpperCase();
}

/**
 * Normalizes a city to BR Code spec:
 * removes accents and non-alphanumeric chars, uppercases, truncates to 15 chars.
 */
export function projectCity(city: string): string {
  return removeAccents(city)
    .replace(ALPHANUMERIC_SPACE, '')
    .trim()
    .substring(0, BR_CODE_LIMITS.receiverCity)
    .trimEnd()
    .toUpperCase();
}

/**
 * Normalizes the static QR Code additional information field (26/02).
 *
 * The field accepts free text but is limited to 72 characters by Pix. During
 * generation it can be shortened further to keep Merchant Account Info <= 99.
 */
export function projectDescription(description: string): string {
  return Array.from(description.trim().replace(/[\uD800-\uDFFF]/gu, '\uFFFD'))
    .slice(0, BR_CODE_LIMITS.description)
    .join('');
}

/**
 * Normalizes the static QR Code transaction identifier (62/05).
 *
 * Pix allows only letters and decimal digits for txid. Empty values are encoded
 * as "***", the EMV placeholder for "no merchant-defined reference".
 */
export function projectReferenceLabel(referenceLabel: string): string {
  return (
    removeAccents(referenceLabel).trim().replace(ALPHANUMERIC, '').substring(0, BR_CODE_LIMITS.referenceLabel) || '***'
  );
}

const VALID_RECEIVER_CITIES = new Set<string>(BRAZILIAN_RECEIVER_CITIES);

/**
 * Returns `true` when the value projects to a Brazilian municipality accepted by Pix field 60.
 *
 * The comparison uses `projectCity`, because BR Code stores merchant city without accents,
 * in uppercase and truncated to 15 characters.
 */
export function isValidReceiverCity(city: string): boolean {
  const projected = projectCity(city);
  return projected.length > 0 && VALID_RECEIVER_CITIES.has(projected);
}

/**
 * Throws when the value is not a Brazilian municipality after BR Code projection.
 */
export function assertValidReceiverCity(city: string): void {
  if (!isValidReceiverCity(city)) {
    throw new Error(
      `Invalid receiver city: "${city}". Use a Brazilian municipality projected with projectCity(...).`,
    );
  }
}

/**
 * Builds a BR Code reference label from a UUID or similar ID.
 * Strips hyphens and truncates to 25 alphanumeric chars, uppercased.
 */
export function buildBrCodeRef(id: string): string {
  return removeAccents(id)
    .replace(/-/g, '')
    .replace(ALPHANUMERIC, '')
    .substring(0, BR_CODE_LIMITS.referenceLabel)
    .toUpperCase();
}

function fitDescriptionToMerchantAccountInfo(baseMerchantAccountInfo: string, description: string): string | undefined {
  const projected = projectDescription(description);
  if (!projected) return undefined;

  const available = BR_CODE_LIMITS.tlvValue - Array.from(baseMerchantAccountInfo).length - 4;
  if (available <= 0) return undefined;

  return Array.from(projected).slice(0, available).join('');
}

function formatAmount(amount: number): string {
  if (!Number.isFinite(amount) || amount < 0) {
    throw new Error('Invalid amount: expected a finite non-negative number.');
  }

  const formatted = amount.toFixed(2);
  assertLength('amount', formatted, 1, BR_CODE_LIMITS.amount);
  return formatted;
}

function parseAmountValue(value: string): number {
  assertLength('amount', value, 1, BR_CODE_LIMITS.amount);
  if (!/^\d+(?:\.\d{1,2})?$/.test(value)) {
    throw new Error('Invalid amount: expected digits with optional dot decimal separator.');
  }

  return Number(value);
}

function assertParsedReferenceLabel(referenceLabel: string): void {
  if (referenceLabel === '***') return;

  assertLength('reference label', referenceLabel, 1, BR_CODE_LIMITS.referenceLabel);
  if (/[^A-Za-z0-9]/.test(referenceLabel)) {
    throw new Error('Invalid reference label: Pix txid allows only letters and decimal digits.');
  }
}

// ─── Generation ──────────────────────────────────────────────────────────────

export interface BrCodeParams {
  /** Pix key (CPF, CNPJ, email, phone or EVP). Trimmed and limited to 77 chars. */
  pixKey: string;
  /** Receiver name. Projected to no accents, uppercase, alphanumeric/spaces, max 25 chars. */
  receiverName: string;
  /** Receiver city — Brazilian municipality; projected and validated before BR Code generation. */
  receiverCity: string;
  /** Reference label (field 62, sub-field 05). Trimmed, alphanumeric, max 25 chars. */
  referenceLabel: string;
  /** Amount in BRL. Formatted to 2 decimal places, max 13 chars. Omit for open-value. */
  amount?: number | undefined;
  /** Optional message. Trimmed and truncated to Pix/BR Code limits. */
  description?: string | undefined;
}

/**
 * Generates a static Pix BR Code payload (EMV QRCPS-MPM) with CRC-16/CCITT checksum.
 *
 * @see https://www.bcb.gov.br/content/estabilidadefinanceira/ativosdosite/Manual%20do%20BR%20Code.pdf
 */
export function generateStaticBrCode(params: BrCodeParams): string {
  const { pixKey, receiverName, receiverCity, referenceLabel, amount, description } = params;
  const normalizedPixKey = normalizePixKey(pixKey);
  const projectedReceiverName = projectReceiverName(receiverName);
  const projectedReceiverCity = projectCity(receiverCity);
  const label = projectReferenceLabel(referenceLabel);
  const formattedAmount = amount !== undefined ? formatAmount(amount) : undefined;

  assertNotEmptyAfterProjection('receiver name', projectedReceiverName);
  assertValidReceiverCity(projectedReceiverCity);

  const merchantAccountInfoFields = [
    field('00', PIX_GUI),
    field('01', normalizedPixKey),
  ];

  const fittedDescription =
    description !== undefined ? fitDescriptionToMerchantAccountInfo(merchantAccountInfoFields.join(''), description) : undefined;

  if (fittedDescription) {
    merchantAccountInfoFields.push(field('02', fittedDescription));
  }

  const merchantAccountInfo = field('26', merchantAccountInfoFields.join(''));

  const additionalDataField = field('62', field('05', label));

  const parts = [
    field('00', '01'),
    merchantAccountInfo,
    field('52', '0000'),
    field('53', '986'),
    ...(formattedAmount ? [field('54', formattedAmount)] : []),
    field('58', 'BR'),
    field('59', projectedReceiverName),
    field('60', projectedReceiverCity),
    additionalDataField,
    '6304',
  ];

  const payload = parts.join('');
  const checksum = crc16(payload);
  return payload + checksum;
}

// ─── Parse ───────────────────────────────────────────────────────────────────

export interface ParsedBrCode {
  pixKey: string;
  receiverName: string;
  receiverCity: string;
  referenceLabel?: string;
  amount?: number;
  description?: string;
}

/**
 * Parses a static Pix BR Code payload and returns its fields.
 * Validates CRC-16 checksum before parsing.
 *
 * @throws {Error} if the payload is malformed or the CRC-16 checksum is invalid
 */
export function parseStaticBrCode(payload: string): ParsedBrCode {
  if (!payload || payload.length < 4) {
    throw new Error('Invalid BR Code: payload too short');
  }

  if (!validateCrc16(payload)) {
    throw new Error('Invalid BR Code: CRC-16 checksum mismatch');
  }

  const body = Array.from(payload.slice(0, -4));
  let pixKey: string | undefined;
  let receiverName: string | undefined;
  let receiverCity: string | undefined;
  let referenceLabel: string | undefined;
  let amount: number | undefined;
  let description: string | undefined;

  let pos = 0;
  while (pos < body.length) {
    const f = parseField(body, pos);
    if (!f) break;
    pos = f.next;

    if (f.id === '26') {
      // Merchant Account Info: parse sub-fields
      const subFields = Array.from(f.value);
      let subPos = 0;
      while (subPos < subFields.length) {
        const sub = parseField(subFields, subPos);
        if (!sub) break;
        subPos = sub.next;
        if (sub.id === '01') pixKey = sub.value;
        if (sub.id === '02') description = sub.value;
      }
    } else if (f.id === '54') {
      amount = parseAmountValue(f.value);
    } else if (f.id === '59') {
      receiverName = f.value;
    } else if (f.id === '60') {
      receiverCity = f.value;
    } else if (f.id === '62') {
      // Additional Data Field: parse sub-field 05 (reference label)
      const subFields = Array.from(f.value);
      let subPos = 0;
      while (subPos < subFields.length) {
        const sub = parseField(subFields, subPos);
        if (!sub) break;
        subPos = sub.next;
        if (sub.id === '05') referenceLabel = sub.value;
      }
    }
  }

  if (!pixKey) throw new Error('Invalid BR Code: missing Pix key (field 26/01)');
  if (!receiverName) throw new Error('Invalid BR Code: missing receiver name (field 59)');
  if (!receiverCity) throw new Error('Invalid BR Code: missing receiver city (field 60)');

  assertLength('Pix key', pixKey, 1, BR_CODE_LIMITS.pixKey);
  assertLength('receiver name', receiverName, 1, BR_CODE_LIMITS.receiverName);
  assertLength('receiver city', receiverCity, 1, BR_CODE_LIMITS.receiverCity);
  assertValidReceiverCity(receiverCity);

  if (referenceLabel !== undefined) {
    assertParsedReferenceLabel(referenceLabel);
  }

  if (description !== undefined) {
    assertLength('description', description, 1, BR_CODE_LIMITS.description);
  }

  return {
    pixKey,
    receiverName,
    receiverCity,
    ...(referenceLabel !== undefined && referenceLabel !== '***' ? { referenceLabel } : {}),
    ...(amount !== undefined ? { amount } : {}),
    ...(description !== undefined ? { description } : {}),
  };
}

// ─── Validation ──────────────────────────────────────────────────────────────

/**
 * Returns `true` if the CRC-16/CCITT checksum of the payload is valid.
 * The last 4 chars must match the CRC of everything before them.
 */
export function validateCrc16(payload: string): boolean {
  if (payload.length < 4) return false;
  const body = payload.slice(0, -4);
  const expected = payload.slice(-4).toUpperCase();
  return crc16(body) === expected;
}

/**
 * Returns `true` if the payload is a valid static Pix BR Code (format + CRC + required fields).
 * Never throws.
 */
export function isValidBrCode(payload: string): boolean {
  try {
    parseStaticBrCode(payload);
    return true;
  } catch {
    return false;
  }
}

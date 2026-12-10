import { describe, it, expect } from 'vitest';
import {
  generateStaticBrCode,
  parseStaticBrCode,
  validateCrc16,
  isValidBrCode,
  projectReceiverName,
  projectCity,
  buildBrCodeRef,
  isValidReceiverCity,
  assertValidReceiverCity,
  normalizePixKey,
  projectDescription,
  projectReferenceLabel,
  BR_CODE_LIMITS,
  BRAZILIAN_MUNICIPALITIES,
  BRAZILIAN_RECEIVER_CITIES,
} from '../src/index.js';

const BASE = {
  pixKey: '12345678901',
  receiverName: 'JOAO DA SILVA',
  receiverCity: 'SAO PAULO',
  referenceLabel: 'REF123',
};

describe('generateStaticBrCode', () => {
  it('generates valid BR Code with mandatory fields', () => {
    const payload = generateStaticBrCode(BASE);
    expect(payload).toContain('br.gov.bcb.pix');
    expect(payload).toContain('12345678901');
    expect(payload).toContain('JOAO DA SILVA');
    expect(payload).toContain('SAO PAULO');
    expect(payload).toContain('REF123');
  });

  it('starts with payload format indicator 000201', () => {
    expect(generateStaticBrCode(BASE).startsWith('000201')).toBe(true);
  });

  it('ends with 4-char CRC-16 checksum', () => {
    expect(generateStaticBrCode(BASE).slice(-4)).toMatch(/^[0-9A-F]{4}$/);
  });

  it('includes amount field (54) when provided', () => {
    expect(generateStaticBrCode({ ...BASE, amount: 100.5 })).toContain('5406100.50');
  });

  it('omits amount field when not provided', () => {
    expect(generateStaticBrCode(BASE)).not.toMatch(/54\d{2}\d+\.\d{2}/);
  });

  it('includes description in merchant account info', () => {
    expect(generateStaticBrCode({ ...BASE, description: 'Pagto pedido 42' })).toContain('Pagto pedido 42');
  });

  it('contains country code BR (field 58)', () => {
    expect(generateStaticBrCode(BASE)).toContain('5802BR');
  });

  it('contains currency code 986 (field 53)', () => {
    expect(generateStaticBrCode(BASE)).toContain('5303986');
  });

  it('projects and validates receiver city before generating the payload', () => {
    const payload = generateStaticBrCode({ ...BASE, receiverCity: 'São Paulo' });
    expect(parseStaticBrCode(payload).receiverCity).toBe('SAO PAULO');
  });

  it('projects receiver name before generating the payload', () => {
    const receiverName = '  João da Silva Atendimento Particular com Nome Grande!!!  ';
    const payload = generateStaticBrCode({ ...BASE, receiverName });
    const parsed = parseStaticBrCode(payload);

    expect(parsed.receiverName).toBe(projectReceiverName(receiverName));
    expect(parsed.receiverName).toHaveLength(BR_CODE_LIMITS.receiverName);
  });

  it('trims Pix key before generating the payload', () => {
    const payload = generateStaticBrCode({ ...BASE, pixKey: '  12345678901  ' });
    expect(parseStaticBrCode(payload).pixKey).toBe('12345678901');
  });

  it('removes CPF and CNPJ masks from Pix key before generating the payload', () => {
    const payload = generateStaticBrCode({ ...BASE, pixKey: '58.471.366/0001-29' });
    const parsed = parseStaticBrCode(payload);

    expect(parsed.pixKey).toBe('58471366000129');
    expect(payload).not.toContain('58.471.366/0001-29');
  });

  it('rejects empty or overlong Pix keys', () => {
    expect(() => generateStaticBrCode({ ...BASE, pixKey: '   ' })).toThrow('Pix key');
    expect(() => generateStaticBrCode({ ...BASE, pixKey: 'a'.repeat(78) })).toThrow('Pix key');
  });

  it('rejects receiver names that are empty after projection', () => {
    expect(() => generateStaticBrCode({ ...BASE, receiverName: '!!!' })).toThrow('receiver name');
  });

  it('rejects receiver city outside the Brazilian municipality list', () => {
    expect(() => generateStaticBrCode({ ...BASE, receiverCity: 'Cidade Inventada' })).toThrow(
      'Invalid receiver city',
    );
  });

  it('normalizes reference label to Pix txid rules', () => {
    const payload = generateStaticBrCode({
      ...BASE,
      referenceLabel: '  ref-123 com espaços e símbolos!!!  ',
    });

    expect(parseStaticBrCode(payload).referenceLabel).toBe('ref123comespacosesimbolos');
  });

  it('uses the EMV no-reference placeholder when reference label is empty after normalization', () => {
    const payload = generateStaticBrCode({ ...BASE, referenceLabel: '---' });
    expect(parseStaticBrCode(payload).referenceLabel).toBeUndefined();
  });

  it('trims and truncates description to fit the Merchant Account Info template', () => {
    const payload = generateStaticBrCode({
      ...BASE,
      description: `  ${'x'.repeat(80)}  `,
    });
    const parsed = parseStaticBrCode(payload);

    expect(parsed.description).toHaveLength(62);
  });

  it('fits an entire Unicode character in the last available description position', () => {
    const payload = generateStaticBrCode({ ...BASE, pixKey: 'a'.repeat(72), description: '🔥x' });

    expect(payload).toContain('2699');
    expect(payload).toContain('0201🔥');
    expect(parseStaticBrCode(payload).description).toBe('🔥');
  });

  it('limits a description by Unicode characters', () => {
    expect(projectDescription(`${'x'.repeat(71)}🔥x`)).toBe(`${'x'.repeat(71)}🔥`);
  });

  it('uses a CRC over UTF-8 bytes for non-ASCII descriptions', () => {
    const payload = generateStaticBrCode({
      ...BASE,
      receiverName: 'Teste',
      receiverCity: 'Recife',
      referenceLabel: 'abc',
      description: 'Café',
    });

    expect(payload).toMatch(/6304575F$/);
    expect(parseStaticBrCode(payload).description).toBe('Café');
  });

  it('omits description when the Pix key leaves no room in Merchant Account Info', () => {
    const payload = generateStaticBrCode({
      ...BASE,
      pixKey: 'a'.repeat(BR_CODE_LIMITS.pixKey),
      description: 'sem espaco',
    });

    expect(parseStaticBrCode(payload).description).toBeUndefined();
  });

  it('rejects invalid amounts', () => {
    expect(() => generateStaticBrCode({ ...BASE, amount: -1 })).toThrow('amount');
    expect(() => generateStaticBrCode({ ...BASE, amount: Number.POSITIVE_INFINITY })).toThrow('amount');
    expect(() => generateStaticBrCode({ ...BASE, amount: 10_000_000_000 })).toThrow('amount');
  });
});

describe('validateCrc16', () => {
  it('returns true for a generated payload', () => {
    const payload = generateStaticBrCode(BASE);
    expect(validateCrc16(payload)).toBe(true);
  });

  it('returns false when checksum is tampered', () => {
    const payload = generateStaticBrCode(BASE);
    const tampered = payload.slice(0, -4) + '0000';
    expect(validateCrc16(tampered)).toBe(false);
  });

  it('returns false for too-short string', () => {
    expect(validateCrc16('abc')).toBe(false);
  });
});

describe('parseStaticBrCode', () => {
  it('round-trips: parse(generate()) returns original fields', () => {
    const payload = generateStaticBrCode(BASE);
    const parsed = parseStaticBrCode(payload);
    expect(parsed.pixKey).toBe('12345678901');
    expect(parsed.receiverName).toBe('JOAO DA SILVA');
    expect(parsed.receiverCity).toBe('SAO PAULO');
    expect(parsed.referenceLabel).toBe('REF123');
  });

  it('parses amount when present', () => {
    const payload = generateStaticBrCode({ ...BASE, amount: 42.5 });
    expect(parseStaticBrCode(payload).amount).toBe(42.5);
  });

  it('omits amount when not present', () => {
    const parsed = parseStaticBrCode(generateStaticBrCode(BASE));
    expect(parsed.amount).toBeUndefined();
  });

  it('parses description when present', () => {
    const payload = generateStaticBrCode({ ...BASE, description: 'Aluguel abril' });
    expect(parseStaticBrCode(payload).description).toBe('Aluguel abril');
  });

  it('throws on invalid CRC', () => {
    const payload = generateStaticBrCode(BASE);
    expect(() => parseStaticBrCode(payload.slice(0, -4) + '0000')).toThrow('CRC-16');
  });

  it('throws on empty string', () => {
    expect(() => parseStaticBrCode('')).toThrow();
  });
});

describe('isValidBrCode', () => {
  it('returns true for generated payload', () => {
    expect(isValidBrCode(generateStaticBrCode(BASE))).toBe(true);
  });

  it('returns false for tampered CRC', () => {
    const payload = generateStaticBrCode(BASE);
    expect(isValidBrCode(payload.slice(0, -4) + '0000')).toBe(false);
  });

  it('returns false for empty string', () => {
    expect(isValidBrCode('')).toBe(false);
  });

  it('never throws', () => {
    expect(() => isValidBrCode('anything 💥')).not.toThrow();
  });
});

describe('projections', () => {
  it('normalizePixKey trims and enforces 1..77 characters', () => {
    expect(normalizePixKey('  abc  ')).toBe('abc');
    expect(() => normalizePixKey('')).toThrow('Pix key');
    expect(() => normalizePixKey('a'.repeat(78))).toThrow('Pix key');
  });

  it('normalizePixKey removes document masks without changing email or EVP keys', () => {
    expect(normalizePixKey('123.456.789-01')).toBe('12345678901');
    expect(normalizePixKey('58.471.366/0001-29')).toBe('58471366000129');
    expect(normalizePixKey('+55 (11) 99999-8888')).toBe('+5511999998888');
    expect(normalizePixKey('thiago.prazeres+pix@example.com')).toBe('thiago.prazeres+pix@example.com');
    expect(normalizePixKey('550e8400-e29b-41d4-a716-446655440000')).toBe(
      '550e8400-e29b-41d4-a716-446655440000',
    );
  });

  it('projectReceiverName removes accents, uppercases, truncates to 25', () => {
    expect(projectReceiverName('João da Sílva')).toBe('JOAO DA SILVA');
    expect(projectReceiverName('a'.repeat(30))).toHaveLength(25);
  });

  it('projectCity removes accents, uppercases, truncates to 15', () => {
    expect(projectCity('São Paulo')).toBe('SAO PAULO');
    expect(projectCity('a'.repeat(20))).toHaveLength(15);
  });

  it('buildBrCodeRef strips hyphens and uppercases', () => {
    const ref = buildBrCodeRef('550e8400-e29b-41d4-a716-446655440000');
    expect(ref).not.toContain('-');
    expect(ref).toBe(ref.toUpperCase());
    expect(ref.length).toBeLessThanOrEqual(25);
  });

  it('projectReferenceLabel trims, strips non alphanumeric chars and defaults to ***', () => {
    expect(projectReferenceLabel('  abc-123 !!!  ')).toBe('abc123');
    expect(projectReferenceLabel('---')).toBe('***');
    expect(projectReferenceLabel('a'.repeat(30))).toHaveLength(25);
  });

  it('projectDescription trims and truncates to 72', () => {
    expect(projectDescription('  consulta  ')).toBe('consulta');
    expect(projectDescription('x'.repeat(80))).toHaveLength(72);
  });
});

describe('Brazilian municipalities', () => {
  it('ships the official municipality list used for receiver city validation', () => {
    expect(BRAZILIAN_MUNICIPALITIES.length).toBe(5571);
    expect(BRAZILIAN_MUNICIPALITIES).toContainEqual({
      code: '3550308',
      uf: 'SP',
      name: 'São Paulo',
      receiverCity: 'SAO PAULO',
    });
  });

  it('round-trips a municipality whose name is truncated at a space', () => {
    const receiverCity = 'Águas de Santa Bárbara';
    const projected = projectCity(receiverCity);

    expect(projected).toBe('AGUAS DE SANTA');
    expect(projectCity(projected)).toBe(projected);
    expect(BRAZILIAN_RECEIVER_CITIES).toContain(projected);
    expect(parseStaticBrCode(generateStaticBrCode({ ...BASE, receiverCity })).receiverCity).toBe(projected);
  });

  it('ships projected receiver cities for Pix field 60', () => {
    expect(BRAZILIAN_RECEIVER_CITIES).toContain('SAO PAULO');
    expect(BRAZILIAN_RECEIVER_CITIES).toContain('ALMIRANTE TAMAN');
  });

  it('validates receiver city values through BR Code projection', () => {
    expect(isValidReceiverCity('São Paulo')).toBe(true);
    expect(isValidReceiverCity(projectCity('Almirante Tamandaré do Sul'))).toBe(true);
    expect(isValidReceiverCity('Cidade Inventada')).toBe(false);
    expect(() => assertValidReceiverCity('Cidade Inventada')).toThrow('Invalid receiver city');
  });
});

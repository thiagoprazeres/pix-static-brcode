import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const IBGE_MUNICIPALITIES_ENDPOINT =
  'https://servicodados.ibge.gov.br/api/v1/localidades/municipios?orderBy=nome';
const rootDir = fileURLToPath(new URL('..', import.meta.url));
const outputFile = join(rootDir, 'src', 'municipalities.ts');

const response = await fetch(IBGE_MUNICIPALITIES_ENDPOINT);

if (!response.ok) {
  throw new Error(`IBGE municipalities request failed: ${response.status} ${response.statusText}`);
}

const rows = await response.json();

if (!Array.isArray(rows) || rows.length < 5000) {
  throw new Error(`Unexpected IBGE municipalities payload with ${Array.isArray(rows) ? rows.length : 0} rows.`);
}

const municipalities = rows
  .map((row) => {
    const code = String(row.id);
    const name = String(row.nome);
    const uf =
      row['regiao-imediata']?.['regiao-intermediaria']?.UF?.sigla ??
      row.microrregiao?.mesorregiao?.UF?.sigla;

    if (!/^\d{7}$/.test(code) || typeof uf !== 'string' || !/^[A-Z]{2}$/.test(uf)) {
      throw new Error(`Unexpected IBGE municipality row: ${JSON.stringify(row)}`);
    }

    return {
      code,
      uf,
      name,
      receiverCity: projectCity(name),
    };
  })
  .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR') || a.uf.localeCompare(b.uf));

const receiverCities = [...new Set(municipalities.map((municipality) => municipality.receiverCity))].sort(
  (a, b) => a.localeCompare(b),
);

const content = `// Generated from IBGE Localidades API. Do not edit by hand.
// Run \`npm run update:municipalities\` to refresh.

export interface BrazilianMunicipality {
  code: string;
  uf: string;
  name: string;
  receiverCity: string;
}

export const IBGE_MUNICIPALITIES_ENDPOINT = ${JSON.stringify(IBGE_MUNICIPALITIES_ENDPOINT)} as const;

export const BRAZILIAN_MUNICIPALITIES: readonly BrazilianMunicipality[] = ${toTypeScript(municipalities)};

export const BRAZILIAN_RECEIVER_CITIES: readonly string[] = ${JSON.stringify(receiverCities, null, 2)};
`;

await mkdir(dirname(outputFile), { recursive: true });
await writeFile(outputFile, content);

console.log(
  `Generated src/municipalities.ts with ${municipalities.length} municipalities and ${receiverCities.length} projected receiver cities.`,
);

function projectCity(city) {
  return removeAccents(city)
    .replace(/[^A-Za-z0-9 ]/g, '')
    .trim()
    .substring(0, 15)
    .trimEnd()
    .toUpperCase();
}

function removeAccents(str) {
  return str.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

function toTypeScript(value) {
  return JSON.stringify(value, null, 2).replace(/"([A-Za-z]+)":/g, '$1:');
}

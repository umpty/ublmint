export type Code = { readonly code: string; readonly label: string };

export const currencies: readonly string[] = [
  'EUR',
  'USD',
  'GBP',
  'CHF',
  'SEK',
  'DKK',
  'NOK',
  'PLN',
  'CZK',
  'HUF',
  'RON',
  'CAD',
  'AUD',
];

export const countries: readonly Code[] = [
  { code: 'AT', label: 'Austria' },
  { code: 'BE', label: 'Belgium' },
  { code: 'BG', label: 'Bulgaria' },
  { code: 'HR', label: 'Croatia' },
  { code: 'CY', label: 'Cyprus' },
  { code: 'CZ', label: 'Czechia' },
  { code: 'DK', label: 'Denmark' },
  { code: 'EE', label: 'Estonia' },
  { code: 'FI', label: 'Finland' },
  { code: 'FR', label: 'France' },
  { code: 'DE', label: 'Germany' },
  { code: 'GR', label: 'Greece' },
  { code: 'HU', label: 'Hungary' },
  { code: 'IS', label: 'Iceland' },
  { code: 'IE', label: 'Ireland' },
  { code: 'IT', label: 'Italy' },
  { code: 'LV', label: 'Latvia' },
  { code: 'LI', label: 'Liechtenstein' },
  { code: 'LT', label: 'Lithuania' },
  { code: 'LU', label: 'Luxembourg' },
  { code: 'MT', label: 'Malta' },
  { code: 'NL', label: 'Netherlands' },
  { code: 'NO', label: 'Norway' },
  { code: 'PL', label: 'Poland' },
  { code: 'PT', label: 'Portugal' },
  { code: 'RO', label: 'Romania' },
  { code: 'SK', label: 'Slovakia' },
  { code: 'SI', label: 'Slovenia' },
  { code: 'ES', label: 'Spain' },
  { code: 'SE', label: 'Sweden' },
  { code: 'CH', label: 'Switzerland' },
  { code: 'GB', label: 'United Kingdom' },
];

/** Countries with national Peppol rules that this page does not make. */
export const nationalRules: ReadonlySet<string> = new Set([
  'DK',
  'GR',
  'IS',
  'IT',
  'NO',
  'SE',
  'SK',
]);

export const units: readonly Code[] = [
  { code: 'C62', label: 'piece' },
  { code: 'HUR', label: 'hour' },
  { code: 'DAY', label: 'day' },
  { code: 'MON', label: 'month' },
  { code: 'KGM', label: 'kg' },
  { code: 'MTR', label: 'metre' },
  { code: 'MTK', label: 'm2' },
  { code: 'LTR', label: 'litre' },
  { code: 'KWH', label: 'kWh' },
  { code: 'SET', label: 'set' },
];

export type Category = 'S' | 'Z' | 'E' | 'AE' | 'O';

export const categories: readonly { readonly code: Category; readonly label: string }[] = [
  { code: 'S', label: 'Standard rate' },
  { code: 'Z', label: 'Zero rate' },
  { code: 'E', label: 'Exempt' },
  { code: 'AE', label: 'Reverse charge' },
  { code: 'O', label: 'Not subject to VAT' },
];

export const customization =
  'urn:cen.eu:en16931:2017#compliant#urn:fdc:peppol.eu:2017:poacc:billing:3.0';
export const profile = 'urn:fdc:peppol.eu:2017:poacc:billing:01:1.0';

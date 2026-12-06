const PLACEHOLDER_WORDS = new Set([
  'test',
  'testing',
  'prueba',
  'pruebas',
  'asdf',
  'qwerty',
  'lorem',
  'ipsum',
  'xxx',
  'n/a',
  'null',
  'undefined',
]);

const PLACEHOLDER_PHONES = new Set(['12345678', '87654321']);

function normalize(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/\s+/g, ' ');
}

function isRepeatedChar(value: string): boolean {
  return value.length > 0 && new Set(value.replace(/\s+/g, '')).size <= 1;
}

export function isPlaceholderText(value: string): boolean {
  const normalized = normalize(value);

  if (normalized.replace(/[^a-z]/gi, '').length < 3) {
    return true;
  }
  if (isRepeatedChar(normalized)) {
    return true;
  }

  const words = normalized.split(' ');
  return words.some((word) => PLACEHOLDER_WORDS.has(word));
}

export function isPlaceholderPhone(value: string): boolean {
  const digits = value.replace(/\D/g, '');

  if (digits.length === 0) {
    return true;
  }
  if (new Set(digits).size === 1) {
    return true;
  }
  return PLACEHOLDER_PHONES.has(digits);
}

export function placeholderMessage(field: string): string {
  return `Ingresa datos reales: el campo '${field}' parece un texto de prueba`;
}

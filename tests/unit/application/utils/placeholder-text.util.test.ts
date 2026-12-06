import { isPlaceholderPhone, isPlaceholderText, placeholderMessage } from '@application/utils/placeholder-text.util';

describe('isPlaceholderText', () => {
  it.each([
    ['test', true],
    ['Test User', true],
    ['asdf asdf', true],
    ['calle prueba 1', true],
    ['prueba', true],
    ['aaaa', true],
    ['....', true],
    ['a1', true],
    ['--', true],
    ['qwerty', true],
    ['lorem ipsum', true],
    ['xxx', true],
    ['n/a', true],
    ['null', true],
    ['undefined', true],
  ])('rechaza "%s" como texto de relleno (%s)', (value) => {
    expect(isPlaceholderText(value)).toBe(true);
  });

  it.each([
    ['María José López', false],
    ['Barrio El Centro, 2a calle oriente #12', false],
    ['Frente a la iglesia', false],
    ['Col. Escalón, calle 3 #45', false],
    ['Portón negro frente a la tienda', false],
  ])('acepta "%s" como dato real', (value) => {
    expect(isPlaceholderText(value)).toBe(false);
  });
});

describe('isPlaceholderPhone', () => {
  it.each(['00000000', '77777777', '12345678', '87654321'])('rechaza "%s" como teléfono de relleno', (value) => {
    expect(isPlaceholderPhone(value)).toBe(true);
  });

  it.each(['70123456', '+50370123456'])('acepta "%s" como teléfono real', (value) => {
    expect(isPlaceholderPhone(value)).toBe(false);
  });
});

describe('placeholderMessage', () => {
  it('arma el mensaje exacto del contrato', () => {
    expect(placeholderMessage('nombre')).toBe(
      "Ingresa datos reales: el campo 'nombre' parece un texto de prueba",
    );
  });
});

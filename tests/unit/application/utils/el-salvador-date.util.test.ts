import { getElSalvadorDayRange, toElSalvadorIsoString } from '@application/utils/el-salvador-date.util';

describe('toElSalvadorIsoString', () => {
  it('convierte UTC a la hora de El Salvador con milisegundos y desplazamiento', () => {
    const result = toElSalvadorIsoString(new Date('2026-08-25T18:30:00.123Z'));

    expect(result).toBe('2026-08-25T12:30:00.123-06:00');
  });

  it('maneja correctamente el cambio de año cerca de medianoche', () => {
    const result = toElSalvadorIsoString(new Date('2026-01-01T05:30:00.000Z'));

    expect(result).toBe('2025-12-31T23:30:00.000-06:00');
  });

  it('maneja correctamente el cambio de mes', () => {
    const result = toElSalvadorIsoString(new Date('2026-03-01T05:15:00.000Z'));

    expect(result).toBe('2026-02-28T23:15:00.000-06:00');
  });

  it('rechaza fechas inválidas', () => {
    expect(() => toElSalvadorIsoString(new Date('invalid'))).toThrow(
      new RangeError('Invalid date'),
    );
  });
});

describe('getElSalvadorDayRange', () => {
  it('resuelve el borde de las 23:30 locales al día calendario correcto', () => {
    // 2026-12-03T05:30Z = 2026-12-02T23:30 en El Salvador (UTC-6).
    const { from, to } = getElSalvadorDayRange(new Date('2026-12-03T05:30:00.000Z'));

    expect(from.toISOString()).toBe('2026-12-02T06:00:00.000Z');
    expect(to.toISOString()).toBe('2026-12-03T06:00:00.000Z');
  });

  it('resuelve una hora del mediodía local al mismo día calendario', () => {
    // 2026-12-03T18:00Z = 2026-12-03T12:00 en El Salvador.
    const { from, to } = getElSalvadorDayRange(new Date('2026-12-03T18:00:00.000Z'));

    expect(from.toISOString()).toBe('2026-12-03T06:00:00.000Z');
    expect(to.toISOString()).toBe('2026-12-04T06:00:00.000Z');
  });

  it('usa la fecha actual por defecto', () => {
    const { from, to } = getElSalvadorDayRange();
    expect(to.getTime() - from.getTime()).toBe(24 * 60 * 60 * 1000);
  });
});

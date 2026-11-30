import { enmascararTelefono, normalizarTelefono } from './telefono';

describe('normalizarTelefono', () => {
  it.each([
    ['442 123 4567', '+524421234567'],
    ['(442) 123-4567', '+524421234567'],
    ['524421234567', '+524421234567'],
    ['5214421234567', '+524421234567'],
    ['+52 442 123 4567', '+524421234567'],
    ['+1 415 555 2671', '+14155552671'],
  ])('lleva %s a %s', (entrada, esperado) => {
    expect(normalizarTelefono(entrada)).toBe(esperado);
  });

  it.each(['', '   ', 'abc', '12345', '44212345678901234567', '+12'])(
    'rechaza %p',
    (entrada) => {
      expect(normalizarTelefono(entrada)).toBeNull();
    },
  );
});

describe('enmascararTelefono', () => {
  it('deja visibles solo los ultimos cuatro digitos', () => {
    expect(enmascararTelefono('+524421234567')).toBe('*********4567');
  });
});

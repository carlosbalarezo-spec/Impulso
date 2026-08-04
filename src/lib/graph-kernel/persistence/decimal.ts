import { GraphKernelError } from '../types';

const MICROS_PER_UNIT = BigInt(1_000_000);

export function decimalToMicros(decimal: string): string {
  if (!/^-?\d+(?:\.\d{1,6})?$/.test(decimal)) {
    throw new GraphKernelError('INVALID_DECIMAL_MONEY', `Invalid decimal money value: ${decimal}`);
  }
  const negative = decimal.startsWith('-');
  const normalized = negative ? decimal.slice(1) : decimal;
  const [whole, fraction = ''] = normalized.split('.');
  const micros = BigInt(whole) * MICROS_PER_UNIT + BigInt(fraction.padEnd(6, '0'));
  return `${negative ? '-' : ''}${micros.toString()}`;
}

export function microsToDecimal(micros: string): string {
  if (!/^-?\d+$/.test(micros)) {
    throw new GraphKernelError('INVALID_MONEY_MICROS', `Invalid micros money value: ${micros}`);
  }
  const negative = micros.startsWith('-');
  const value = BigInt(negative ? micros.slice(1) : micros);
  const whole = value / MICROS_PER_UNIT;
  const fraction = (value % MICROS_PER_UNIT).toString().padStart(6, '0').replace(/0+$/, '');
  return `${negative ? '-' : ''}${whole.toString()}${fraction ? `.${fraction}` : ''}`;
}

export function addMicros(left: string, right: string): string {
  if (!/^-?\d+$/.test(left) || !/^-?\d+$/.test(right)) {
    throw new GraphKernelError('INVALID_MONEY_MICROS', 'Money micros values must be integer strings');
  }
  return (BigInt(left) + BigInt(right)).toString();
}

export function numberCostToMicros(cost: number | undefined): string {
  if (cost === undefined) return '0';
  return decimalToMicros(cost.toFixed(6).replace(/0+$/, '').replace(/\.$/, ''));
}

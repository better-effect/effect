const PLAIN_NUMBER = Object.freeze(/^(\d*)\.?(\d*)(?:e([+-]?\d+))?$/i);

export function thousandfold(raw: string): string | undefined {
  const match = PLAIN_NUMBER.exec(raw.replaceAll('_', ''));
  if (match === null) return undefined;
  const whole = match[1] ?? '';
  const fraction = match[2] ?? '';
  const exponent = Number(match[3] ?? '0') + 3;
  const digits = `${whole}${fraction}`;
  const pointAt = whole.length + exponent;
  let integerPart: string;
  let rest: string;
  if (pointAt >= digits.length) {
    integerPart = digits + '0'.repeat(pointAt - digits.length);
    rest = '';
  } else if (pointAt <= 0) {
    integerPart = '';
    rest = '0'.repeat(-pointAt) + digits;
  } else {
    integerPart = digits.slice(0, pointAt);
    rest = digits.slice(pointAt);
  }
  if (/[1-9]/.test(rest)) return undefined;
  const normalised = integerPart.replace(/^0+(?=\d)/, '');
  const value = normalised === '' ? '0' : normalised;
  return value.length >= 4 ? value.replaceAll(/\B(?=(\d{3})+$)/g, '_') : value;
}

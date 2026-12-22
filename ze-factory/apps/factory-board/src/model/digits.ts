export function digits(count: number): string {
  return count.toLocaleString('en-US').replaceAll(',', ' ');
}

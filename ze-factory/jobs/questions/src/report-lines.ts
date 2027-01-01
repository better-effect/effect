import { plainText } from './queue-body.ts';
export function brief(text: string): string {
  return plainText(text, 100);
}
export function count(n: number, singular: string, plural = `${singular}s`): string {
  return `${String(n)} ${n === 1 ? singular : plural}`;
}
export function numbers(items: readonly number[], all = false): string {
  const shown = all ? items : items.slice(0, 5);
  const rest = items.length - shown.length;
  return (
    shown.map((n) => `#${String(n)}`).join(', ') + (rest === 0 ? '' : ` and ${String(rest)} more`)
  );
}
export function part(name: string, lines: readonly string[]): string[] {
  return lines.length === 0 ? [] : ['', `## ${name}`, ...lines.map((line) => `- ${line}`)];
}

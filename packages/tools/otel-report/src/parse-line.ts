import { parseLineText } from './airlocks/otel-files.ts';

export function parseLine(line: string): unknown {
  const parsed = parseLineText(line);
  return parsed.kind === 'ok' ? parsed.value : undefined;
}

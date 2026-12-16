import { entryKind } from './airlocks/io.ts';

export function pathExists(target: string): boolean {
  const kind = entryKind(target, true);
  return kind.kind === 'ok' && kind.value !== 'missing';
}

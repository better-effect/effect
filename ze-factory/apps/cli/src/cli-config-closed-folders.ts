import path from 'node:path';
import { isArray, isRecord, isString, propertyOf } from '@better-effect/kernel/guards';
import { LOCAL_GATE_STAGES } from '@better-effect/zf-model';

const KEY = 'closedFolders';
const GATE = 'closed-folders';

function isFile(value: unknown): value is string {
  return (
    isString(value) &&
    value.endsWith('.json') &&
    !path.posix.isAbsolute(value) &&
    path.posix.normalize(value) === value &&
    !value.startsWith('../')
  );
}

function listsGate(root: unknown): boolean {
  const gates = propertyOf(root, 'localGates', isRecord);
  return LOCAL_GATE_STAGES.some((stage) => {
    const names = propertyOf(gates, stage, isArray);
    return names?.includes(GATE) === true;
  });
}

export function closedFoldersIn(
  root: unknown,
  problems: string[],
): { readonly closedFolders?: string } {
  if (!isRecord(root) || !Object.hasOwn(root, KEY)) {
    if (listsGate(root)) problems.push(`${KEY} (localGates names the gate ${GATE})`);
    return {};
  }
  const file = root[KEY];
  if (isFile(file)) return { closedFolders: file };
  problems.push(KEY);
  return {};
}

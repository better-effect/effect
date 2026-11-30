import type { NodeRecord } from './ast.ts';

function notImplemented(what: string): never {
  throw new Error(`not implemented: ${what}`);
}

/** Stub (T-1163 red): the SP-15 naming helpers move here in the green commit. */
export function bindingNameOf(call: NodeRecord): string | undefined {
  return notImplemented(`bindingNameOf ${String(call['type'])}`);
}

export function siteNameOf(filename: string, line: number): string {
  return notImplemented(`siteNameOf ${filename}:${String(line)}`);
}

export function spanWrapperNameOf(call: NodeRecord): string | undefined {
  return notImplemented(`spanWrapperNameOf ${String(call['type'])}`);
}

export function quoteOpName(name: string): string {
  return notImplemented(`quoteOpName ${name}`);
}

export function opNameAt(call: NodeRecord, filename: string, sourceText: string): string {
  return notImplemented(`opNameAt ${String(call['type'])} ${filename} ${sourceText}`);
}

export function withOpName(text: string, name: string, verbatim = false): string {
  return notImplemented(`withOpName ${text} ${name} ${String(verbatim)}`);
}

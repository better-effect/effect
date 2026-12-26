import { isArray, isRecord, isString } from '@better-effect/kernel/guards';
import type { UnknownRecord } from '@better-effect/kernel/guards';
import { parseJson } from '@better-effect/tools-io';

interface Span {
  readonly base: string;
  readonly main: string;
}

export type ToolRefresh =
  | ({ readonly case: 'none' } & Span)
  | ({
      readonly case: 'mechanical';
      readonly body: string;
      readonly notes: readonly string[];
    } & Span)
  | ({
      readonly case: 'real';
      readonly files: readonly string[];
      readonly details: readonly string[];
    } & Span)
  | { readonly case: 'unread'; readonly why: string };

export function unread(why: string): ToolRefresh {
  return { case: 'unread', why };
}

function textsOf(value: unknown): readonly string[] {
  return isArray(value) ? value.filter((each) => isString(each)) : [];
}

function comparedOf(root: UnknownRecord): ToolRefresh | undefined {
  const { base, main, body } = root;
  if (!isString(base) || !isString(main)) return undefined;
  switch (root['case']) {
    case 'none':
      return { case: 'none', base, main };
    case 'mechanical':
      return isString(body) && body.includes(main)
        ? { case: 'mechanical', base, main, body, notes: textsOf(root['notes']) }
        : undefined;
    case 'real': {
      const files = textsOf(root['files']);
      const details = textsOf(root['details']);
      return files.length === 0 ? undefined : { case: 'real', base, main, files, details };
    }
    default:
      return undefined;
  }
}

export function toolRefreshOf(code: number, stdout: string): ToolRefresh {
  const parsed = code === 0 ? parseJson(stdout) : undefined;
  if (parsed?.kind !== 'ok' || !isRecord(parsed.value)) {
    return unread(`the tool gave no verdict: exit code ${String(code)}`);
  }
  const { value } = parsed;
  if (value['case'] === 'unread') {
    return unread(isString(value['why']) ? value['why'] : 'the tool gave no reason');
  }
  return comparedOf(value) ?? unread('the tool gave a verdict that nobody can read');
}

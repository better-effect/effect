import { parentOf, rangeOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { nameOf, singleStringProperty } from './model.ts';
import { listOf } from '../../kit/node-guards.ts';

export interface ChainLink {
  readonly name: string;
  readonly call: NodeRecord;
}

export interface Chain {
  readonly head: NodeRecord;
  readonly links: readonly ChainLink[];
  readonly top: NodeRecord;
}

export function chainOf(head: NodeRecord): Chain {
  const links: ChainLink[] = [];
  let top = head;
  for (;;) {
    const member = parentOf(top);
    if (member?.['type'] !== 'MemberExpression') break;
    if (member['object'] !== top || member['computed'] === true) break;
    const call = parentOf(member);
    const name = nameOf(member['property']);
    if (call?.['type'] !== 'CallExpression' || call['callee'] !== member) break;
    if (name === undefined) break;
    links.push({ name, call });
    top = call;
  }
  return { head, links, top };
}

export interface Annotation {
  readonly message: string | undefined;

  readonly missing: string | undefined;

  readonly last: ChainLink;
}

export type ChainPlan =
  | { readonly kind: 'plain' }
  | { readonly kind: 'annotate'; readonly annotation: Annotation }
  | { readonly kind: 'fallback' }
  | { readonly kind: 'pipe'; readonly call: NodeRecord };

function oneArgument(link: ChainLink): unknown {
  const args = listOf(link.call['arguments']);
  return args.length === 1 ? args[0] : undefined;
}

function readAnnotation(text: string, run: readonly ChainLink[]): Annotation | undefined {
  let message: string | undefined;
  let missing: string | undefined;
  for (const link of run) {
    if (link.name === 'annotate' && message === undefined) {
      message = singleStringProperty(text, oneArgument(link), 'message');
      if (message === undefined) return undefined;
    } else if (link.name === 'annotateKey' && missing === undefined) {
      missing = singleStringProperty(text, oneArgument(link), 'messageMissingKey');
      if (missing === undefined) return undefined;
    } else {
      return undefined;
    }
  }
  const last = run[run.length - 1];
  return last === undefined ? undefined : { message, missing, last };
}

const ANNOTATIONS: ReadonlySet<string> = new Set(['annotate', 'annotateKey']);

export function planChain(text: string, chain: Chain): ChainPlan {
  const run: ChainLink[] = [];
  for (const link of chain.links) {
    if (!ANNOTATIONS.has(link.name)) break;
    run.push(link);
  }
  const rest = chain.links.slice(run.length);
  if (rest.some((link) => ANNOTATIONS.has(link.name))) return { kind: 'fallback' };
  const piped = rest.find((link) => link.name === 'pipe');
  if (piped !== undefined) return { kind: 'pipe', call: piped.call };
  if (rest.some((link) => link.name !== 'check')) return { kind: 'fallback' };
  if (run.length === 0) return { kind: 'plain' };
  const annotation = readAnnotation(text, run);
  return annotation === undefined ? { kind: 'fallback' } : { kind: 'annotate', annotation };
}

function sameText(a: string, b: string | undefined): boolean {
  const plain = (value: string): string => /^(['"])([^\\'"]*)\1$/.exec(value)?.[2] ?? value;
  return b !== undefined && plain(a) === plain(b);
}

export function errorOption(annotation: Annotation): string {
  if (annotation.missing === undefined || sameText(annotation.missing, annotation.message))
    return `{ error: ${String(annotation.message)} }`;
  const otherwise = annotation.message ?? 'undefined';
  return `{ error: (issue) => (issue.input === undefined ? ${annotation.missing} : ${otherwise}) }`;
}

export function annotatedRange(chain: Chain, annotation: Annotation): readonly [number, number] {
  return [rangeOf(chain.head)[0], rangeOf(annotation.last.call)[1]];
}

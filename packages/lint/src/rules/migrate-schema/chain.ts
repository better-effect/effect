import { parentOf, rangeOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { nameOf, singleStringProperty } from './model.ts';

/** One `.name(...)` call of a method chain. */
export interface ChainLink {
  readonly name: string;
  readonly call: NodeRecord;
}

/** A schema head (`Schema.String`, `Schema.Struct(...)`) with the method calls chained on it. */
export interface Chain {
  readonly head: NodeRecord;
  readonly links: readonly ChainLink[];
  readonly top: NodeRecord;
}

/** Collects the `.method(...)` calls chained directly on `head`. */
export function chainOf(head: NodeRecord): Chain {
  const links: ChainLink[] = [];
  let top = head;
  for (;;) {
    const member = parentOf(top);
    if (member === undefined || member['type'] !== 'MemberExpression') break;
    if (member['object'] !== top || member['computed'] === true) break;
    const call = parentOf(member);
    const name = nameOf(member['property']);
    if (call === undefined || call['type'] !== 'CallExpression' || call['callee'] !== member) break;
    if (name === undefined) break;
    links.push({ name, call });
    top = call;
  }
  return { head, links, top };
}

/** Message texts read from a leading run of `.annotate` / `.annotateKey` links. */
export interface Annotation {
  /** Source text of the type message literal. */
  readonly message: string | undefined;
  /** Source text of the missing-key message literal. */
  readonly missing: string | undefined;
  /** The last annotation link; the chain is rewritten up to its end. */
  readonly last: ChainLink;
}

/** Outcome of reading the chain links of a head. */
export type ChainPlan =
  | { readonly kind: 'plain' }
  | { readonly kind: 'annotate'; readonly annotation: Annotation }
  | { readonly kind: 'fallback' }
  | { readonly kind: 'pipe'; readonly call: NodeRecord };

function oneArgument(link: ChainLink): unknown {
  const args = link.call['arguments'] as readonly unknown[];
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

/** Reads what the chain of a head means: plain head, a rewritable annotation prefix, a pipe, or a fallback. */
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

/** Value of a plain quoted literal, else the text as written; equal values need no callback. */
function sameText(a: string, b: string | undefined): boolean {
  const plain = (value: string): string => /^(['"])([^\\'"]*)\1$/.exec(value)?.[2] ?? value;
  return b !== undefined && plain(a) === plain(b);
}

/** The `error` parameter text of a primitive schema for an annotation. */
export function errorOption(annotation: Annotation): string {
  if (annotation.missing === undefined || sameText(annotation.missing, annotation.message))
    return `{ error: ${String(annotation.message)} }`;
  const otherwise = annotation.message ?? 'undefined';
  return `{ error: (issue) => (issue.input === undefined ? ${annotation.missing} : ${otherwise}) }`;
}

/** Range from the start of the head to the end of the last annotation link. */
export function annotatedRange(chain: Chain, annotation: Annotation): readonly [number, number] {
  return [rangeOf(chain.head)[0], rangeOf(annotation.last.call)[1]];
}

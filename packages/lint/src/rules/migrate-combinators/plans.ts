import type { SourceCode } from '@oxlint/plugins';
import { isRecord } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { emittedName } from '../../kit/emitted-names.ts';
import { depKey } from '../../kit/names.ts';
import {
  callbackBody,
  filterBody,
  isFunctionNode,
  looksLikeEffect,
  sequenceBody,
} from './bodies.ts';
import { failureTypeOf, textOf } from './suggest.ts';

export interface FailureInfo {
  readonly klass: string | undefined;
  readonly text: string;
}

/** What `migrate-combinators` should do with one recognised `Effect.<member>(...)` call. */
export type Plan =
  | { readonly kind: 'fallback' }
  | { readonly kind: 'rename'; readonly member: string }
  | {
      readonly kind: 'report';
      readonly messageId: string;
      readonly source: string;
      readonly parts?: readonly NodeRecord[];
    };

export interface PlanInput {
  readonly code: SourceCode;
  readonly member: string;
  readonly args: readonly NodeRecord[];
  readonly failureOf: (node: unknown) => FailureInfo | undefined;
}

type Planner = (input: PlanInput) => Plan | undefined;

const FALLBACK: Plan = Object.freeze({ kind: 'fallback' });

function report(messageId: string, source: string, parts?: readonly NodeRecord[]): Plan {
  return parts === undefined
    ? { kind: 'report', messageId, source }
    : { kind: 'report', messageId, source, parts };
}

/** Wraps expressions that would read as a block or a comma list when used as an arrow body. */
export function bodyText(text: string, node: NodeRecord): string {
  const type = node['type'];
  return type === 'ObjectExpression' ||
    type === 'SequenceExpression' ||
    type === 'AssignmentExpression'
    ? `(${text})`
    : text;
}

/** Planner for members taking exactly one argument. */
function unary(build: (code: SourceCode, arg: NodeRecord) => Plan): Planner {
  return ({ code, args }) => {
    const [a] = args;
    return args.length === 1 && a !== undefined ? build(code, a) : undefined;
  };
}

function planRename({ member, args }: PlanInput): Plan | undefined {
  return args.length === 2 ? { kind: 'rename', member } : undefined;
}

function planAs({ code, args }: PlanInput): Plan | undefined {
  const [a, b] = args;
  if (args.length !== 2 || a === undefined) return undefined;
  const value = b === undefined ? 'undefined' : bodyText(textOf(code, b), b);
  return report(
    'autoCombinator',
    `${emittedName(code, 'map')}(${textOf(code, a)}, () => ${value})`,
  );
}

function planAsVoid({ code, args }: PlanInput): Plan | undefined {
  const [a] = args;
  if (args.length !== 1 || a === undefined) return undefined;
  return report(
    'autoCombinator',
    `${emittedName(code, 'map')}(${textOf(code, a)}, () => undefined)`,
  );
}

function planProvideService({ code, args }: PlanInput): Plan | undefined {
  if (args.length !== 3) return undefined;
  const [a, b, c] = args;
  const tag = b?.['type'] === 'Identifier' ? String(b['name']) : undefined;
  if (a === undefined || c === undefined || tag === undefined) return FALLBACK;
  return report(
    'autoCombinator',
    `${emittedName(code, 'provide')}(${textOf(code, a)}, { ${depKey(tag)}: ${textOf(code, c)} })`,
  );
}

function isReferenceNode(node: NodeRecord): boolean {
  return node['type'] === 'Identifier' || node['type'] === 'MemberExpression';
}

/** Body text of an `Effect.sync` thunk: inlined for zero-parameter arrows, otherwise a call of the thunk. */
function syncText(code: SourceCode, thunk: NodeRecord): string {
  const body = isFunctionNode(thunk) ? thunk['body'] : undefined;
  const params = isFunctionNode(thunk) ? (thunk['params'] as readonly unknown[]) : [];
  if (thunk['type'] === 'ArrowFunctionExpression' && params.length === 0 && isRecord(body)) {
    return body['type'] === 'BlockStatement'
      ? textOf(code, body)
      : bodyText(textOf(code, body), body);
  }
  const callee = isReferenceNode(thunk) ? textOf(code, thunk) : `(${textOf(code, thunk)})`;
  return `${callee}()`;
}

function planFail(code: SourceCode, a: NodeRecord): Plan {
  const failure = failureTypeOf(a);
  const spec = failure === undefined ? '' : `<{ errors: ${failure} }>`;
  return report(
    'autoOp',
    `${emittedName(code, 'op')}${spec}()(async ({ fail }) => fail(${textOf(code, a)}))`,
  );
}

function planCallbackThen(code: SourceCode, a: NodeRecord, b: NodeRecord): Plan {
  const body = b['body'];
  if (isRecord(body) && body['type'] !== 'BlockStatement' && !looksLikeEffect(body)) {
    return report(
      'autoCombinator',
      `${emittedName(code, 'map')}(${textOf(code, a)}, ${textOf(code, b)})`,
    );
  }
  const text = callbackBody(code, a, b);
  return text === undefined ? FALLBACK : report('autoBody', text, [a, b]);
}

function planAndThen({ code, member, args, failureOf }: PlanInput): Plan | undefined {
  if (args.length !== 2) return undefined;
  const [a, b] = args;
  if (a === undefined || b === undefined || args.some((x) => x['type'] === 'SpreadElement')) {
    return FALLBACK;
  }
  if (isFunctionNode(b)) return planCallbackThen(code, a, b);
  if (member !== 'andThen') return FALLBACK;
  const failure = failureOf(b);
  return report(
    'autoBody',
    sequenceBody(code, a, b, failure),
    failure === undefined ? [a, b] : [a],
  );
}

function planFilterOrFail({ code, args }: PlanInput): Plan | undefined {
  if (args.length !== 3) return undefined;
  const [a, b, c] = args;
  const text =
    a === undefined || b === undefined || c === undefined ? undefined : filterBody(code, a, b, c);
  return text === undefined ? FALLBACK : report('autoBody', text);
}

const PLANNERS: ReadonlyMap<string, Planner> = new Map<string, Planner>([
  ['map', planRename],
  ['tap', planRename],
  ['as', planAs],
  ['asVoid', planAsVoid],
  ['provideService', planProvideService],
  [
    'succeed',
    unary((code, a) =>
      report('autoOp', `${emittedName(code, 'op')}()(async () => ${bodyText(textOf(code, a), a)})`),
    ),
  ],
  [
    'sync',
    unary((code, a) =>
      report('autoOp', `${emittedName(code, 'op')}()(async () => ${syncText(code, a)})`),
    ),
  ],
  [
    'ignore',
    unary((code, a) =>
      report(
        'autoCombinator',
        `${emittedName(code, 'orElse')}(${textOf(code, a)}, () => undefined)`,
      ),
    ),
  ],
  [
    'orDie',
    unary((code, a) =>
      report(
        'autoCombinator',
        `${emittedName(code, 'orElse')}(${textOf(code, a)}, (e) => { throw e; })`,
      ),
    ),
  ],
  ['fail', unary(planFail)],
  [
    'die',
    unary((code, a) =>
      report('autoOp', `${emittedName(code, 'op')}()(async () => { throw ${textOf(code, a)}; })`),
    ),
  ],
  ['flip', unary((code, a) => report('autoFlip', `flip(${textOf(code, a)})`))],
  ['andThen', planAndThen],
  ['flatMap', planAndThen],
  ['filterOrFail', planFilterOrFail],
]);

/** Plans the rewrite of `Effect.<member>(...args)`; undefined when the call shape is left alone. */
export function planCombinator(input: PlanInput): Plan | undefined {
  return PLANNERS.get(input.member)?.(input);
}

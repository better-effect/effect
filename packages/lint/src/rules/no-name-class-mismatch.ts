import type { ESTree, Fixer, Node } from '@oxlint/plugins';
import {
  asNode,
  asRecord,
  identifierName,
  isRecord,
  nodesOf,
  rangeOf,
  span,
  stringTextOf,
} from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { defineYagniRule, readOptions } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { resolveEffectMember } from '../kit/effect-bindings.ts';
import type { EffectBinding } from '../kit/effect-bindings.ts';
import { betterEffectNames, betterEffectNamespaces } from '../kit/better-effect-imports.ts';
import { taggedHeritage } from '../kit/failure-tag.ts';
import { collectBindingsWithGlobals } from '../kit/global-bindings.ts';
import { superTypeArgs } from '../kit/text.ts';
import { withEslintCreate } from '../kit/with-eslint-create.ts';
import { messagesOf } from '../catalogue.ts';
import { constBaseOf } from './no-name-class-mismatch/const-base.ts';
import type { BetterEffectImports } from './no-name-class-mismatch/const-base.ts';

const RULE_NAME = 'no-name-class-mismatch';

export const DEFAULT_ALLOWED_BASES: readonly string[] = Object.freeze([
  'TimeoutLimitError',
  'OpFailure',
]);

const NATIVE_ERRORS: readonly string[] = Object.freeze([
  'Error',
  'TypeError',
  'RangeError',
  'SyntaxError',
  'ReferenceError',
  'EvalError',
  'URIError',
  'AggregateError',
]);

type Bindings = ReadonlyMap<string, EffectBinding>;

interface Mismatch {
  readonly name: string;
  readonly tag: NodeRecord;
}

interface HeldBase {
  readonly at: NodeRecord;
  readonly literals: readonly NodeRecord[];
  readonly shared: boolean;
}

function isErrorLike(name: string): boolean {
  return NATIVE_ERRORS.includes(name) || name.endsWith('Error');
}

function isProgram(node: Node): node is ESTree.Program {
  return asRecord(node)['type'] === 'Program';
}

function quoteOf(tag: NodeRecord): string {
  return tag['type'] === 'TemplateLiteral' ? '`' : String(tag['raw']).charAt(0);
}

function tagArgumentOf(call: NodeRecord): NodeRecord | undefined {
  const first = nodesOf(call['arguments']).at(0);
  return stringTextOf(first) === undefined ? undefined : first;
}

function mismatchOf(node: NodeRecord, call: NodeRecord): Mismatch | undefined {
  const name = identifierName(node['id']);
  const tag = tagArgumentOf(call);
  if (name === undefined || tag === undefined || stringTextOf(tag) === name) return undefined;
  return { name, tag };
}

function renameTag({ name, tag }: Mismatch, literals: readonly NodeRecord[]) {
  const text = stringTextOf(tag);
  const strings = [...literals.filter((literal) => stringTextOf(literal) === text), tag];
  return {
    messageId: 'renameTag',
    fix: (fixer: Fixer) =>
      strings.map((node) =>
        fixer.replaceTextRange(span(node), `${quoteOf(node)}${name}${quoteOf(node)}`),
      ),
  };
}

function baseExpression(base: NodeRecord): NodeRecord {
  const inner = base['expression'];
  return base['type'] === 'TSInstantiationExpression' && isRecord(inner) ? inner : base;
}

function innerCallee(base: NodeRecord): NodeRecord | undefined {
  let current: unknown = base['callee'];
  while (
    isRecord(current) &&
    (current['type'] === 'CallExpression' || current['type'] === 'TSInstantiationExpression')
  ) {
    current = current['type'] === 'CallExpression' ? current['callee'] : current['expression'];
  }
  return isRecord(current) ? current : undefined;
}

function isEffectTaggedError(base: NodeRecord, bindings: Bindings): boolean {
  const callee = innerCallee(base);
  if (base['type'] !== 'CallExpression' || callee === undefined) return false;
  if (callee['type'] !== 'MemberExpression') return false;
  const use = resolveEffectMember(asNode(callee), bindings);
  return (use?.module === 'Data' || use?.module === 'Schema') && use.member === 'TaggedError';
}

const createNoNameClassMismatchRule = (): YagniRule =>
  defineYagniRule({
    name: RULE_NAME,
    meta: {
      type: 'problem',
      hasSuggestions: true,
      schema: [
        {
          type: 'object',
          properties: { allowedBases: { type: 'array', items: { type: 'string' } } },
          additionalProperties: false,
        },
      ],
      docs: {
        description:
          'Require failure classes to extend NamedError with a tag equal to the class name.',
      },
      messages: messagesOf(RULE_NAME),
    },
    defaultOptions: [{ allowedBases: DEFAULT_ALLOWED_BASES }],
    createOnce: (context) => {
      let allowed: ReadonlySet<string> = new Set(DEFAULT_ALLOWED_BASES);
      let bindings: Bindings = new Map();
      let imports: BetterEffectImports = { names: new Map(), namespaces: new Map() };

      const checkTagged = (node: NodeRecord, call: NodeRecord, held?: HeldBase): void => {
        const mismatch = mismatchOf(node, call);
        if (mismatch === undefined) return;
        const literals = held?.literals ?? [];
        context.report({
          node: asNode(held?.at ?? mismatch.tag),
          messageId: 'tagMismatch',
          ...(held?.shared === true ? {} : { suggest: [renameTag(mismatch, literals)] }),
        });
      };

      const checkError = (node: NodeRecord, base: NodeRecord): void => {
        const baseName = String(base['name']);
        if (!isErrorLike(baseName) || allowed.has(baseName)) return;
        const name = identifierName(node['id']);
        const [start, end] = rangeOf(base);
        const suggestible = name !== undefined && superTypeArgs(asNode(node)).length === 0;
        context.report({
          node: asNode(base),
          messageId: 'extendsError',
          ...(suggestible
            ? {
                suggest: [
                  {
                    messageId: 'extendTagged',
                    fix: (fixer: Fixer) =>
                      fixer.replaceTextRange([start, end], `NamedError('${name}')<{}>`),
                  },
                ],
              }
            : {}),
        });
      };

      const checkIdentifier = (node: NodeRecord, base: NodeRecord): void => {
        const found = constBaseOf(context, base, imports);
        if (found === undefined || tagArgumentOf(found.call) === undefined) {
          checkError(node, base);
          return;
        }
        checkTagged(node, found.call, { at: base, literals: found.literals, shared: found.shared });
      };

      const checkClass = (node: Node): void => {
        const record = asRecord(node);
        const superClass = record['superClass'];
        if (!isRecord(superClass)) return;
        const base = baseExpression(superClass);
        const cls = { ...record, superClass: base };
        const tagged = taggedHeritage(cls, imports.names, imports.namespaces);
        if (tagged !== undefined) {
          checkTagged(record, tagged);
        } else if (isEffectTaggedError(base, bindings)) {
          context.report({ node: asNode(superClass), messageId: 'notTagged' });
        } else if (base['type'] === 'Identifier') {
          checkIdentifier(record, base);
        }
      };

      return {
        before(): void {
          const [options] = readOptions<readonly [{ readonly allowedBases: readonly string[] }]>(
            context,
            [{ allowedBases: DEFAULT_ALLOWED_BASES }],
          );
          allowed = new Set(options.allowedBases);
        },
        Program(program: Node): void {
          imports = {
            names: betterEffectNames(program),
            namespaces: betterEffectNamespaces(program),
          };
          bindings = isProgram(program)
            ? collectBindingsWithGlobals(context.sourceCode, program)
            : new Map();
        },
        ClassDeclaration: checkClass,
        ClassExpression: checkClass,
      };
    },
  });

export const noNameClassMismatchRule: YagniRule = Object.freeze(
  withEslintCreate(RULE_NAME, createNoNameClassMismatchRule()),
);

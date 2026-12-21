import type { Definition, Node, Reference, Scope } from '@oxlint/plugins';
import { messagesOf } from '../catalogue.ts';
import { asRecord, identifierName, isRecord, parentOf } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { defineYagniRule, readOptions } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { isUnderRootDir } from '../kit/edges.ts';
import { scopeAt } from '../kit/node-guards.ts';
import { GLOBAL_HOLDERS } from '../kit/platform-globals.ts';
import { isTestFile } from '../kit/test-file.ts';

const GENERIC_ERROR_NAME = 'Error';

export const PLATFORM_ERROR_CLASSES: ReadonlySet<string> = new Set([
  'Error',
  'EvalError',
  'RangeError',
  'ReferenceError',
  'SyntaxError',
  'TypeError',
  'URIError',
  'AggregateError',
  'DOMException',
  'SuppressedError',
]);

export interface NoGenericErrorOptions {
  readonly kernelDirs: readonly string[];
}

export const DEFAULT_NO_GENERIC_ERROR_OPTIONS: NoGenericErrorOptions = Object.freeze({
  kernelDirs: Object.freeze([]),
});

export const UNNAMED_CLASS_NAME = 'UnnamedError';

const GENERIC_ERROR_NAMES: ReadonlySet<string> = new Set([GENERIC_ERROR_NAME]);

const TYPE_DEFINITIONS: ReadonlySet<string> = new Set(['Type']);

const bindsValue = (definition: Definition): boolean => !TYPE_DEFINITIONS.has(definition.type);

function referenceTo(identifier: unknown, innermost: Scope | null): Reference | undefined {
  for (let scope: Scope | null = innermost; scope !== null; scope = scope.upper) {
    const found = scope.references.find(
      (candidate: Reference) => candidate.identifier === identifier,
    );
    if (found !== undefined) return found;
  }
  return undefined;
}

function classNameOf(node: NodeRecord): string {
  const own = identifierName(node['id']);
  if (own !== undefined) return own;
  const parent = parentOf(node);
  if (parent?.['type'] === 'VariableDeclarator' && parent['init'] === node) {
    const bound = identifierName(parent['id']);
    if (bound !== undefined) return bound;
  }
  return UNNAMED_CLASS_NAME;
}

export const noGenericErrorRule: YagniRule = Object.freeze(
  defineYagniRule({
    name: 'no-generic-error',
    meta: {
      type: 'problem',
      schema: [
        {
          type: 'object',
          properties: {
            kernelDirs: {
              type: 'array',
              items: { type: 'string', minLength: 1 },
              description:
                'Folders, relative to the project root, where a class may extend a platform error class.',
            },
          },
          additionalProperties: false,
        },
      ],
      docs: {
        description:
          'Report a bare Error built in non-test code, and a class that extends a platform error class; declare a NamedError class instead.',
      },
      messages: messagesOf('no-generic-error'),
    },
    defaultOptions: [DEFAULT_NO_GENERIC_ERROR_OPTIONS],
    createOnce: (context) => {
      let exempt = false;
      let kernel = false;

      const isGlobalName = (
        identifier: unknown,
        names: ReadonlySet<string>,
      ): identifier is NodeRecord => {
        if (!isRecord(identifier) || identifier['type'] !== 'Identifier') return false;
        const name = identifier['name'];
        if (typeof name !== 'string' || !names.has(name)) return false;
        const scope = scopeAt(context.sourceCode, identifier);
        const reference = referenceTo(identifier, scope);
        if (reference === undefined) return false;
        return reference.resolved?.defs.some(bindsValue) !== true;
      };

      const superclassBase = (superClass: unknown): string | undefined => {
        if (isGlobalName(superClass, PLATFORM_ERROR_CLASSES)) return identifierName(superClass);
        if (!isRecord(superClass) || superClass['type'] !== 'MemberExpression') return undefined;
        if (superClass['computed'] === true) return undefined;
        const holder = superClass['object'];
        const member = identifierName(superClass['property']);
        if (member === undefined || !PLATFORM_ERROR_CLASSES.has(member)) return undefined;
        const holderName = identifierName(holder);
        if (holderName === undefined || !isGlobalName(holder, GLOBAL_HOLDERS)) return undefined;
        return `${holderName}.${member}`;
      };

      const check = (node: Node): void => {
        if (exempt) return;
        if (!isGlobalName(asRecord(node)['callee'], GENERIC_ERROR_NAMES)) return;
        context.report({ node, messageId: 'genericError' });
      };

      const checkClass = (node: Node): void => {
        if (exempt || kernel) return;
        const record = asRecord(node);
        const base = superclassBase(record['superClass']);
        if (base === undefined) return;
        context.report({
          node,
          messageId: 'platformErrorSubclass',
          data: { name: classNameOf(record), base },
        });
      };

      return {
        before(): void {
          exempt = isTestFile(context.filename);
          const [options] = readOptions<readonly [NoGenericErrorOptions]>(context, [
            DEFAULT_NO_GENERIC_ERROR_OPTIONS,
          ]);
          kernel = isUnderRootDir(context.filename, context.cwd, options.kernelDirs);
        },
        NewExpression: check,
        CallExpression: check,
        ClassDeclaration: checkClass,
        ClassExpression: checkClass,
      };
    },
  }),
);

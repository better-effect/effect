import type { Fixer, Node } from '@oxlint/plugins';
import { emittedName } from '../kit/emitted-names.ts';
import { asNode, asRecord, isRecord, nodesOf, rangeOf } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { airlockCall } from '../kit/airlock-text.ts';
import { defineYagniRule, readOptions } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { resolveEffectMember } from '../kit/effect-bindings.ts';
import type { EffectBinding, EffectMember } from '../kit/effect-bindings.ts';
import {
  generatedImportStyle,
  projectRelativePath,
  relativeModuleSpecifier,
} from '../kit/generated.ts';
import { importLineEdit } from '../kit/edits.ts';
import { bindingsOfProgram } from '../kit/global-bindings.ts';
import { returnedExpressions } from '../kit/scan.ts';
import { guideURL } from '../mapping.ts';
import { signalGaps } from './migrate-promise-interop/signal-note.ts';
import { callbackReplacement } from './migrate-promise-interop/callback.ts';
import { messagesOf } from '../catalogue.ts';
import { childOf } from '../kit/node-guards.ts';

type Bindings = ReadonlyMap<string, EffectBinding>;

export const RETHROW_CLASSIFY = '(cause) => { throw cause; }';

export const UNKNOWN_CLASSIFY = '(cause) => new UnknownFailure({ cause })';

export const UNKNOWN_FAILURE_NAME = 'UnknownFailure';

const FUNCTION_TYPES: ReadonlySet<string> = new Set([
  'ArrowFunctionExpression',
  'FunctionExpression',
]);

const LIFTERS: ReadonlySet<string> = new Set(['tryPromise', 'try', 'promise', 'callback']);

function resolveCall(call: NodeRecord, bindings: Bindings): EffectMember | undefined {
  const callee = call['callee'];
  if (!isRecord(callee)) return undefined;
  if (callee['type'] !== 'MemberExpression' && callee['type'] !== 'Identifier') return undefined;
  return resolveEffectMember(asNode(callee), bindings);
}

function propertyName(property: NodeRecord): string | undefined {
  const key = property['key'];
  if (!isRecord(key) || property['computed'] === true) return undefined;
  if (key['type'] === 'Identifier') return String(key['name']);
  return key['type'] === 'Literal' && typeof key['value'] === 'string' ? key['value'] : undefined;
}

function propertyFunctionText(source: string, property: NodeRecord): string | undefined {
  const value = property['value'];
  if (!isRecord(value) || property['kind'] !== 'init') return undefined;
  if (property['method'] !== true) return source.slice(...rangeOf(value));
  const key = childOf(property, 'key');
  if (key === undefined) return undefined;
  const rest = source.slice(rangeOf(key)[1], rangeOf(property)[1]).trimStart();
  return `${value['async'] === true ? 'async ' : ''}function ${rest}`;
}

function importsName(program: NodeRecord, name: string): boolean {
  const body = nodesOf(program['body']);
  return body.some(
    (statement) =>
      statement['type'] === 'ImportDeclaration' &&
      nodesOf(statement['specifiers']).some(
        (specifier) => isRecord(specifier['local']) && specifier['local']['name'] === name,
      ),
  );
}

function tryCatchProperties(
  options: NodeRecord,
): { readonly tryProperty: NodeRecord; readonly catchProperty: NodeRecord } | undefined {
  const byName = new Map<string, NodeRecord>();
  for (const property of nodesOf(options['properties'])) {
    const name = property['type'] === 'Property' ? propertyName(property) : undefined;
    if (name === undefined || byName.has(name)) return undefined;
    byName.set(name, property);
  }
  const tryProperty = byName.get('try');
  const catchProperty = byName.get('catch');
  if (byName.size !== 2 || tryProperty === undefined || catchProperty === undefined) {
    return undefined;
  }
  return { tryProperty, catchProperty };
}

export const migratePromiseInteropRule: YagniRule = Object.freeze(
  defineYagniRule({
    name: 'migrate-promise-interop',
    meta: {
      type: 'problem',
      fixable: 'code',
      schema: [
        {
          type: 'object',
          properties: { createdMark: { type: 'string', pattern: '^[a-z0-9-]+$' } },
          additionalProperties: false,
        },
      ],
      docs: {
        description: 'Replace Effect promise interop constructors with inline airlock calls.',
        url: guideURL('promise-interop'),
      },
      messages: messagesOf('migrate-promise-interop'),
    },
    defaultOptions: [{}],
    createOnce: (context) => {
      let bindings: Bindings = new Map();
      let program: NodeRecord = {};
      let mark: { readonly mark?: string } = {};

      const returnsEffect = (fn: unknown): boolean =>
        isRecord(fn) &&
        FUNCTION_TYPES.has(String(fn['type'])) &&
        returnedExpressions(fn).some(
          (expression) =>
            expression['type'] === 'CallExpression' &&
            resolveCall(expression, bindings)?.module === 'Effect',
        );

      const replaceWith =
        (call: NodeRecord, text: string, withImport: boolean) =>
        (fixer: Fixer): ReturnType<Fixer['replaceTextRange']>[] => {
          const [start, end] = rangeOf(call);
          const edits = [fixer.replaceTextRange([start, end], text)];
          if (!withImport || importsName(program, UNKNOWN_FAILURE_NAME)) return edits;
          const specifier = relativeModuleSpecifier(
            projectRelativePath(context.filename, context.cwd),
            'airlocks/unknown.ts',
            generatedImportStyle(context.sourceCode),
          );
          const line = `import { ${UNKNOWN_FAILURE_NAME} } from '${specifier}';`;
          edits.push(importLineEdit(fixer, asNode(program), line));
          return edits;
        };

      const noteSignalGaps = (lifted: unknown): void => {
        for (const gap of signalGaps(lifted, program, context.sourceCode.text)) {
          context.report({
            node: asNode(gap.call),
            messageId: 'noteSignal',
            data: { name: gap.name },
          });
        }
      };

      const checkCallback = (node: Node, call: NodeRecord, first: NodeRecord): void => {
        const result = callbackReplacement(call, first, context.sourceCode, bindings, mark);
        if (result === undefined) return;
        if ('problem' in result) {
          context.report({
            node,
            messageId: result.problem === 'resume' ? 'fallbackResumeEffect' : 'fallbackFinalizer',
          });
          return;
        }
        context.report({
          node,
          messageId: 'autoCallback',
          fix: replaceWith(call, result.text, false),
        });
      };

      const checkOptions = (node: Node, call: NodeRecord, options: NodeRecord): void => {
        const properties = tryCatchProperties(options);
        if (properties === undefined) return;
        const { tryProperty, catchProperty } = properties;
        if (returnsEffect(catchProperty['value'])) {
          context.report({ node, messageId: 'fallbackCatchEffect' });
          return;
        }
        const source = context.sourceCode.text;
        const airlockOptions = { name: emittedName(context.sourceCode, 'airlock'), ...mark };
        const tryText = propertyFunctionText(source, tryProperty);
        const catchText = propertyFunctionText(source, catchProperty);
        if (tryText === undefined || catchText === undefined) return;
        context.report({
          node,
          messageId: 'autoAirlock',
          fix: replaceWith(call, airlockCall(catchText, tryText, airlockOptions), false),
        });
        noteSignalGaps(tryProperty['value']);
      };

      const check = (node: Node): void => {
        const call = asRecord(node);
        const used = resolveCall(call, bindings);
        if (used?.module !== 'Effect' || !LIFTERS.has(used.member)) return;
        const args = nodesOf(call['arguments']);
        const first = args[0];
        if (args.length !== 1 || first === undefined) return;
        const argText = context.sourceCode.text.slice(...rangeOf(first));
        const airlockOptions = { name: emittedName(context.sourceCode, 'airlock'), ...mark };
        if (used.member === 'callback') {
          checkCallback(node, call, first);
        } else if (used.member === 'promise') {
          context.report({
            node,
            messageId: 'autoAirlock',
            fix: replaceWith(call, airlockCall(RETHROW_CLASSIFY, argText, airlockOptions), false),
          });
          noteSignalGaps(first);
        } else if (first['type'] === 'ObjectExpression') {
          checkOptions(node, call, first);
        } else if (FUNCTION_TYPES.has(String(first['type']))) {
          context.report({
            node,
            messageId: 'autoAirlock',
            fix: replaceWith(call, airlockCall(UNKNOWN_CLASSIFY, argText, airlockOptions), true),
          });
          noteSignalGaps(first);
        }
      };

      return {
        before(): void {
          const [options] = readOptions<readonly [{ readonly createdMark?: string }]>(context, [
            {},
          ]);
          mark = options.createdMark === undefined ? {} : { mark: options.createdMark };
        },
        Program(root: Node): void {
          program = asRecord(root);
          bindings = bindingsOfProgram(context.sourceCode, root);
        },
        CallExpression: check,
      };
    },
  }),
);

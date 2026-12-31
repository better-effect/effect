import type { Context, Node, SourceCode } from '@oxlint/plugins';
import { messagesOf } from '../catalogue.ts';
import { asNode, asRecord, nodesOf, isRecord } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { coreNames, importedCoreMemberOf } from '../kit/core-ops.ts';
import type { CoreNames } from '../kit/core-ops.ts';
import { defineYagniRule, readOptions } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { unwrapped } from '../kit/local-binding.ts';
import { superTypeArgs } from '../kit/text.ts';
import {
  classBodySites,
  constructorSites,
  dataTypeSites,
  siteStart,
} from './no-error-reporting-fields/sites.ts';

const RULE_NAME = 'no-error-reporting-fields';

export const DEFAULT_REPORTING_FIELD_NAMES: readonly string[] = Object.freeze([
  'severity',
  'exitCode',
  'logLevel',
  'ignore',
  'ignored',
  'silent',
  'reportable',
]);

export interface ErrorReportingFieldsOptions {
  readonly fieldNames: readonly string[];
}

export const DEFAULT_ERROR_REPORTING_FIELDS_OPTIONS: ErrorReportingFieldsOptions = Object.freeze({
  fieldNames: DEFAULT_REPORTING_FIELD_NAMES,
});

interface ErrorHeritage {
  readonly data: unknown;
}

function isNamedErrorFactory(
  sourceCode: SourceCode,
  call: NodeRecord | undefined,
  names: CoreNames,
): boolean {
  if (call?.['type'] !== 'CallExpression') return false;
  return importedCoreMemberOf(sourceCode, unwrapped(call['callee']), names) === 'NamedError';
}

function callTypeArgument(call: NodeRecord): unknown {
  const holder = call['typeArguments'] ?? call['typeParameters'];
  return isRecord(holder) ? nodesOf(holder['params'])[0] : undefined;
}

function errorHeritageOf(
  sourceCode: SourceCode,
  cls: NodeRecord,
  names: CoreNames,
): ErrorHeritage | undefined {
  const heritage = unwrapped(cls['superClass']);
  if (heritage?.['type'] !== 'CallExpression') return undefined;
  const onClass = superTypeArgs(asNode(cls))[0];
  if (isNamedErrorFactory(sourceCode, heritage, names)) return { data: onClass };
  if (!isNamedErrorFactory(sourceCode, unwrapped(heritage['callee']), names)) return undefined;
  return { data: onClass ?? callTypeArgument(heritage) };
}

function reportClass(
  context: Context,
  cls: NodeRecord,
  names: CoreNames,
  fields: ReadonlySet<string>,
): void {
  const heritage = errorHeritageOf(context.sourceCode, cls, names);
  if (heritage === undefined) return;
  const sites = [...dataTypeSites(heritage.data), ...classBodySites(cls), ...constructorSites(cls)]
    .filter((site) => fields.has(site.field))
    .toSorted((left, right) => siteStart(left) - siteStart(right));
  for (const site of sites) {
    context.report({
      node: asNode(site.key),
      messageId: 'reportingField',
      data: { field: site.field },
    });
  }
}

export const noErrorReportingFieldsRule: YagniRule = Object.freeze(
  defineYagniRule({
    name: RULE_NAME,
    meta: {
      type: 'suggestion',
      schema: [
        {
          type: 'object',
          additionalProperties: false,
          properties: {
            fieldNames: {
              type: 'array',
              items: { type: 'string', minLength: 1 },
              description: 'The field names to report. The list replaces the default names.',
            },
          },
        },
      ],
      docs: { description: 'Report reporting-policy fields on a NamedError class.' },
      messages: messagesOf(RULE_NAME),
    },
    defaultOptions: [DEFAULT_ERROR_REPORTING_FIELDS_OPTIONS],
    createOnce: (context) => {
      let names: CoreNames = new Map();
      let fields: ReadonlySet<string> = new Set();
      const judge = (node: Node): void => {
        reportClass(context, asRecord(node), names, fields);
      };
      return {
        before(): void {
          const [options] = readOptions<readonly [ErrorReportingFieldsOptions]>(context, [
            DEFAULT_ERROR_REPORTING_FIELDS_OPTIONS,
          ]);
          fields = new Set(options.fieldNames);
        },
        Program(program: Node): void {
          names = coreNames(program);
        },
        ClassDeclaration: judge,
        ClassExpression: judge,
      };
    },
  }),
);

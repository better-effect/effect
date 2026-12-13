import type { Node } from '@oxlint/plugins';
import { asNode, asRecord } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { defineYagniRule, readOptions } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { betterEffectNames, betterEffectNamespaces } from '../kit/better-effect-imports.ts';
import type { BeName } from '../kit/better-effect-imports.ts';
import { taggedHeritage } from '../kit/failure-tag.ts';
import { messagesOf } from '../catalogue.ts';
import {
  classBodySites,
  constructorSites,
  dataTypeSites,
  siteStart,
} from './no-error-reporting-fields/sites.ts';
import type { ReportingSite } from './no-error-reporting-fields/sites.ts';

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

interface Imports {
  readonly names: ReadonlyMap<string, BeName>;
  readonly namespaces: ReadonlyMap<string, string>;
}

function bySource(left: ReportingSite, right: ReportingSite): number {
  return siteStart(left) - siteStart(right);
}

function sitesOf(
  cls: NodeRecord,
  heritage: NodeRecord,
  fields: ReadonlySet<string>,
): readonly ReportingSite[] {
  return [
    ...classBodySites(cls, fields),
    ...constructorSites(cls, fields),
    ...dataTypeSites(cls, heritage, fields),
  ].toSorted(bySource);
}

export const noErrorReportingFieldsRule: YagniRule = Object.freeze(
  defineYagniRule({
    name: RULE_NAME,
    meta: {
      type: 'suggestion',
      schema: [
        {
          type: 'object',
          properties: {
            fieldNames: { type: 'array', items: { type: 'string', minLength: 1 } },
          },
          additionalProperties: false,
        },
      ],
      docs: { description: 'Report reporting-policy fields on a NamedError class.' },
      messages: messagesOf(RULE_NAME),
    },
    defaultOptions: [DEFAULT_ERROR_REPORTING_FIELDS_OPTIONS],
    createOnce: (context) => {
      let fields: ReadonlySet<string> = new Set(DEFAULT_REPORTING_FIELD_NAMES);
      let imports: Imports = { names: new Map(), namespaces: new Map() };

      const checkClass = (node: Node): void => {
        const cls = asRecord(node);
        const heritage = taggedHeritage(cls, imports.names, imports.namespaces);
        if (heritage === undefined) return;
        for (const site of sitesOf(cls, heritage, fields)) {
          context.report({
            node: asNode(site.key),
            messageId: 'reportingField',
            data: { field: site.field },
          });
        }
      };

      return {
        before(): void {
          const [options] = readOptions<readonly [ErrorReportingFieldsOptions]>(context, [
            DEFAULT_ERROR_REPORTING_FIELDS_OPTIONS,
          ]);
          fields = new Set(options.fieldNames);
        },
        Program(program: Node): void {
          imports = {
            names: betterEffectNames(program),
            namespaces: betterEffectNamespaces(program),
          };
        },
        ClassDeclaration: checkClass,
        ClassExpression: checkClass,
      };
    },
  }),
);

import { notImplemented } from '@better-effect/kernel';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';

const WHAT =
  'This error class carries the reporting field `{{field}}`, but how an error is reported is decided at the edge, not on the error';
const FIX =
  'remove the field and add the error to the `exitCode` map of process-main, kept complete with `satisfies`';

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

export const noErrorReportingFieldsRule: YagniRule = Object.freeze(
  defineYagniRule({
    name: 'no-error-reporting-fields',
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
      messages: { reportingField: `${WHAT}. Fix: ${FIX}` },
    },
    defaultOptions: [DEFAULT_ERROR_REPORTING_FIELDS_OPTIONS],
    createOnce: () => notImplemented(),
  }),
);

import { notImplemented } from '@better-effect/kernel';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { guideURL } from '../mapping.ts';

export const migrateRationalRule: YagniRule = Object.freeze(
  defineYagniRule({
    name: 'migrate-rational',
    meta: {
      type: 'problem',
      fixable: 'code',
      schema: [],
      docs: {
        description: 'Rewrite Effect Rational uses to generated fraction functions.',
        url: guideURL('rule-migrate-rational'),
      },
      messages: {
        autoFraction:
          'This use of Rational has a counterpart in src/migrated/rational.ts. Fix: Write {{name}} from src/migrated/rational.ts; see #rule-migrate-rational',
        fallbackShape:
          'This use of Rational has a shape with no automatic rewrite. Fix: Write a direct call such as Rational.sum(left, right), then run better-effect check --fix again; see #rule-migrate-rational',
        fallbackMixedFile:
          'This Rational use stays, because of {{reason}}. Fix: Move {{reason}} out of this file, then run better-effect check --fix again; see #rule-migrate-rational',
      },
    },
    createOnce() {
      return notImplemented();
    },
  }),
);

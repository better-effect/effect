import { runRuleCases } from '../harness.ts';
import type { InvalidCase } from '../harness.ts';
import { TYPE_FIRST, MAKE, source, lines } from '../support/inline-op-binding-cases.ts';
import { reportWithSuggestions } from '../support/cases.ts';
import { migrateGenRule } from '../../src/rules/migrate-gen.ts';

const typedHead = source(
  TYPE_FIRST,
  MAKE,
  'class Rejected {}',
  'class DiscoveryFailed {}',
  'declare const x: number;',
  'declare const verify: (x: number) => Effect<string, Rejected | DiscoveryFailed>;',
);
const typedOutput = (spec: string): string =>
  lines(
    typedHead,
    `make<${spec}>('file_L8')(async ({ use }) => { return await use(verify(x)); });`,
  );

const typedCase: InvalidCase = {
  name: '[migrate-gen][T-5241-58] the suggestion and fix use the same value import',
  code: lines(typedHead, 'Effect.gen(function* () { return yield* verify(x); });'),
  errors: [
    reportWithSuggestions('autoGen', [
      {
        messageId: 'inlineSpec',
        output: typedOutput('{ errors: Rejected | DiscoveryFailed }'),
      },
    ]),
  ],
  output: typedOutput(
    '{ errors: ErrorOf<ReturnType<typeof verify>>; deps: Deps<ReturnType<typeof verify>> }',
  ),
  followUp: true,
};

runRuleCases(
  'migrate-gen-inline-op-binding-typed',
  migrateGenRule,
  { valid: [], invalid: [typedCase] },
  { hosts: ['eslint'], typed: true },
);

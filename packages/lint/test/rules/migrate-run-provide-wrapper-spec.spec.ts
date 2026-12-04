import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import { migrateRunRule } from '../../src/rules/migrate-run.ts';

const lines = (...rows: string[]): string => rows.join('\n');

const HINT = [{ factoryMapImports: ['secrets'] }];
const STRIPE = 'const stripeLayer = (key: string) => ({ stripe: () => ({ key }) });';
const FLAKY = 'const flaky = { store: () => impl };';
const BUILT_FLAKY = 'await use(wire(flaky, { retryFailedBuild: false }).deps)';
const JOB_SPEC = 'ErrorOf<typeof job>';
const FLAKY_DEPS = 'Omit<Deps<typeof job>, keyof typeof flaky>';
const FLAKY_WRAPPER = `op<{ errors: ${JOB_SPEC} | WireErrors<typeof flaky>; deps: ${FLAKY_DEPS} }>`;

const ENSURE_ERRORS =
  'ErrorOf<ReturnType<typeof ensure>> | WireErrors<ReturnType<typeof stripeLayer>> | WireErrors<typeof secrets>';
const ENSURE_DEPS =
  'Omit<Deps<ReturnType<typeof ensure>>, keyof ReturnType<typeof stripeLayer> | keyof typeof secrets>';

const valid: ValidCase[] = [
  {
    name: '[migrate-run][T-1372] an already built wrapper with its spec stays',
    code: lines(
      FLAKY,
      `export const main = op<{ errors: ${JOB_SPEC} | WireErrors<typeof flaky>; deps: ${FLAKY_DEPS} }>('main')(async ({ use }) =>`,
      `  use(${FLAKY_WRAPPER}('sample_L3')(async ({ use }) => use(provide(job, ${BUILT_FLAKY})))),`,
      ');',
    ),
  },
];

const invalid: InvalidCase[] = [
  {
    name: '[migrate-run][T-1372] a wrapper nested in an op with a spec states its spec and extends the enclosing spec',
    code: lines(
      STRIPE,
      "export const main = op<{ errors: ErrorOf<typeof first>; deps: Deps<typeof first> }>('main')(async ({ use }) => {",
      '  const key = await use(first);',
      '  return await use(provide(ensure(key), { ...stripeLayer(key), ...secrets }));',
      '});',
    ),
    options: HINT,
    filename: 'src/sample.ts',
    errors: [reportAt('autoRunFactoryDeps', 4, 20)],
    output: lines(
      STRIPE,
      `export const main = op<{ errors: ErrorOf<typeof first> | ${ENSURE_ERRORS}; deps: Deps<typeof first> & ${ENSURE_DEPS} }>('main')(async ({ use }) => {`,
      '  const key = await use(first);',
      `  return await use(op<{ errors: ${ENSURE_ERRORS}; deps: ${ENSURE_DEPS} }>('sample_L4')(async ({ use }) => use(provide(ensure(key), await use(wire({ ...stripeLayer(key), ...secrets }, { retryFailedBuild: false }).deps)))));`,
      '});',
    ),
  },
  {
    name: '[migrate-run][T-1372] an enclosing op without a spec gets one',
    code: "export const main = op('main')(async ({ use }) => use(provide(job, { store: () => impl })));",
    filename: 'src/sample.ts',
    errors: [reportAt('autoRunFactoryDeps', 1, 55)],
    output: `export const main = op<{ errors: ${JOB_SPEC}; deps: Omit<Deps<typeof job>, 'store'> }>('main')(async ({ use }) => use(op<{ errors: ${JOB_SPEC}; deps: Omit<Deps<typeof job>, 'store'> }>('sample_L1')(async ({ use }) => use(provide(job, await use(wire({ store: () => impl }, { retryFailedBuild: false }).deps))))));`,
  },
  {
    name: '[migrate-run][T-1372] a missing deps member is added to the enclosing spec',
    code: lines(
      FLAKY,
      "export const main = op<{ errors: Refused }>('main')(async ({ use }) => {",
      '  await use(provide(job, flaky));',
      '});',
    ),
    filename: 'src/sample.ts',
    errors: [reportAt('autoRunFactoryDeps', 3, 13)],
    output: lines(
      FLAKY,
      `export const main = op<{ deps: ${FLAKY_DEPS}; errors: Refused | ${JOB_SPEC} | WireErrors<typeof flaky> }>('main')(async ({ use }) => {`,
      `  await use(${FLAKY_WRAPPER}('sample_L3')(async ({ use }) => use(provide(job, ${BUILT_FLAKY}))));`,
      '});',
    ),
  },
  {
    name: '[migrate-run][T-1372] a union deps type of the enclosing spec is kept whole',
    code: lines(
      FLAKY,
      "export const main = op<{ errors: Refused; deps: A | B }>('main')(async ({ use }) => {",
      '  await use(provide(job, flaky));',
      '});',
    ),
    filename: 'src/sample.ts',
    errors: [reportAt('autoRunFactoryDeps', 3, 13)],
    output: lines(
      FLAKY,
      `export const main = op<{ errors: Refused | ${JOB_SPEC} | WireErrors<typeof flaky>; deps: (A | B) & ${FLAKY_DEPS} }>('main')(async ({ use }) => {`,
      `  await use(${FLAKY_WRAPPER}('sample_L3')(async ({ use }) => use(provide(job, ${BUILT_FLAKY}))));`,
      '});',
    ),
  },
  {
    name: '[migrate-run][T-1372] an entry the enclosing spec already holds is not written twice',
    code: lines(
      FLAKY,
      `export const main = op<{ errors: ${JOB_SPEC}; deps: ${FLAKY_DEPS} }>('main')(async ({ use }) => {`,
      '  await use(provide(job, flaky));',
      '});',
    ),
    filename: 'src/sample.ts',
    errors: [reportAt('autoRunFactoryDeps', 3, 13)],
    output: lines(
      FLAKY,
      `export const main = op<{ errors: ${JOB_SPEC} | WireErrors<typeof flaky>; deps: ${FLAKY_DEPS} }>('main')(async ({ use }) => {`,
      `  await use(${FLAKY_WRAPPER}('sample_L3')(async ({ use }) => use(provide(job, ${BUILT_FLAKY}))));`,
      '});',
    ),
  },
  {
    name: '[migrate-run][T-1372] an operand declared inside the enclosing op leaves the enclosing spec alone (invalid)',
    code: lines(
      FLAKY,
      "export const main = op<{ errors: Refused }>('main')(async ({ use }) => {",
      '  const job = make();',
      '  await use(provide(job, flaky));',
      '});',
    ),
    filename: 'src/sample.ts',
    errors: [reportAt('autoRunFactoryDeps', 4, 13)],
    output: lines(
      FLAKY,
      "export const main = op<{ errors: Refused }>('main')(async ({ use }) => {",
      '  const job = make();',
      `  await use(${FLAKY_WRAPPER}('sample_L4')(async ({ use }) => use(provide(job, ${BUILT_FLAKY}))));`,
      '});',
    ),
  },
  {
    name: '[migrate-run][T-1372] an enclosing spec that is a named type is left alone (invalid)',
    code: lines(
      FLAKY,
      "export const main = op<MainSpec>('main')(async ({ use }) => use(provide(job, flaky)));",
    ),
    filename: 'src/sample.ts',
    errors: [reportAt('autoRunFactoryDeps', 2, 65)],
    output: lines(
      FLAKY,
      `export const main = op<MainSpec>('main')(async ({ use }) => use(${FLAKY_WRAPPER}('sample_L2')(async ({ use }) => use(provide(job, ${BUILT_FLAKY})))));`,
    ),
  },
  {
    name: '[migrate-run][T-1372] an operand without a type query keeps the wrapper without a spec (exceptional)',
    code: lines(
      FLAKY,
      "export const main = op<{ errors: Refused }>('main')(async ({ use }) => use(provide(jobs[0], flaky)));",
    ),
    filename: 'src/sample.ts',
    errors: [reportAt('autoRunFactoryDeps', 2, 76)],
    output: lines(
      FLAKY,
      `export const main = op<{ errors: Refused }>('main')(async ({ use }) => use(op('sample_L2')(async ({ use }) => use(provide(jobs[0], ${BUILT_FLAKY})))));`,
    ),
  },
  {
    name: '[migrate-run][T-1372] a factory map with a computed key keeps the wrapper without a spec (exceptional)',
    code: "export const main = op<{ errors: Refused }>('main')(async ({ use }) => use(provide(job, { [key]: () => impl })));",
    filename: 'src/sample.ts',
    errors: [reportAt('autoRunFactoryDeps', 1, 76)],
    output:
      "export const main = op<{ errors: Refused }>('main')(async ({ use }) => use(op('sample_L1')(async ({ use }) => use(provide(job, await use(wire({ [key]: () => impl }, { retryFailedBuild: false }).deps))))));",
  },
];

runRuleCases('migrate-run', migrateRunRule, { valid, invalid }, { hosts: ['eslint'] });

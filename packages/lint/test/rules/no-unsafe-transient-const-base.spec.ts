import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import { noUnsafeTransientRule } from '../../src/rules/no-unsafe-transient.ts';

const lines = (...rows: string[]): string => rows.join('\n');

const CORE = "import { airlock, NamedError } from '@better-effect/core';";
const BUSY_BASE = "const BusyBase = NamedError('Busy');";
const BUSY = 'export class Busy extends BusyBase<{}> { readonly transient = false; }';
const RETRY = "export const run = airlock({ classify, retryOnError: (e) => e.name === 'Busy' });";

const valid: ValidCase[] = [
  {
    name: '[UTB-05] [regression] a let base is not read',
    code: lines(CORE, "let BusyBase = NamedError('Busy');", BUSY, RETRY),
  },
  {
    name: '[UTB-06] [regression] a const base made by a function other than NamedError is not read',
    code: lines(CORE, "const BusyBase = makeBase('Busy');", BUSY, RETRY),
  },
  {
    name: '[UTB-07] [regression] a const base whose tag is a variable is not compared',
    code: lines(CORE, 'const BusyBase = NamedError(tag);', BUSY, RETRY),
  },
  {
    name: '[UTB-08] [regression] a class on a const base that declares transient = true is not reported',
    code: lines(
      CORE,
      BUSY_BASE,
      'export class Busy extends BusyBase<{}> { readonly transient = true; }',
      RETRY,
    ),
  },
];

const invalid: InvalidCase[] = [
  {
    name: '[UTB-01] a tag comparison finds the unsafe class on a const base',
    code: lines(CORE, BUSY_BASE, BUSY, RETRY),
    errors: [reportAt('retryNotTransient', 4, 72, { name: 'Busy' })],
    output: null,
  },
  {
    name: '[UTB-02] a tag list finds the unsafe class on a frozen const base',
    code: lines(
      CORE,
      "const BusyBase = Object.freeze(NamedError('Busy'));",
      BUSY,
      "export const run = airlock({ classify, retryOnError: ['Busy'] });",
    ),
    errors: [reportAt('retryNotTransient', 4, 55, { name: 'Busy' })],
    output: null,
  },
  {
    name: '[UTB-03] the unsafe one of two classes on one const base is named',
    code: lines(
      CORE,
      BUSY_BASE,
      'export class Calm extends BusyBase<{}> { readonly transient = true; }',
      BUSY,
      RETRY,
    ),
    errors: [reportAt('retryNotTransient', 5, 72, { name: 'Busy' })],
    output: null,
  },
  {
    name: '[UTB-04] a const base from a namespace import is read',
    code: lines(
      "import * as core from '@better-effect/core';",
      "const BusyBase = core.NamedError('Busy');",
      BUSY,
      "export const run = core.airlock({ classify, retryOnError: 'Busy' });",
    ),
    errors: [reportAt('retryNotTransient', 4, 59, { name: 'Busy' })],
    output: null,
  },
  {
    name: '[UTB-09] a const base from a renamed import is read',
    code: lines(
      "import { airlock, NamedError as Named } from '@better-effect/core';",
      "const BusyBase = Named('Busy');",
      BUSY,
      RETRY,
    ),
    errors: [reportAt('retryNotTransient', 4, 72, { name: 'Busy' })],
    output: null,
  },
  {
    name: '[UTB-10] a class expression on a const base is read',
    code: lines(
      CORE,
      BUSY_BASE,
      'export const Busy = class extends BusyBase<{}> { readonly transient = false; };',
      RETRY,
    ),
    errors: [reportAt('retryNotTransient', 4, 72, { name: 'Busy' })],
    output: null,
  },
];

runRuleCases(
  'no-unsafe-transient (const base)',
  noUnsafeTransientRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);

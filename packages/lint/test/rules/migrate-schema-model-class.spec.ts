import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { report, reportAt } from '../support/cases.ts';
import { migrateSchemaRule } from '../../src/rules/migrate-schema.ts';

const lines = (...rows: string[]): string => rows.join('\n');
const HEAD_BARREL = "import { Model } from 'effect/unstable/schema';";
const USER_CLASS = "class User extends Model.Class<User>('User')({ id: Schema.String }) {}";

const valid: ValidCase[] = [
  {
    name: '[MCL-06] [regression] a local const named Model is not reported @DL-134',
    code: lines('const Model = { Class: () => 1 };', 'export const a = Model.Class();'),
  },
  {
    name: '[MCL-06] [regression] a Model from another package is not reported @DL-134',
    code: lines("import { Model } from 'other-package';", USER_CLASS),
  },
  {
    name: '[MCL-06] [regression] a Model shadowed by a parameter is not reported @DL-134',
    code: lines(HEAD_BARREL, "export const make = (Model: Other) => Model.Class('User');"),
  },
  {
    name: '[MCL-06] [regression] the Class of another member of the barrel is not reported @DL-134',
    code: lines(
      "import { VariantSchema } from 'effect/unstable/schema';",
      "export const User = VariantSchema.Class('User');",
    ),
  },
  {
    name: '[MCL-06] [regression] a computed read of Class is not reported @DL-134',
    code: lines(HEAD_BARREL, "export const make = Model['Class'];"),
  },
  {
    name: '[MCL-07] [regression] a file with no import of effect is not reported @DL-134',
    code: USER_CLASS,
  },
];

const invalid: InvalidCase[] = [
  {
    name: '[MCL-01] the class form with the barrel import is reported with no fix @DL-134',
    code: lines(HEAD_BARREL, USER_CLASS),
    errors: [reportAt('fallbackModelClass', 2, 20)],
    output: null,
  },
  {
    name: '[MCL-02] the bare call with a namespace import of the Model module is reported @DL-134',
    code: lines(
      "import * as Model from 'effect/unstable/schema/Model';",
      "export const User = Model.Class<User>('User')({ id: Schema.String });",
    ),
    errors: [reportAt('fallbackModelClass', 2, 21)],
    output: null,
  },
  {
    name: '[MCL-03] a named import of Class from the Model module is reported at the callee @DL-134',
    code: lines(
      "import { Class } from 'effect/unstable/schema/Model';",
      "export const User = Class<User>('User')({ id: Schema.String });",
    ),
    errors: [reportAt('fallbackModelClass', 2, 21)],
    output: null,
  },
  {
    name: '[MCL-04] an alias of the barrel import is reported @DL-134',
    code: lines(
      "import { Model as M } from 'effect/unstable/schema';",
      "class User extends M.Class<User>('User')({ id: Schema.String }) {}",
    ),
    errors: [reportAt('fallbackModelClass', 2, 20)],
    output: null,
  },
  {
    name: '[MCL-05] two classes in one file are reported once each, in source order @DL-134',
    code: lines(
      HEAD_BARREL,
      USER_CLASS,
      "class Post extends Model.Class<Post>('Post')({ id: Schema.String }) {}",
    ),
    errors: [reportAt('fallbackModelClass', 2, 20), reportAt('fallbackModelClass', 3, 20)],
    output: null,
  },
  {
    name: '[MCL-08] Schema.Class and Schema.Struct keep their reports beside a Model.Class @DL-134',
    code: lines(
      "import { Schema } from 'effect';",
      HEAD_BARREL,
      "class User extends Model.Class<User>('User')({ id: userId }) {}",
      "class Req extends Schema.Class<Req>('Req')({ a: aField }) {}",
      'const Payload = Schema.Struct({ id: Schema.String });',
    ),
    errors: [
      report('fallbackModelClass'),
      report('fallbackTransform'),
      report('autoStruct'),
      report('autoString'),
    ],
    output: lines(
      "import { Schema } from 'effect';",
      HEAD_BARREL,
      "class User extends Model.Class<User>('User')({ id: userId }) {}",
      "class Req extends Schema.Class<Req>('Req')({ a: aField }) {}",
      'const Payload = z.object({ id: z.string() });',
    ),
    followUp: true,
  },
];

runRuleCases(
  'migrate-schema',
  migrateSchemaRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);

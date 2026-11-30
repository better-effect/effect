/*
# Feature: migrate-services rewrites a function that returns a layer into a function that returns a factory map (T-1311)

The scenarios are also in the header of `packages/lint/test/rules/migrate-services-layer-factory.spec.ts`; unit tests are generated from this description. CLI scenario: `packages/cli/test/codemod-layer-factory.spec.ts`; parity fixture: `tools/fixtures/lint-parity/migrate/{src,expected}/services-factory.ts`; catalogue pin: `packages/lint/test/catalogue.spec.ts` (T-1311).

Router evidence (T-852, read only): `src/config.ts` `routerConfigFromEnv` in the migrated tree held `=> { routerConfig: () => ...; }`, a block body that only holds a label, and kept the `Layer.Layer<RouterConfig, ConfigInvalid>` return type.

Idea: the factory map that replaces a layer call is an object literal. As the body of an arrow function it must be parenthesised, or it reads as a block. A return annotation `Layer.Layer<X, E>` (an error type, or a requirement) has no factory-map type: the error comes from the op that the factory runs, so the annotation is dropped and inferred. A single-service annotation `Layer.Layer<X>` keeps its existing rewrite `{ x: () => X }`. New message id `autoLayerReturnType`.

```gherkin
@rule:migrate-services @fix:auto @map:Layer.effect @T-1311 @router:src/config.ts:80
Scenario: an arrow returning Layer.effect with an error type in its annotation
  Given an arrow function with the return type `Layer.Layer<Config, BadConfig>` whose expression body is `Layer.effect(Config, build(env))`
  When the rule runs with --fix
  Then it reports `autoLayerReturnType` at the annotation (2:40) and `autoLayerEntry` at the call (2:74)
  And the annotation is gone and the body is the parenthesised map `({ config: () => build(env) })`
```
```ts
export const configLayer = (env: Env): Layer.Layer<Config, BadConfig> => Layer.effect(Config, build(env));
```
```ts
export const configLayer = (env: Env) => ({ config: () => build(env) });
```

```gherkin
@rule:migrate-services @fix:auto @map:Layer.succeed @T-1311
Scenario: a single-service annotation keeps its factory map type and the body is parenthesised
  Given an arrow function with the return type `Layer.Layer<Store>` whose expression body is `Layer.succeed(Store)({ load })`
  When the rule runs with --fix
  Then it reports `autoLayerType` at 2:39 and `autoLayerEntry` at 2:61
  And the return type is `{ store: () => Store }` and the body is `({ store: (): Store => ({ load: (id) => f(id) }) })`
```
```ts
export const storeLayer = (f: Fetch): Layer.Layer<Store> => Layer.succeed(Store)({ load: (id) => f(id) });
```
```ts
export const storeLayer = (f: Fetch): { store: () => Store } => ({ store: (): Store => ({ load: (id) => f(id) }) });
```

```gherkin
@rule:migrate-services @fix:auto @map:Layer.mergeAll @T-1311
Scenario: a merge as the expression body of an arrow becomes a parenthesised spread map
  Given `() => Layer.mergeAll(a, b)` with no return type
  When the rule runs with --fix
  Then it reports `autoLayerMerge` at 2:26 and the body is `({ ...a, ...b })`
```
```ts
export const all = () => Layer.mergeAll(a, b);
```
```ts
export const all = () => ({ ...a, ...b });
```

```gherkin
@rule:migrate-services @fix:auto @map:Layer.succeed @T-1311
Scenario: a body that is already parenthesised gets no second pair
  Given `() => (Layer.succeed(Store)(impl))`
  When the rule runs with --fix
  Then it reports `autoLayerEntry` at 2:28 and the output has exactly one pair of parentheses around the map
```
```ts
export const live = () => (Layer.succeed(Store)(impl));
```
```ts
export const live = () => ({ store: () => impl });
```

```gherkin
@rule:migrate-services @fix:auto @map:Layer.effect @T-1311
Scenario: a function with a block body that returns the layer drops its annotation
  Given a function declaration with the return type `Layer.Layer<Config, BadConfig>` whose only statement is `return Layer.effect(Config, build(env))`
  When the rule runs with --fix
  Then it reports `autoLayerReturnType` at 2:40 and `autoLayerEntry` at 3:10
  And the annotation is gone and the return statement returns the map without extra parentheses
```
```ts
export function configLayer(env: Env): Layer.Layer<Config, BadConfig> {
  return Layer.effect(Config, build(env));
}
```
```ts
export function configLayer(env: Env) {
  return { config: () => build(env) };
}
```

```gherkin
@rule:migrate-services @fix:auto @map:Layer.effect @T-1311
Scenario: an annotation with a requirement argument is dropped as well
  Given the return type `Layer.Layer<Config, BadConfig, Base>` and the expression body `Layer.effect(Config, build(env))`
  When the rule runs with --fix
  Then it reports `autoLayerReturnType` at 2:40 and `autoLayerEntry` at 2:80, and the output has no annotation
```
```ts
export const configLayer = (env: Env): Layer.Layer<Config, BadConfig, Base> => Layer.effect(Config, build(env));
```
```ts
export const configLayer = (env: Env) => ({ config: () => build(env) });
```

```gherkin
@rule:migrate-services @fix:none @T-1311
Scenario: an annotation whose function does not return a rewritable layer call stays a fallback (exceptional)
  Given the return type `Layer.Layer<Config, BadConfig>` and the body `Layer.scoped(Config, acquire(env))`
  When the rule runs
  Then it reports `fallbackLayer` for the annotation (2:35) and for the call (2:69) and the text does not change
```
```ts
export const scoped = (env: Env): Layer.Layer<Config, BadConfig> => Layer.scoped(Config, acquire(env));
```

```gherkin
@rule:migrate-services @fix:none @T-1311
Scenario: a function that is already a factory map arrow is not reported (valid)
  Given `(env: Env) => ({ config: () => build(env) })`
  When the rule runs
  Then it reports nothing
```
```ts
export const configLayer = (env: Env) => ({ config: () => build(env) });
```

```gherkin
@rule:cli @T-1311 @router:src/config.ts:80
Scenario: the codemod rewrites the router shape and a second run changes nothing
  Given a real project with a file that holds the first scenario's source
  When the codemod runs twice
  Then the file has no `Layer.Layer`, holds `=> ({ config: () =>` and no block-body label `=> {`
  And the second run leaves the text as it was
```

Unit tests are generated from this BDD description.
*/

import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { report, reportAt } from '../support/cases.ts';
import { migrateServicesRule } from '../../src/rules/migrate-services.ts';

// The scenarios omit imports; this header is prepended to code and output (reports then sit one line lower).
const HEADER = "import { Context, Effect, Layer, ManagedRuntime } from 'effect';\n";
const withHeader = (code: string): string => `${HEADER}${code}`;
const lines = (...rows: string[]): string => rows.join('\n');

const valid: ValidCase[] = [
  {
    name: '[migrate-services] [T-1311] a function that is already a factory map arrow is not reported',
    code: withHeader('export const configLayer = (env: Env) => ({ config: () => build(env) });'),
  },
  {
    name: '[migrate-services] [T-1311] a function returning a plain map under a map type is not reported',
    code: withHeader(
      'export const storeLayer = (f: Fetch): { store: () => Store } => ({ store: () => impl(f) });',
    ),
  },
];

const invalid: InvalidCase[] = [
  {
    name: '[migrate-services] [T-1311] an arrow returning Layer.effect with an error type in its annotation',
    code: withHeader(
      'export const configLayer = (env: Env): Layer.Layer<Config, BadConfig> => Layer.effect(Config, build(env));',
    ),
    errors: [reportAt('autoLayerReturnType', 2, 40), reportAt('autoLayerEntry', 2, 74)],
    output: withHeader('export const configLayer = (env: Env) => ({ config: () => build(env) });'),
  },
  {
    name: '[migrate-services] [T-1311] a single-service annotation keeps its factory map type and the body is parenthesised',
    code: withHeader(
      'export const storeLayer = (f: Fetch): Layer.Layer<Store> => Layer.succeed(Store)({ load: (id) => f(id) });',
    ),
    errors: [reportAt('autoLayerType', 2, 39), reportAt('autoLayerEntry', 2, 61)],
    output: withHeader(
      'export const storeLayer = (f: Fetch): { store: () => Store } => ({ store: (): Store => ({ load: (id) => f(id) }) });',
    ),
  },
  {
    name: '[migrate-services] [T-1311] a merge as the expression body of an arrow becomes a parenthesised spread map',
    code: withHeader('export const all = () => Layer.mergeAll(a, b);'),
    errors: [reportAt('autoLayerMerge', 2, 26)],
    output: withHeader('export const all = () => ({ ...a, ...b });'),
  },
  {
    name: '[migrate-services] [T-1311] a body that is already parenthesised gets no second pair',
    code: withHeader('export const live = () => (Layer.succeed(Store)(impl));'),
    errors: [reportAt('autoLayerEntry', 2, 28)],
    output: withHeader('export const live = () => ({ store: () => impl });'),
  },
  {
    name: '[migrate-services] [T-1311] a function with a block body that returns the layer drops its annotation',
    code: withHeader(
      lines(
        'export function configLayer(env: Env): Layer.Layer<Config, BadConfig> {',
        '  return Layer.effect(Config, build(env));',
        '}',
      ),
    ),
    errors: [reportAt('autoLayerReturnType', 2, 40), reportAt('autoLayerEntry', 3, 10)],
    output: withHeader(
      lines(
        'export function configLayer(env: Env) {',
        '  return { config: () => build(env) };',
        '}',
      ),
    ),
  },
  {
    name: '[migrate-services] [T-1311] an annotation with a requirement argument is dropped as well',
    code: withHeader(
      'export const configLayer = (env: Env): Layer.Layer<Config, BadConfig, Base> => Layer.effect(Config, build(env));',
    ),
    errors: [reportAt('autoLayerReturnType', 2, 40), reportAt('autoLayerEntry', 2, 80)],
    output: withHeader('export const configLayer = (env: Env) => ({ config: () => build(env) });'),
  },
  {
    name: '[migrate-services] [T-1311] an annotation whose function does not return a rewritable layer call stays a fallback',
    code: withHeader(
      'export const scoped = (env: Env): Layer.Layer<Config, BadConfig> => Layer.scoped(Config, acquire(env));',
    ),
    errors: [report('fallbackLayer'), report('fallbackLayer')],
    output: null,
  },
];

runRuleCases(
  'migrate-services',
  migrateServicesRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);

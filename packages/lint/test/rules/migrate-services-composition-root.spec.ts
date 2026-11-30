/*
# Feature: migrate-services rewrites the layer composition root (T-1312, router upgrade T-852)

The scenarios are also in the header of `packages/lint/test/rules/migrate-services-composition-root.spec.ts`; unit tests are generated from this description. CLI scenarios: `packages/cli/test/codemod-composition-root.spec.ts`; parity fixture: `tools/fixtures/lint-parity/migrate/{src,expected}/services-composition.ts`; catalogue pin: `packages/lint/test/catalogue.spec.ts` (T-1312); site-key case: `packages/lint/test/support/site-cases.ts`.

Router evidence (T-852, read only): in the migrated tree the layer assembly read `{ ...a, ...b }.pipe({ ...adapters })` (a pipe call on an object literal), the helper that takes layers kept `adapters: Layer.Layer<RouterAdapters, E>` and `delivery: Layer.Layer<Delivery, never, RouterConfig>`, its return type stayed `Layer.Layer<RouterServices, E>`, and the handler maker passed its `Layer`-typed parameter to `wire(...)`, so tsc reported TS2345.

Idea: a layer is a factory map. `recv.pipe(Layer.provideMerge(x), Layer.provide(y))` is the union of the maps of `recv`, `x` and `y`: `{ ...recv, ...x, ...y }`. A parameter that held a layer holds a map, so a parameter annotation `Layer.Layer<A, E[, R]>` that has no single-service map type becomes the plain factory-map type `Record<string, (deps: never) => unknown>` (the shape every `wire` entry has). The return annotation of a function that returns such a pipe is dropped, like T-1311. A receiver of a `.pipe` call that cannot be rewritten as a whole is not rewritten alone: it is a fallback, so the output never holds a `.pipe` call on an object literal. New message id `autoLayerParamType`.

```gherkin
@rule:migrate-services @fix:auto @map:Layer.mergeAll @map:Layer.provideMerge @T-1312 @router:src/handler.ts:149
Scenario: the router composition function
  Given a function with the parameters `adapters: Layer.Layer<Adapters, E>` and `delivery: Layer.Layer<Delivery, never, Config> = deliveryAlb`, the return type `Layer.Layer<Services, E>` and the body `return Layer.mergeAll(discovery, secret, delivery).pipe(Layer.provideMerge(adapters))`
  When the rule runs with --fix
  Then it reports `autoLayerParamType` at both parameter annotations, `autoLayerReturnType` at the return annotation and `autoLayerMerge` at the pipe call
  And the parameters are typed `Record<string, (deps: never) => unknown>`, the return annotation is gone and the function returns `{ ...discovery, ...secret, ...delivery, ...adapters }`
  And the type parameter `<E>` that nothing reads any more is dropped (T-1391)
```
```ts
export function routerLayer<E>(adapters: Layer.Layer<Adapters, E>, delivery: Layer.Layer<Delivery, never, Config> = deliveryAlb): Layer.Layer<Services, E> {
  return Layer.mergeAll(discovery, secret, delivery).pipe(Layer.provideMerge(adapters));
}
```
```ts
export function routerLayer(adapters: Record<string, (deps: never) => unknown>, delivery: Record<string, (deps: never) => unknown> = deliveryAlb) {
  return { ...discovery, ...secret, ...delivery, ...adapters };
}
```

```gherkin
@rule:migrate-services @fix:auto @map:Layer.provide @T-1312
Scenario: a pipe as the expression body of an arrow becomes a parenthesised map
  Given `() => a.pipe(Layer.provide(b))`
  When the rule runs with --fix
  Then it reports `autoLayerMerge` at the pipe call and the output is `() => ({ ...a, ...b })`
```
```ts
export const both = () => a.pipe(Layer.provide(b));
```
```ts
export const both = () => ({ ...a, ...b });
```

```gherkin
@rule:migrate-services @fix:auto @map:Layer.provideMerge @T-1312
Scenario: several layer operators in one pipe are all merged, in order
  Given `a.pipe(Layer.provide(b), Layer.provideMerge(c))`
  When the rule runs with --fix
  Then the output is `{ ...a, ...b, ...c }`
```
```ts
export const all = a.pipe(Layer.provide(b), Layer.provideMerge(c));
```
```ts
export const all = { ...a, ...b, ...c };
```

```gherkin
@rule:migrate-services @fix:auto @map:Layer.succeed @map:Layer.provideMerge @T-1312
Scenario: the receiver is an entry layer
  Given `Layer.succeed(Store)(impl).pipe(Layer.provideMerge(base))`
  When the rule runs with --fix
  Then the output is `{ store: () => impl, ...base }`
```
```ts
export const live = Layer.succeed(Store)(impl).pipe(Layer.provideMerge(base));
```
```ts
export const live = { store: () => impl, ...base };
```

```gherkin
@rule:migrate-services @fix:auto @map:ManagedRuntime.make @T-1312 @router:src/handler.ts:161
Scenario: a runtime over a layer parameter
  Given `async function start(layer: Layer.Layer<Services, E>) { const rt = ManagedRuntime.make(layer); await rt.dispose(); }`
  When the rule runs with --fix
  Then the parameter is typed `Record<string, (deps: never) => unknown>` and the runtime is `wire(layer, { retryFailedBuild: false })`, so `wire` receives a map
  And the unread type parameter `<E>` is dropped (T-1391)
```
```ts
export async function start<E>(layer: Layer.Layer<Services, E>) {
  const rt = ManagedRuntime.make(layer);
  await rt.dispose();
}
```
```ts
export async function start(layer: Record<string, (deps: never) => unknown>) {
  const rt = wire(layer, { retryFailedBuild: false });
  await rt[Symbol.asyncDispose]();
}
```

```gherkin
@rule:migrate-services @fix:auto @map:ManagedRuntime.make @map:Layer.provideMerge @T-1312
Scenario: a runtime over a pipe
  Given `const rt = ManagedRuntime.make(a.pipe(Layer.provideMerge(b)))` and `await rt.dispose()`
  When the rule runs with --fix
  Then the runtime is `wire({ ...a, ...b }, { retryFailedBuild: false })`
```
```ts
export async function start() {
  const rt = ManagedRuntime.make(a.pipe(Layer.provideMerge(b)));
  await rt.dispose();
}
```
```ts
export async function start() {
  const rt = wire({ ...a, ...b }, { retryFailedBuild: false });
  await rt[Symbol.asyncDispose]();
}
```

```gherkin
@rule:migrate-services @fix:auto @map:Layer.succeed @T-1312
Scenario: a parameter typed with one bare service keeps its single-service map type (regression)
  Given `(store: Layer.Layer<Store>) => store`
  When the rule runs with --fix
  Then it reports `autoLayerType` and the parameter is typed `{ store: () => Store }`
```
```ts
export const use = (store: Layer.Layer<Store>) => store;
```
```ts
export const use = (store: { store: () => Store }) => store;
```

```gherkin
@rule:migrate-services @fix:none @T-1312
Scenario: a pipe with an operator that has no map counterpart is left whole (exceptional)
  Given `Layer.mergeAll(a, b).pipe(Layer.tap(log))`
  When the rule runs
  Then it reports `fallbackLayer` for the receiver and for the operator and the text does not change, so no pipe call is left on a map
```
```ts
export const tapped = Layer.mergeAll(a, b).pipe(Layer.tap(log));
```

```gherkin
@rule:migrate-services @fix:none @T-1312
Scenario: a layer type outside a parameter or return position is still a fallback (exceptional)
  Given `const held: Layer.Layer<Services, E> = make();`
  When the rule runs
  Then it reports `fallbackLayer` and the text does not change
```
```ts
export const held: Layer.Layer<Services, E> = make();
```

```gherkin
@rule:migrate-services @fix:none @T-1312
Scenario: a return annotation of a function that returns something else is a fallback (exceptional)
  Given `(l: Record<string, (deps: never) => unknown>): Layer.Layer<Services, E> => l`
  When the rule runs
  Then the return annotation is reported `fallbackLayer` and the text does not change
```
```ts
export const same = (l: Record<string, (deps: never) => unknown>): Layer.Layer<Services, E> => l;
```

```gherkin
@rule:migrate-services @fix:none @T-1312
Scenario: a pipe of a value that is not a layer is not reported (valid)
  Given `x.pipe(map(f))` and a function already typed with a map and returning a map
  When the rule runs
  Then it reports nothing
```
```ts
export const y = x.pipe(map(f));
export const z = (adapters: Record<string, (deps: never) => unknown>) => ({ ...adapters });
```

```gherkin
@rule:cli @T-1312 @router:src/handler.ts
Scenario: the codemod rewrites the router composition and a second run changes nothing
  Given a real project whose file holds the first scenario's source and a `makeHandler(layer: Layer.Layer<Services, E>)` that builds a `ManagedRuntime`
  When the codemod runs twice
  Then the file has no `Layer.Layer`, no `.pipe(` on a map, holds `...adapters }` and `wire(layer, { retryFailedBuild: false })`
  And the second run leaves the text as it was
```

Unit tests are generated from this BDD description.
*/

import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { report } from '../support/cases.ts';
import { migrateServicesRule } from '../../src/rules/migrate-services.ts';

// The scenarios omit imports; this header is prepended to code and output.
const HEADER = "import { Context, Effect, Layer, ManagedRuntime } from 'effect';\n";
const withHeader = (code: string): string => `${HEADER}${code}`;
const lines = (...rows: string[]): string => rows.join('\n');
const MAP = 'Record<string, (deps: never) => unknown>';

const valid: ValidCase[] = [
  {
    name: '[migrate-services] [T-1312] a pipe of a value that is not a layer and a function over a map are not reported',
    code: withHeader(
      lines(
        'export const y = x.pipe(map(f));',
        `export const z = (adapters: ${MAP}) => ({ ...adapters });`,
      ),
    ),
  },
];

const invalid: InvalidCase[] = [
  {
    name: '[migrate-services] [T-1312] the router composition function',
    code: withHeader(
      lines(
        'export function routerLayer<E>(adapters: Layer.Layer<Adapters, E>, delivery: Layer.Layer<Delivery, never, Config> = deliveryAlb): Layer.Layer<Services, E> {',
        '  return Layer.mergeAll(discovery, secret, delivery).pipe(Layer.provideMerge(adapters));',
        '}',
      ),
    ),
    errors: [
      report('autoLayerParamType'),
      report('autoLayerParamType'),
      report('autoLayerReturnType'),
      report('autoLayerMerge'),
    ],
    output: withHeader(
      lines(
        `export function routerLayer(adapters: ${MAP}, delivery: ${MAP} = deliveryAlb) {`,
        '  return { ...discovery, ...secret, ...delivery, ...adapters };',
        '}',
      ),
    ),
  },
  {
    name: '[migrate-services] [T-1312] a pipe as the expression body of an arrow becomes a parenthesised map',
    code: withHeader('export const both = () => a.pipe(Layer.provide(b));'),
    errors: [report('autoLayerMerge')],
    output: withHeader('export const both = () => ({ ...a, ...b });'),
  },
  {
    name: '[migrate-services] [T-1312] several layer operators in one pipe are all merged, in order',
    code: withHeader('export const all = a.pipe(Layer.provide(b), Layer.provideMerge(c));'),
    errors: [report('autoLayerMerge')],
    output: withHeader('export const all = { ...a, ...b, ...c };'),
  },
  {
    name: '[migrate-services] [T-1312] the receiver is an entry layer',
    code: withHeader(
      'export const live = Layer.succeed(Store)(impl).pipe(Layer.provideMerge(base));',
    ),
    errors: [report('autoLayerMerge')],
    output: withHeader('export const live = { store: () => impl, ...base };'),
  },
  {
    name: '[migrate-services] [T-1312] a runtime over a layer parameter',
    code: withHeader(
      lines(
        'export async function start<E>(layer: Layer.Layer<Services, E>) {',
        '  const rt = ManagedRuntime.make(layer);',
        '  await rt.dispose();',
        '}',
      ),
    ),
    errors: [report('autoLayerParamType'), report('autoManagedRuntime')],
    output: withHeader(
      lines(
        `export async function start(layer: ${MAP}) {`,
        '  const rt = wire(layer, { retryFailedBuild: false });',
        '  await rt[Symbol.asyncDispose]();',
        '}',
      ),
    ),
  },
  {
    name: '[migrate-services] [T-1312] a runtime over a pipe',
    code: withHeader(
      lines(
        'export async function start() {',
        '  const rt = ManagedRuntime.make(a.pipe(Layer.provideMerge(b)));',
        '  await rt.dispose();',
        '}',
      ),
    ),
    errors: [report('autoManagedRuntime')],
    output: withHeader(
      lines(
        'export async function start() {',
        '  const rt = wire({ ...a, ...b }, { retryFailedBuild: false });',
        '  await rt[Symbol.asyncDispose]();',
        '}',
      ),
    ),
  },
  {
    name: '[migrate-services] [T-1312] a parameter typed with one bare service keeps its single-service map type',
    code: withHeader('export const use = (store: Layer.Layer<Store>) => store;'),
    errors: [report('autoLayerType')],
    output: withHeader('export const use = (store: { store: () => Store }) => store;'),
  },
  {
    name: '[migrate-services] [T-1312] a pipe with an operator that has no map counterpart is left whole',
    code: withHeader('export const tapped = Layer.mergeAll(a, b).pipe(Layer.tap(log));'),
    errors: [report('fallbackLayer'), report('fallbackLayer')],
    output: null,
  },
  {
    name: '[migrate-services] [T-1312] a layer type outside a parameter or return position is still a fallback',
    code: withHeader('export const held: Layer.Layer<Services, E> = make();'),
    errors: [report('fallbackLayer')],
    output: null,
  },
  {
    name: '[migrate-services] [T-1312] a return annotation of a function that returns something else is a fallback',
    code: withHeader(
      'export const same = (l: Record<string, (deps: never) => unknown>): Layer.Layer<Services, E> => l;',
    ),
    errors: [report('fallbackLayer')],
    output: null,
  },
];

runRuleCases(
  'migrate-services',
  migrateServicesRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);

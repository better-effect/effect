# Feature: migrate-gen rewrites a yield* anywhere inside an expression (T-1313)

The scenarios are also in the header of `packages/lint/test/rules/migrate-gen.spec.ts`; unit tests are generated from this description. CLI scenarios: `packages/cli/test/codemod-gen-yield-shapes.spec.ts`; parity fixture: `tools/fixtures/lint-parity/migrate/{src,expected}/gen-yields.ts`.

## Yield shapes inside expressions (T-1313)

```gherkin
@rule:migrate-gen @fix:auto @map:Effect.fn @T-1313 @D-YE-03 @router:src/handler.ts:60
Scenario: a nested service read as a call argument
  Given `selectTargets(yield* (yield* Discovery).activeItems, config)` inside an `Effect.fn` generator
  When the rule runs with --fix
  Then it reports `autoGen` once, no fallback, and the call keeps its other arguments
  And the argument becomes `await use(deps.discovery.activeItems)` with the usual spec entries
```
```ts
const pick = Effect.fn('pick')(function* (config: Config) {
  const selection = selectTargets(yield* (yield* Discovery).activeItems, config);
  return selection;
});
```
```ts
const pick = (config: Config) => op<{ errors: ErrorOf<Discovery['activeItems']>; deps: { discovery: Discovery } }>('pick')(async ({ use, deps }) => {
  const selection = selectTargets(await use(deps.discovery.activeItems), config);
  return selection;
});
```

```gherkin
@rule:migrate-gen @fix:auto @map:Effect.gen @T-1313 @D-YE-03
Scenario: a service tag read as a member object or as an argument
  Given `(yield* RouterConfig).port` and `emit(yield* RouterLog, port)`
  When the rule runs with --fix
  Then the tag reads become `deps.routerConfig` and `deps.routerLog` in place and both services enter the deps spec
```
```ts
Effect.gen(function* () {
  const port = (yield* RouterConfig).port;
  emit(yield* RouterLog, port);
  return port;
});
```
```ts
op<{ deps: { routerConfig: RouterConfig; routerLog: RouterLog } }>('sample_L2')(async ({ deps }) => {
  const port = (deps.routerConfig).port;
  emit(deps.routerLog, port);
  return port;
});
```

```gherkin
@rule:migrate-gen @fix:auto @map:Effect.fn @T-1313 @router:src/delivery.ts:143
Scenario: the clock read as an operand of an operator or inside an object member
  Given `input.deadlineMs - (yield* Clock.currentTimeMillis)` and `{ ms: (yield* Clock.currentTimeMillis) - startedAt }`
  When the rule runs with --fix
  Then each read becomes `now()` in place and `now` is destructured once
```
```ts
const run = Effect.fn('run')(function* (input: In, startedAt: number) {
  const remaining = input.deadlineMs - (yield* Clock.currentTimeMillis);
  const result = { ms: (yield* Clock.currentTimeMillis) - startedAt, remaining };
  return result;
});
```
```ts
const run = (input: In, startedAt: number) => op('run')(async ({ now }) => {
  const remaining = input.deadlineMs - (now());
  const result = { ms: (now()) - startedAt, remaining };
  return result;
});
```

```gherkin
@rule:migrate-gen @fix:auto @map:Effect.gen @T-1313 @router:src/cli/endpoint.ts:158
Scenario: an op read as the object of a member access
  Given a service local `stripe` and `(yield* stripe.list).filter(...)`
  When the rule runs with --fix
  Then it becomes `(await use(stripe.list)).filter(...)` with the parentheses kept, so `await` binds to the read
```
```ts
Effect.gen(function* () {
  const stripe = yield* StripeEndpoints;
  const managed = (yield* stripe.list).filter((e) => e.managed);
  return managed;
});
```
```ts
op<{ errors: ErrorOf<StripeEndpoints['list']>; deps: { stripeEndpoints: StripeEndpoints } }>('sample_L2')(async ({ use, deps }) => {
  const stripe = deps.stripeEndpoints;
  const managed = (await use(stripe.list)).filter((e) => e.managed);
  return managed;
});
```

```gherkin
@rule:migrate-gen @fix:auto @map:Effect.fn @T-1313 @router:src/delivery.ts:136
Scenario: a router-style body with every shape leaves no generator
  Given one `Effect.fn` body with a tag read, a returned tagged failure, a nested service read, a call argument, a clock operand and an object member
  When the rule runs with --fix
  Then the whole body is rewritten in one pass with no fallback and no `yield*` remains
  And the failure reads `return fail(new X(...))`
```
```ts
const attempt = Effect.fn('attempt')(function* (event: AlbEvent, input: In) {
  const config = yield* RouterConfig;
  const delivery = yield* Delivery;
  if (!event.body) return yield* new MissingBody();
  const secret = yield* (yield* SigningSecret).get;
  const rows = select(yield* (yield* Discovery).activeItems, config);
  const left = input.deadlineMs - (yield* Clock.currentTimeMillis);
  const out = yield* delivery.send(rows[0]);
  if (left < 0) return yield* new RetryableOutcome({ outcome: out });
  return { secret, ms: (yield* Clock.currentTimeMillis) - left };
});
```
```ts
const attempt = (event: AlbEvent, input: In) => op<{ errors: MissingBody | RetryableOutcome | ErrorOf<SigningSecret['get']> | ErrorOf<Discovery['activeItems']> | ErrorOf<ReturnType<Delivery['send']>>; deps: { routerConfig: RouterConfig; delivery: Delivery; signingSecret: SigningSecret; discovery: Discovery } }>('attempt')(async ({ use, fail, deps, now }) => {
  const config = deps.routerConfig;
  const delivery = deps.delivery;
  if (!event.body) return fail(new MissingBody());
  const secret = await use(deps.signingSecret.get);
  const rows = select(await use(deps.discovery.activeItems), config);
  const left = input.deadlineMs - (now());
  const out = await use(delivery.send(rows[0]));
  if (left < 0) return fail(new RetryableOutcome({ outcome: out }));
  return { secret, ms: (now()) - left };
});
```

```gherkin
@rule:migrate-gen @fix:none @map:Effect.gen @T-1313 @DL-24
Scenario Outline: a failure outside a statement-like position keeps the fallback
  Given a failure yield that is a call argument, a conditional branch, or an `Effect.fail` argument
  When the rule runs with --fix
  Then it reports `fallbackYield` and the text does not change, because `fail(...)` cannot stand there without a `return`
```
```ts
Effect.gen(function* () { const a = foo(yield* new Gone()); return a; });
Effect.gen(function* () { const a = ok ? 1 : yield* new Gone(); return a; });
Effect.gen(function* () { return foo(yield* Effect.fail(new Gone())); });
```

```gherkin
@rule:migrate-gen @fix:none @map:Effect.gen @T-1313 @DL-24
Scenario: a yield inside the operand of another yield keeps the fallback
  Given `yield* foo(yield* a)`
  When the rule runs with --fix
  Then it reports `fallbackYield` for the inner yield, because the copied operand text would keep a raw `yield*`
```
```ts
Effect.gen(function* () { return yield* foo(yield* a); });
```

```gherkin
@rule:migrate-gen @fix:auto @map:Effect.fn @T-1313
Scenario: a generator run by runSync with a yield inside a call becomes an op, not a plain function
  Given a generator run by runSync whose only yield is `foo(yield* Effect.succeed(1))`
  When the rule runs with --fix
  Then the sync-function proof is not widened (it needs a statement-like position): the generator becomes an op and the leaf `Effect.succeed(1)` becomes `1`
```
```ts
const f = Effect.fn('f')(function* () { return foo(yield* Effect.succeed(1)); });
const v = Effect.runSync(f());
```
```ts
const f = () => op('f')(async () => { return foo(1); });
const v = Effect.runSync(f());
```


# What better-effect is

- better-effect is a TypeScript library that covers everything Effect does, without the costs of Effect.
- It has no fiber runtime, no generators, no Scala vocabulary and no lock-in.
- An `Op` is a plain async function, named where it is defined: `op<Spec>('loadUser')(async (ctx) => …)`.
- The spec of an op declares its errors and its dependencies. The compiler checks them.
- The platform comes first: AbortSignal, `using` and `DisposableStack`, Web Streams, Standard Schema, OpenTelemetry.
- "better-effect" is a working name. The product name is still open.
- The npm scope is `@better-effect/*`. The main package is `@better-effect/core`.

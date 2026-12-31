# Toolchain facts

- Type checking uses TypeScript 7. The compiler API stays on TypeScript 5.9.3.
- `@better-effect/cli` publishes only its command. It requires Node `>=24.8.0`.
- A package that needs a newer Node API raises its own `engines.node`.
- A tool is a private package with one concern under `packages/tools/<tool>`.
- Tools run through Nx with `dependsOn: ['^build']`. They move there one by one.

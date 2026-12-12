# The kernel

- `@better-effect/kernel` is its own package. It is published as an internal package.
- Only the kernel can use raw primitives: `throw`, `try`/`catch`, `new Promise`, `AbortController`, timers, module state.
- The `kernel-boundary` rule exempts only `packages/kernel/**`.
- Internal kernel functions such as `invoke` and `MAX_SYNC_DEPTH` live under `@better-effect/kernel/internal`.
- The root of the kernel has a strict API report.
- Every package and tool in the repository can import `kernel` and `kernel/internal`.
- Lint depends on the kernel only, never on core.
- A placeholder for code that is not written yet calls `notImplemented(): never` from the kernel.

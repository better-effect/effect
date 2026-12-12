# Airlocks

- `airlock(...)` is the async door in.
- `airlockSync(fn, toFailure)` is the sync door in. It comes from the kernel.
- `unwrap(...)` is the door out.
- They are called only inside `airlocks/`.
- `airlocks/` sits in the source root of a TypeScript project.
- There is no synchronous op kind and no `runSync`.

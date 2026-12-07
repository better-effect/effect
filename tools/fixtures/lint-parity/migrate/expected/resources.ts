export const keepOnFailure = Effect.acquireUseRelease(open, use, (dir, exit) =>
  Exit.isFailure(exit) ? keep(dir) : rm(dir),
);

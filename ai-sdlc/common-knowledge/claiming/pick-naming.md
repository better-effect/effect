# Pick and claim: settle competing names

Take no claim ref. A local lock keeps two passes apart. Version control ignores `ai-plans/naming/`.

```sh
mkdir -p ai-plans/naming && (set -C; : > ai-plans/naming/lock)
```

If this command fails, another pass holds the lock. End your pass. Remove the file at the end of your pass.

A stopped run can leave the file behind. Only a person of the schedule removes it, after they confirm that the old run stopped.

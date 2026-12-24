# Naming rules of this repository

## The vocabulary list

- One list holds the decided names: `tools/scripts/vocabulary.json`.
- The glossary section "Vocabulary" on Drive mirrors it.
- The lint entries for restricted names are generated from it. Each message names the replacement.
- Every naming decision adds its entry in the same pass.

## Pick and claim: settle competing names

Take no claim ref. A local lock keeps two passes apart. Version control ignores `ai-plans/naming/`.

```sh
mkdir -p ai-plans/naming && (set -C; : > ai-plans/naming/lock)
```

If this command fails, another pass holds the lock. End your pass. Remove the file at the end of your pass.

A stopped run can leave the file behind. Only a person of the schedule removes it, after they confirm that the old run stopped.

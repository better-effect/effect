---
'@better-effect/core': minor
---

`race` and `any` start every racer of an array in one synchronous pass, in call order. An op that ends at once no longer
stops the later racers from starting: they start, and `race` aborts and awaits them. `race` takes `{ startLazily: true }`
to keep the old wait before each racer after the first, and exports its options as `RaceOptions`. The option is
deprecated: kept for Effect behaviour (best effort); remove when no longer needed.

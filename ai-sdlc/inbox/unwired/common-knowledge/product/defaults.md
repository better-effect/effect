# Defaults

- New code follows the behaviour of JavaScript and the platform.
- A migration from Effect writes explicit options that keep the behaviour of Effect.
- Each such compatibility piece is marked `@deprecated`: "kept for Effect behaviour; remove when no longer needed".
- Each one is listed in the migration report.
- Each one is flagged by its own generated rule in the migrate preset.

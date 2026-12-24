# Usage

- The first line of the trace note holds the tokens of the run by kind and their cost: `tokens=<n> tokens-in=<n> tokens-cached=<n> tokens-out=<n> cost=<USD> price=<date> usage=<word>`.
- `tokens` is the sum of the three counts.
- The cost is the API list price. It is not the spend of a subscription.
- A run with no prompt holds 0 and `usage=no-session`. A run with no telemetry holds `unknown` and the reason in `usage`.

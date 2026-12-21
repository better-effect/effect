# Usage

- The first line of the trace note holds the tokens of the run by kind and their cost: `tokens=<n> tokens-in=<n> tokens-cached=<n> tokens-out=<n> cost=<USD> price=<date> usage=<word>`.
- The runner takes the counts from the telemetry report (<action>telemetry:read-usage</action>) for the window of the run. `tokens` is the sum of the three counts.
- The runner computes the cost from its price table, also when the harness reports a cost. The cost is the API list price. It is not the spend of a subscription.
- A run with no prompt holds 0 and `usage=no-session`. A run with no telemetry holds `unknown` and the reason in `usage`.
- A single-job pass names its tokens and its cost in its note the same way, with the window of its pass.

<setup>

- `ai-sdlc/repository/setup/telemetry.md`

</setup>

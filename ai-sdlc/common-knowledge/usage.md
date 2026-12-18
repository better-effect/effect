# Usage

- The first line of the trace note holds `tokens=<n> cost=<USD>` for the item.
- The runner takes both from the telemetry report (<action>telemetry:read-usage</action>) for the window of the run, and writes them into the trace note. The tokens are the sum of `tokensIn` and `tokensOut`. When the report has no row for the slot, it writes `unknown`.
- A single-job pass names its tokens and its cost in its note the same way, with the window of its pass.

<setup>

- `ai-sdlc/repository/setup/telemetry.md`

</setup>

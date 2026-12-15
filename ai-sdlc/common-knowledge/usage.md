# Usage

- The first line of the trace note holds `tokens=<n> cost=<USD>` for the item.
- Take both from <action>telemetry:read-usage</action>. Its window is the minutes since the start of your run, from the run file in your scratchpad directory. The totals of the whole session are not the usage of the item (#403, #3383). The tokens are the sum of `tokensIn` and `tokensOut`. The report has no cache columns, so the sum is the whole count (#318). When the report has no row for your slot, take them from what the session tool shows. When neither shows a value, write `unknown`.

<setup>

- `ai-sdlc/setup/telemetry.md`

</setup>

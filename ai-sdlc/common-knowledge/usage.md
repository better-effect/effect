# Usage

- The first line of the trace note holds `tokens=<n> cost=<USD>` for the item.
- Take both from <action>telemetry:read-usage</action>. When the report has no row for your slot, take them from what the session tool shows. When neither shows a value, write `unknown`.
- `tokens=<n>` is one whole number: `counts.tokensIn` plus `counts.tokensOut`. Do not add cache tokens. Do not write the two parts apart.
- The values are for your run only. A value that counts more than your run is not the usage of the item, for example the total of a kept session that started before your run. Write `unknown` for it. A cost of 0 with tokens above 0 is no cost: write `cost=unknown`.

<setup>

- `ai-sdlc/repository/setup/telemetry.md`

</setup>

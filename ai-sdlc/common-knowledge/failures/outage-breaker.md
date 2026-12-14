# Outage breaker

- A breaker stops all calls of one scope on the host while that scope fails. All runs of the host share it: it lives in the admin folder of the main clone, which every worktree shares.
- A scope is one family of calls. The scopes are `tracker-rest`, `tracker-graphql` and `remote`. The setup of the host state says which actions belong to which scope.
- A scope has one breaker. It is closed or open. An open breaker has the end of its cooldown.

## Open

- A call of the class `outage` or `rate-limited` opens the breaker of its scope: <action>host-state:open-breaker</action>. The end of the cooldown is the time that the response names. When it names none, the end is <fact>limits:breaker</fact> from now.
- The open is atomic. When two runs fail at the same time, the first open succeeds and the second finds the breaker open. The second run does not open a second breaker and does not move the end of the cooldown. So concurrent failures open one breaker.

## Before each call

- Before each call, read the breaker of its scope: <action>host-state:read-breaker</action>. This holds for every call: a read, a write, a beat and a run of the pick tool.
- The breaker is open and its cooldown has not ended: send no request of that scope. This is no attempt, and it does not count against a budget.
- The breaker is open, and it shows no end of its cooldown yet: another run is between its open and its write of the end. Treat it as open for one minute, then read it again.
- A call of another scope is not stopped. A run can use the form of an action in another scope while its own scope is open.

## Wait

- A run waits for the end of the cooldown only while it can keep its lease. When the breaker of the tracker scope that beats use is closed, beat as usual while you wait. When it is open, you cannot beat: wait only when the cooldown ends at least one beat interval before your lease ends (<fact>limits:beat</fact>).
- When you cannot wait, end the run with no write to the item. The outcome is `failed`: keep the worktree, and let the lease end. The count of your operation stays in the ledger of the host.

## Probe

- After the end of the cooldown, exactly one run sends one probe. Take the probe with <action>host-state:take-probe</action>. The take is atomic: when it fails, another run probes. Wait one minute and read the breaker again.
- The probe is one read of the scope: <action>host-state:probe-tracker-rest</action>, <action>host-state:probe-tracker-graphql</action> or <action>host-state:probe-remote</action>. It reads no item, and it counts against no budget.
- The probe succeeds: close the breaker with <action>host-state:close-breaker</action>. Reads of the scope start again at once, in every run.
- The probe fails: open the breaker again with a new cooldown, with <action>host-state:reopen-breaker</action>. This drops the probe.
- A probe that is older than its cooldown and two minutes more is lost: its run ended before it closed or reopened the breaker. Any run drops it with <action>host-state:drop-lost-probe</action>, then takes the probe itself.

## After the close

- The close restores reads. It sends no write.
- A write that waited during the cooldown is never sent again by itself. The run that holds it decides it again from fresh reads:
  1. Verify your ownership of the item, as the rules of failed reads say.
  2. A write of the class `ambiguous-write` verifies first: it reads whether the write took effect.
  3. Only then send the write, as a new attempt of its operation.
- A run that waited for the breaker and finds that its ownership is lost does not write. Its outcome is `ownership-lost`.

## Samples

- Three runs get a 502 from the tracker REST scope within one second. The first opens the breaker until 10:05. The other two find it open and open nothing. One breaker is open.
- During the cooldown, a run wants to beat with a REST edit. It sends no request. It beats with the GraphQL form, because that scope is closed. A pick run in another worktree sends no request either.
- At 10:05, two runs read the closed cooldown. One takes the probe, and the take of the other fails. The probe succeeds and closes the breaker. A run that held an unsent `GREEN READY` post reads its claim marker first, then checks the comments for its marker, and only then posts it.

<setup>

- `ai-sdlc/setup/host-state.md`

</setup>

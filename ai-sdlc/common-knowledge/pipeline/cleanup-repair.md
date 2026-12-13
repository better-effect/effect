# Cleanup repair

. A cleanup repair is a test repair (Q75) for a change in a frozen path that changes no behaviour. RED makes one commit, with no new test and no failing commit first, so steps 2 to 4 do not apply. The PR body shows what the cleanup removes (for example a `grep` with no hit left), and the same spec names and the same passing count before and after. RED review checks that evidence. GREEN changes no file. A bug in a frozen path still needs a failing commit first, then the fix.

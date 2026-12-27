# How a sweep starts

The sweep keeps the team moving. It routes, wakes, restarts, takes issues in and frees expired claims. It never writes code, reviews, merges, or answers an person question.

A T3 scheduled task, one pass every 5 minutes. Each pass is a fresh session: read the state from GitHub and T3, act, write the pass note, end. Nothing carries over between passes except what GitHub holds.

# Regression matrix

Scope: Phase B (`detail: "off"`) and Phase C (`detail: "onDemand"`). Status is updated at the end of each phase.

| Scenario | B | C | Status |
| --- | --- | --- | --- |
| History backfill | required | required | pending |
| Live update | required | required | pending |
| Multiple assistant steps | required | required | pending |
| Failed step | required | required | pending |
| Session switching | required | required | pending |
| Reconnect | required | required | pending |
| Non-Git | empty state | empty state | pending |
| Snapshots disabled | empty state | empty state | pending |
| Large diff | not loaded | lazy loaded | pending |
| Concurrent sessions | bounded | bounded | pending |
| Binary file | path only | no line counts | pending |
| Rename | may be add + delete | API status | pending |
| No file change | hidden / empty | hidden / empty | pending |
| File click -> Review | required | required | pending |
| Keyboard / focus / Escape | required | required | pending |
| Detail timeout / 404 / abort | n/a | retry or empty | pending |

---
"rrweb": patch
"@rrweb/replay": patch
"@rrweb/record": patch
---

Fix that the replayer `getCurrentTime()` was getting 'stuck' in liveMode after last event was exhausted

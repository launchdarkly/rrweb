---
"rrweb": patch
"@rrweb/record": patch
"@rrweb/replay": patch
---

Avoid constructing the canvas image worker for DOM-only recordings. The worker is now created lazily for canvas recording or explicit canvas snapshots, so the recorder no longer requires a browser `Worker` global when canvas capture is disabled.

---
"@visiolab/effect-firebase": patch
"@visiolab/effect-firebase-admin": patch
"@visiolab/effect-firebase-client": patch
"@visiolab/effect-firebase-functions": patch
---

Every package ships source maps and declaration maps that point at its published `src`, so stack traces, the debugger and "Go to definition" land in the TypeScript source. `@visiolab/effect-firebase` shipped no maps before. The maps no longer embed a copy of the source.

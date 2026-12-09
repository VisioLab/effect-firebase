---
"@visiolab/effect-firebase": minor
---

`Timestamp`, `GeoPoint` and `DocumentPath` are `Pipeable`, like Effect's own `DateTime` and `Duration`, so a value pipes through the data-last helpers with its own method: `timestamp.pipe(Timestamp.clamp(range))`.

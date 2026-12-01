---
"@visiolab/effect-firebase": minor
---

`Timestamp.formatIso` formats a timestamp as an ISO 8601 UTC string with all nine fractional digits, such as `2023-11-14T22:13:20.123456789Z`, from year 1 to year 9999. A timestamp's `toString` now prints `Timestamp(2023-11-14T22:13:20.123456789Z)` in place of its JSON fields; `toJSON` is unchanged. `Schema.toFormatter` prints `FirestoreSchema.Timestamp` as that ISO string, `FirestoreSchema.GeoPoint` as `(52.52, 13.405)` and `FirestoreSchema.DocumentPath` as its path, such as `users/alice`.

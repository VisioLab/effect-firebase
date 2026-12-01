---
"@visiolab/effect-firebase": minor
---

`FirestoreSchema.GeoPoint`, `FirestoreSchema.DocumentPath` and `FirestoreSchema.DocumentReference(collection)` serialize with `Schema.toCodecJson`, so a model holding them can be sent over HTTP. A geopoint is `{ latitude, longitude }`, a path is its string, such as `"users/alice"`, and a reference is its document's full path. Decoding that JSON checks what `GeoPoint.make`, `DocumentPath.make` and the reference's collection check, and `Schema.toJsonSchemaDocument` states those rules as `minimum`/`maximum` and `pattern`. `FirestoreSchema.Timestamp`'s JSON Schema now states its bounds too, and a timestamp field out of range fails at that field. How these values are stored in Firestore is unchanged.

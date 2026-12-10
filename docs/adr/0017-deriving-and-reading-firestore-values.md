# Details of deriving, reading and printing Firestore Values

ADR 0002 makes Firestore a canonical format derived from plain Effect schemas. This records the smaller decisions inside that derivation (`internal/firestoreValue.ts`) and around the values it produces.

**Derivation.**

- Union members that are written as strings go first, so a string member does not swallow them when reading back, as `toCodecJson` orders them too.
- `Schema.Any` is no escape hatch, unlike under `toCodecJson`: the SDK mappings take Firestore Values only, so it accepts Firestore Values only. A field that must hold anything still holds only what Firestore can store.
- A map's keys are strings, so a struct keyed by a symbol has no Firestore form. Derivation never fails on one: the struct takes Firestore Values only, and encoding one fails with a schema issue at its path.
- `toSdk` treats a value outside the Firestore Value union as a defect, since `toCodecFirestore` only ever encodes Firestore Values.

**Reading.** `DocumentSnapshot.data` is a getter rather than a field, so nothing is decoded until it is asked for, and it suspends, because a schema that decodes synchronously would otherwise decode on reading `data` and replay that one result on every run. It decodes the Firestore Values the SDK mapping produced through the codec derived from the model, not the model itself; derivation is memoized, so that costs nothing after the first read. Reading one collection addresses each document by its id in that collection, whatever path the backend hands back, so unlike a group read (ADR 0003) it can never fail to match.

**Timestamps as JSON.** The JSON form of a `Timestamp` (`internal/timestampSchema.ts`) is a struct of `seconds` and `nanoseconds`, checked as `Timestamp.make` checks its fields, so it keeps the digits finer than a millisecond that an ISO string would lose. Formatting a timestamp as ISO uses `toISOString`, which writes years 1 to 9999 with four digits, and replaces only the milliseconds it prints with the nanoseconds.

**Patterns and JSON Schema.** The regexes that check a document path (`internal/documentPath.ts`) and a path into a collection (`pathRegExp` in `internal/collection.ts`) carry the `u` flag, which `Schema.isPattern` needs to export them to JSON Schema. `pathRegExp` escapes each segment with Effect's `RegExp.escape` rather than the native one, which only exists from Node 24; its escapes are valid under the `u` flag. The JSON form of `FirestoreSchema.DocumentReference(collection)` is checked by that pattern rather than in decoding, so the JSON Schema states the rule and decoding only builds the reference.

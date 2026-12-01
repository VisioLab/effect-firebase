/**
 * Apart from the other Firestore schemas, so that deriving `toCodecFirestore`,
 * which writes instants as timestamps, need not import the schemas that
 * derive it in turn.
 */
import { Schema, SchemaGetter } from "effect";
import type * as FirestoreSchema from "../FirestoreSchema.ts";
import type * as Timestamp_ from "../Timestamp.ts";
import * as timestamp from "./timestamp.ts";

/**
 * Writes a timestamp as JSON without losing the digits finer than a
 * millisecond, checked as `Timestamp.make` checks its fields.
 */
const TimestampJson = Schema.Struct({
  seconds: Schema.Int.check(
    Schema.isBetween(timestamp.secondsRange, {
      message: "Expected seconds between 0001-01-01T00:00:00Z and 9999-12-31T23:59:59Z",
    }),
  ),
  nanoseconds: Schema.Int.check(
    Schema.isBetween(timestamp.nanosecondsRange, {
      message: "Expected nanoseconds between 0 and 999,999,999",
    }),
  ),
}).annotate({ expected: "an object that will be decoded as a Firestore Timestamp" });

/** @internal */
export const Timestamp: FirestoreSchema.Timestamp = Schema.declare<Timestamp_.Timestamp>(
  timestamp.isTimestamp,
  {
    representation: { id: "@visiolab/effect-firebase/firestore/Timestamp", payload: null },
    expected: "a Firestore Timestamp",
    toEquivalence: () => timestamp.Equivalence,
    toFormatter: () => timestamp.formatIso,
    toCodecFirestore: () => undefined,
    toCodecJson: () =>
      Schema.link<Timestamp_.Timestamp>()(TimestampJson, {
        decode: SchemaGetter.transform((json: typeof TimestampJson.Type) =>
          timestamp.makeUnchecked(json.seconds, json.nanoseconds),
        ),
        encode: SchemaGetter.transform((value: Timestamp_.Timestamp) => ({
          seconds: value.seconds,
          nanoseconds: value.nanoseconds,
        })),
      }),
  },
);

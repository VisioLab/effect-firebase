/**
 * Firestore timestamps, independent of either SDK.
 *
 * Firestore stores an instant as whole seconds since the Unix epoch plus a
 * non-negative count of nanoseconds, and each SDK reads it back as its own
 * `Timestamp` class. This module owns a portable version of that value, so a
 * document schema works the same under the Admin SDK and the client SDK.
 *
 * Its schema is {@link FirestoreSchema.Timestamp}.
 *
 * @see {@link FirestoreSchema.Timestamp} for storing a `Timestamp` in a document
 * @see {@link FirestoreModel.Timestamp} for a timestamp field the server may fill in
 *
 * @stability unstable
 * @since 0.2.0
 */
import type {
  DateTime,
  Effect,
  Equal,
  Equivalence as equivalence,
  Inspectable,
  Option,
  Order as order,
} from "effect";
import * as timestamp from "./internal/timestamp.ts";

const TypeId = timestamp.TypeId;

/**
 * An instant, stored the way Firestore stores it.
 *
 * **When to use**
 *
 * Use when a document is read, written back, and has to come out unchanged.
 * Firestore keeps timestamps to the microsecond, which `DateTime.Utc` and
 * `Date` cannot hold, so this is the only representation that round-trips
 * exactly.
 *
 * **Details**
 *
 * Two timestamps are equal when their `seconds` and `nanoseconds` are, the
 * same as {@link Equivalence}.
 * Firestore addresses instants from the start of year 1 to the end of year
 * 9999, and every constructor here checks for that range.
 *
 * @see {@link FirestoreSchema.Timestamp} for the schema of this value
 *
 * @stability unstable
 * @category models
 * @since 0.2.0
 */
export interface Timestamp extends Equal.Equal, Inspectable.Inspectable {
  readonly [TypeId]: typeof TypeId;
  /** Seconds since the Unix epoch, negative before it. */
  readonly seconds: number;
  /** The fraction of that second, from 0 to 999,999,999. */
  readonly nanoseconds: number;
}

/**
 * Checks whether `u` is a {@link Timestamp} built by this module.
 *
 * An SDK's own `Timestamp` is not one.
 *
 * @stability unstable
 * @category guards
 * @since 0.2.0
 */
export const isTimestamp: (u: unknown) => u is Timestamp = timestamp.isTimestamp;

/**
 * Builds a timestamp from seconds and nanoseconds, throwing on values
 * Firestore cannot store.
 *
 * **When to use**
 *
 * Use for values known to be valid, such as constants. Use {@link make} for
 * values you have not checked.
 *
 * **Details**
 *
 * Throws unless `seconds` is an integer from year 1 to year 9999, and
 * `nanoseconds` is an integer from 0 to 999,999,999.
 *
 * @example Building a timestamp
 * ```ts
 * import { Timestamp } from "@visiolab/effect-firebase/firestore";
 *
 * const epoch = Timestamp.makeUnsafe(0, 0);
 * ```
 *
 * @see {@link make} for the same check returning an `Option`
 * @see {@link fromMillisUnsafe} for building one from milliseconds
 *
 * @stability unstable
 * @category constructors
 * @since 0.2.0
 */
export const makeUnsafe: (seconds: number, nanoseconds: number) => Timestamp = timestamp.makeUnsafe;

/**
 * Builds a timestamp from seconds and nanoseconds, or `None` for values
 * Firestore cannot store.
 *
 * **When to use**
 *
 * Use when the fields come from outside the program, such as a request body,
 * and may be invalid.
 *
 * **Details**
 *
 * Returns `None` unless `seconds` is an integer from year 1 to year 9999, and
 * `nanoseconds` is an integer from 0 to 999,999,999.
 *
 * @example Building a timestamp from untrusted input
 * ```ts
 * import { Option } from "effect";
 * import { Timestamp } from "@visiolab/effect-firebase/firestore";
 *
 * const valid = Timestamp.make(1_700_000_000, 500); // Option.some(...)
 * const invalid = Timestamp.make(0, -1); // Option.none()
 *
 * Option.isSome(valid); // true
 * Option.isNone(invalid); // true
 * ```
 *
 * @see {@link makeUnsafe} for the same check throwing instead
 * @see {@link fromMillis} for building one from milliseconds
 *
 * @stability unstable
 * @category constructors
 * @since 0.2.0
 */
export const make: (seconds: number, nanoseconds: number) => Option.Option<Timestamp> =
  timestamp.make;

/**
 * Builds a timestamp from milliseconds since the Unix epoch, throwing outside
 * the range Firestore stores.
 *
 * **When to use**
 *
 * Use with millisecond values known to be in range, such as `Date.now()`.
 *
 * @example Building a timestamp from milliseconds
 * ```ts
 * import { Timestamp } from "@visiolab/effect-firebase/firestore";
 *
 * const timestamp = Timestamp.fromMillisUnsafe(Date.now());
 * ```
 *
 * @see {@link fromMillis} for the same check returning an `Option`
 * @see {@link makeUnsafe} for building one from seconds and nanoseconds
 *
 * @stability unstable
 * @category constructors
 * @since 0.2.0
 */
export const fromMillisUnsafe: (millis: number) => Timestamp = timestamp.fromMillisUnsafe;

/**
 * Builds a timestamp from milliseconds since the Unix epoch, or `None` outside
 * the range Firestore stores.
 *
 * **When to use**
 *
 * Use with millisecond values that may be out of range or not finite.
 *
 * @see {@link fromMillisUnsafe} for the same check throwing instead
 * @see {@link toMillis} for the reverse conversion
 *
 * @stability unstable
 * @category constructors
 * @since 0.2.0
 */
export const fromMillis: (millis: number) => Option.Option<Timestamp> = timestamp.fromMillis;

/**
 * Builds a timestamp from a `DateTime.Utc`, throwing outside the range
 * Firestore stores.
 *
 * **When to use**
 *
 * Use with a `DateTime` known to fall between year 1 and year 9999, which
 * covers almost every real date.
 *
 * **Details**
 *
 * A `DateTime.Utc` only carries milliseconds, so the result has no finer
 * digits.
 *
 * @example Converting a DateTime
 * ```ts
 * import { DateTime } from "effect";
 * import { Timestamp } from "@visiolab/effect-firebase/firestore";
 *
 * const timestamp = Timestamp.fromDateTimeUnsafe(DateTime.makeUnsafe("2024-01-01T00:00:00Z"));
 * ```
 *
 * @see {@link fromDateTime} for the same check returning an `Option`
 * @see {@link toDateTime} for the reverse conversion
 *
 * @stability unstable
 * @category constructors
 * @since 0.2.0
 */
export const fromDateTimeUnsafe: (dateTime: DateTime.Utc) => Timestamp =
  timestamp.fromDateTimeUnsafe;

/**
 * Builds a timestamp from a `DateTime.Utc`, or `None` outside the range
 * Firestore stores.
 *
 * **When to use**
 *
 * Use with a `DateTime` that may fall outside year 1 to year 9999, such as one
 * parsed from user input.
 *
 * **Details**
 *
 * A `DateTime.Utc` only carries milliseconds, so the result has no finer
 * digits.
 *
 * @see {@link fromDateTimeUnsafe} for the same check throwing instead
 * @see {@link toDateTime} for the reverse conversion
 *
 * @stability unstable
 * @category constructors
 * @since 0.2.0
 */
export const fromDateTime: (dateTime: DateTime.Utc) => Option.Option<Timestamp> =
  timestamp.fromDateTime;

/**
 * The current instant, read from Effect's `Clock`, to the millisecond.
 *
 * **When to use**
 *
 * Use when the time this program sees is the one to store, and when a test
 * should control it through `TestClock`.
 *
 * **Details**
 *
 * This is the local clock, not the database's. Clients with skewed clocks
 * write different times for the same moment.
 *
 * @example Reading the current time
 * ```ts
 * import { Effect } from "effect";
 * import { Timestamp } from "@visiolab/effect-firebase/firestore";
 *
 * const program = Effect.gen(function* () {
 *   const now = yield* Timestamp.now;
 *   return Timestamp.toMillis(now);
 * });
 * ```
 *
 * @see {@link FieldValue.serverTimestamp} for the time the server applies the write
 *
 * @stability unstable
 * @category constructors
 * @since 0.2.0
 */
export const now: Effect.Effect<Timestamp> = timestamp.now;

/**
 * Converts a timestamp to milliseconds since the Unix epoch, dropping the
 * finer digits.
 *
 * @see {@link fromMillis} for the reverse conversion
 * @see {@link toDateTime} for converting to a `DateTime.Utc`
 * @see {@link formatIso} for an ISO string at full precision
 *
 * @stability unstable
 * @category conversions
 * @since 0.2.0
 */
export const toMillis: (self: Timestamp) => number = timestamp.toMillis;

/**
 * Converts a timestamp to a `DateTime.Utc`, dropping the digits finer than a
 * millisecond.
 *
 * @see {@link fromDateTime} for the reverse conversion
 * @see {@link toMillis} for converting to milliseconds
 * @see {@link formatIso} for an ISO string at full precision
 *
 * @stability unstable
 * @category conversions
 * @since 0.2.0
 */
export const toDateTime: (self: Timestamp) => DateTime.Utc = timestamp.toDateTime;

/**
 * Orders timestamps from earliest to latest, at full precision.
 *
 * **When to use**
 *
 * Use to sort timestamps in memory the way `orderBy` sorts them on the
 * server, or to build an order on values holding one with `Order.mapInput`.
 * Use {@link isLessThan} and its siblings for a single comparison.
 *
 * **Details**
 *
 * This is the Firestore Order of timestamps, so sorting in memory agrees with
 * `orderBy` on the server. It compares two timestamps as 0 exactly when
 * {@link Equivalence} holds.
 *
 * @example Sorting timestamps
 * ```ts
 * import { Array } from "effect";
 * import { Timestamp } from "@visiolab/effect-firebase/firestore";
 *
 * const sorted = Array.sort(
 *   [Timestamp.makeUnsafe(2, 0), Timestamp.makeUnsafe(1, 500)],
 *   Timestamp.Order,
 * );
 * ```
 *
 * @see {@link Equivalence} for checking whether two timestamps are the same instant
 * @see {@link isLessThan} for checking whether one instant is earlier than another
 * @see {@link isLessThanOrEqualTo} for checking whether one instant is no later than another
 * @see {@link isGreaterThan} for checking whether one instant is later than another
 * @see {@link isGreaterThanOrEqualTo} for checking whether one instant is no earlier than another
 * @see {@link between} for checking whether an instant falls in a range
 * @see {@link min} for the earlier of two instants
 * @see {@link max} for the later of two instants
 * @see {@link clamp} for bounding an instant to a range
 *
 * @stability unstable
 * @category ordering
 * @since 0.2.0
 */
export const Order: order.Order<Timestamp> = timestamp.Order;

/**
 * Checks whether two timestamps are the same instant, at full precision.
 *
 * **When to use**
 *
 * Use to pass timestamp equality to a combinator that takes an `Equivalence`,
 * such as `Array.dedupeWith`, `Stream.changesWith` or `Equivalence.mapInput`.
 *
 * **Details**
 *
 * Holds exactly when {@link Order} compares the two as 0, and gives the same
 * answer as `Equal.equals` on two timestamps. `-0` seconds count as `0`.
 *
 * @example Dropping repeated timestamps
 * ```ts
 * import { Array } from "effect";
 * import { Timestamp } from "@visiolab/effect-firebase/firestore";
 *
 * const unique = Array.dedupeWith(
 *   [Timestamp.makeUnsafe(1, 500), Timestamp.makeUnsafe(1, 500), Timestamp.makeUnsafe(2, 0)],
 *   Timestamp.Equivalence,
 * ); // two timestamps
 * ```
 *
 * @see {@link Order} for sorting timestamps from earliest to latest
 *
 * @stability unstable
 * @category instances
 * @since 0.4.0
 */
export const Equivalence: equivalence.Equivalence<Timestamp> = timestamp.Equivalence;

/**
 * Checks whether the first timestamp is earlier than the second, at full precision.
 *
 * **When to use**
 *
 * Use to test whether one instant comes strictly before another. Use
 * {@link isLessThanOrEqualTo} when the same instant also counts.
 *
 * @example Comparing two instants in one millisecond
 * ```ts
 * import { pipe } from "effect";
 * import { Timestamp } from "@visiolab/effect-firebase/firestore";
 *
 * const first = Timestamp.makeUnsafe(1_700_000_000, 1);
 * const second = Timestamp.makeUnsafe(1_700_000_000, 2);
 *
 * Timestamp.isLessThan(first, second); // true
 * pipe(second, Timestamp.isLessThan(first)); // false
 * ```
 *
 * @see {@link isGreaterThan} for the opposite check
 * @see {@link isLessThanOrEqualTo} for the check that also holds for the same instant
 * @see {@link Order} for the order it compares by
 *
 * @stability unstable
 * @category comparisons
 * @since 0.4.0
 */
export const isLessThan: {
  (that: Timestamp): (self: Timestamp) => boolean;
  (self: Timestamp, that: Timestamp): boolean;
} = timestamp.isLessThan;

/**
 * Checks whether the first timestamp is earlier than or the same instant as the second, at full precision.
 *
 * **When to use**
 *
 * Use to test whether one instant comes no later than another. Use
 * {@link isLessThan} when the same instant should not count.
 *
 * @example Checking a deadline
 * ```ts
 * import { Timestamp } from "@visiolab/effect-firebase/firestore";
 *
 * const deadline = Timestamp.makeUnsafe(1_700_000_000, 0);
 * const submitted = Timestamp.makeUnsafe(1_700_000_000, 0);
 *
 * Timestamp.isLessThanOrEqualTo(submitted, deadline); // true
 * ```
 *
 * @see {@link isGreaterThanOrEqualTo} for the opposite check
 * @see {@link isLessThan} for the check that excludes the same instant
 * @see {@link between} for checking a lower and an upper end at once
 * @see {@link Order} for the order it compares by
 *
 * @stability unstable
 * @category comparisons
 * @since 0.4.0
 */
export const isLessThanOrEqualTo: {
  (that: Timestamp): (self: Timestamp) => boolean;
  (self: Timestamp, that: Timestamp): boolean;
} = timestamp.isLessThanOrEqualTo;

/**
 * Checks whether the first timestamp is later than the second, at full precision.
 *
 * **When to use**
 *
 * Use to test whether one instant comes strictly after another. Use
 * {@link isGreaterThanOrEqualTo} when the same instant also counts.
 *
 * @example Comparing two instants in one millisecond
 * ```ts
 * import { pipe } from "effect";
 * import { Timestamp } from "@visiolab/effect-firebase/firestore";
 *
 * const first = Timestamp.makeUnsafe(1_700_000_000, 1);
 * const second = Timestamp.makeUnsafe(1_700_000_000, 2);
 *
 * Timestamp.isGreaterThan(second, first); // true
 * pipe(first, Timestamp.isGreaterThan(second)); // false
 * ```
 *
 * @see {@link isLessThan} for the opposite check
 * @see {@link isGreaterThanOrEqualTo} for the check that also holds for the same instant
 * @see {@link Order} for the order it compares by
 *
 * @stability unstable
 * @category comparisons
 * @since 0.4.0
 */
export const isGreaterThan: {
  (that: Timestamp): (self: Timestamp) => boolean;
  (self: Timestamp, that: Timestamp): boolean;
} = timestamp.isGreaterThan;

/**
 * Checks whether the first timestamp is later than or the same instant as the second, at full precision.
 *
 * **When to use**
 *
 * Use to test whether one instant comes no earlier than another. Use
 * {@link isGreaterThan} when the same instant should not count.
 *
 * @example Checking that an offer has started
 * ```ts
 * import { Timestamp } from "@visiolab/effect-firebase/firestore";
 *
 * const startsAt = Timestamp.makeUnsafe(1_700_000_000, 0);
 * const now = Timestamp.makeUnsafe(1_700_000_000, 0);
 *
 * Timestamp.isGreaterThanOrEqualTo(now, startsAt); // true
 * ```
 *
 * @see {@link isLessThanOrEqualTo} for the opposite check
 * @see {@link isGreaterThan} for the check that excludes the same instant
 * @see {@link between} for checking a lower and an upper end at once
 * @see {@link Order} for the order it compares by
 *
 * @stability unstable
 * @category comparisons
 * @since 0.4.0
 */
export const isGreaterThanOrEqualTo: {
  (that: Timestamp): (self: Timestamp) => boolean;
  (self: Timestamp, that: Timestamp): boolean;
} = timestamp.isGreaterThanOrEqualTo;

/**
 * Checks whether a timestamp falls between `minimum` and `maximum`, both included, at full precision.
 *
 * **When to use**
 *
 * Use to test whether an instant lies in a range. Use {@link clamp} to move
 * an instant into the range instead.
 *
 * **Details**
 *
 * Returns `false` for every timestamp when `minimum` is later than `maximum`.
 *
 * @example Checking that an instant falls in a range
 * ```ts
 * import { pipe } from "effect";
 * import { Timestamp } from "@visiolab/effect-firebase/firestore";
 *
 * const range = {
 *   minimum: Timestamp.makeUnsafe(1_700_000_000, 0),
 *   maximum: Timestamp.makeUnsafe(1_800_000_000, 0),
 * };
 *
 * Timestamp.between(Timestamp.makeUnsafe(1_700_000_000, 0), range); // true
 * pipe(Timestamp.makeUnsafe(1_900_000_000, 0), Timestamp.between(range)); // false
 * ```
 *
 * @see {@link clamp} for bounding an instant to the range
 * @see {@link isGreaterThanOrEqualTo} for checking the lower end only
 * @see {@link isLessThanOrEqualTo} for checking the upper end only
 * @see {@link Order} for the order it compares by
 *
 * @stability unstable
 * @category comparisons
 * @since 0.4.0
 */
export const between: {
  (options: {
    readonly minimum: Timestamp;
    readonly maximum: Timestamp;
  }): (self: Timestamp) => boolean;
  (self: Timestamp, options: { readonly minimum: Timestamp; readonly maximum: Timestamp }): boolean;
} = timestamp.between;

/**
 * Returns the earlier of two timestamps, at full precision.
 *
 * **When to use**
 *
 * Use to keep the earlier of two instants without converting to
 * `DateTime`, which drops the digits finer than a millisecond.
 *
 * **Details**
 *
 * Returns the first timestamp when both are the same instant.
 *
 * @example Picking the earlier instant
 * ```ts
 * import { Timestamp } from "@visiolab/effect-firebase/firestore";
 *
 * const earlier = Timestamp.min(
 *   Timestamp.makeUnsafe(1_700_000_000, 2),
 *   Timestamp.makeUnsafe(1_700_000_000, 1),
 * ); // Timestamp.makeUnsafe(1_700_000_000, 1)
 * ```
 *
 * @see {@link max} for the later of the two
 * @see {@link clamp} for bounding an instant on both sides
 * @see {@link Order} for the order it compares by
 *
 * @stability unstable
 * @category comparisons
 * @since 0.4.0
 */
export const min: {
  (that: Timestamp): (self: Timestamp) => Timestamp;
  (self: Timestamp, that: Timestamp): Timestamp;
} = timestamp.min;

/**
 * Returns the later of two timestamps, at full precision.
 *
 * **When to use**
 *
 * Use to keep the later of two instants without converting to
 * `DateTime`, which drops the digits finer than a millisecond.
 *
 * **Details**
 *
 * Returns the first timestamp when both are the same instant.
 *
 * @example Picking the later instant
 * ```ts
 * import { Timestamp } from "@visiolab/effect-firebase/firestore";
 *
 * const later = Timestamp.max(
 *   Timestamp.makeUnsafe(1_700_000_000, 2),
 *   Timestamp.makeUnsafe(1_700_000_000, 1),
 * ); // Timestamp.makeUnsafe(1_700_000_000, 2)
 * ```
 *
 * @see {@link min} for the earlier of the two
 * @see {@link clamp} for bounding an instant on both sides
 * @see {@link Order} for the order it compares by
 *
 * @stability unstable
 * @category comparisons
 * @since 0.4.0
 */
export const max: {
  (that: Timestamp): (self: Timestamp) => Timestamp;
  (self: Timestamp, that: Timestamp): Timestamp;
} = timestamp.max;

/**
 * Bounds a timestamp to the range from `minimum` to `maximum`, both included, at full precision.
 *
 * **When to use**
 *
 * Use to move an instant into a range without converting to `DateTime`,
 * which drops the digits finer than a millisecond. Use {@link between} to only
 * check whether it is in the range.
 *
 * **Details**
 *
 * Returns `minimum` for an earlier timestamp, `maximum` for a later one, and the
 * timestamp itself when it is in the range.
 *
 * @example Bounding an instant to a range
 * ```ts
 * import { Timestamp } from "@visiolab/effect-firebase/firestore";
 *
 * const range = {
 *   minimum: Timestamp.makeUnsafe(1_700_000_000, 0),
 *   maximum: Timestamp.makeUnsafe(1_800_000_000, 0),
 * };
 *
 * const bounded = Timestamp.clamp(Timestamp.makeUnsafe(1_900_000_000, 0), range); // range.maximum
 * ```
 *
 * @see {@link between} for checking whether an instant is in the range
 * @see {@link min} for bounding an instant from above only
 * @see {@link max} for bounding an instant from below only
 * @see {@link Order} for the order it compares by
 *
 * @stability unstable
 * @category ordering
 * @since 0.4.0
 */
export const clamp: {
  (options: {
    readonly minimum: Timestamp;
    readonly maximum: Timestamp;
  }): (self: Timestamp) => Timestamp;
  (
    self: Timestamp,
    options: { readonly minimum: Timestamp; readonly maximum: Timestamp },
  ): Timestamp;
} = timestamp.clamp;

/**
 * Formats a timestamp as an ISO 8601 string in UTC, with all nine fractional
 * digits.
 *
 * **When to use**
 *
 * Use to print or log a timestamp without losing the digits finer than a
 * millisecond. Use {@link toDateTime} to compute with it as a date.
 *
 * **Details**
 *
 * Always writes nine fractional digits and a four-digit year, so the strings
 * of any two timestamps from year 1 to year 9999 sort as the timestamps do.
 * A timestamp's `toString` wraps this string as `Timestamp(…)`.
 *
 * @example Formatting a timestamp
 * ```ts
 * import { Timestamp } from "@visiolab/effect-firebase/firestore";
 *
 * Timestamp.formatIso(Timestamp.makeUnsafe(1_700_000_000, 123_456_789));
 * // => "2023-11-14T22:13:20.123456789Z"
 * ```
 *
 * @see {@link toDateTime} for a `DateTime.Utc`, to the millisecond
 * @see {@link toMillis} for milliseconds since the Unix epoch
 *
 * @stability unstable
 * @category conversions
 * @since 0.4.0
 */
export const formatIso: (self: Timestamp) => string = timestamp.formatIso;

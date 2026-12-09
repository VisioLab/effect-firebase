import {
  DateTime,
  Effect,
  Equal,
  type Equivalence as equivalence,
  Hash,
  Inspectable,
  Option,
  Order as order,
  Pipeable,
  Predicate,
  String as String_,
} from "effect";
import type * as Timestamp from "../Timestamp.ts";

/** @internal */
export const TypeId = "~@visiolab/effect-firebase/firestore/Timestamp";

/**
 * From `0001-01-01T00:00:00Z`, the earliest instant Firestore addresses, to
 * `9999-12-31T23:59:59Z`, the latest.
 *
 * @internal
 */
export const secondsRange = { minimum: -62_135_596_800, maximum: 253_402_300_799 } as const;

/** @internal */
export const nanosecondsRange = { minimum: 0, maximum: 999_999_999 } as const;

const nanosecondsPerMillisecond = 1_000_000;

/** Kept apart from the guards below, which narrow a `number` to `never`. */
const inSecondsRange = (n: number): boolean =>
  Number.isInteger(n) && n >= secondsRange.minimum && n <= secondsRange.maximum;

const inNanosecondsRange = (n: number): boolean =>
  Number.isInteger(n) && n >= nanosecondsRange.minimum && n <= nanosecondsRange.maximum;

/** @internal */
export const isTimestamp = (u: unknown): u is Timestamp.Timestamp =>
  Predicate.hasProperty(u, TypeId) &&
  u[TypeId] === TypeId &&
  Predicate.hasProperty(u, "seconds") &&
  Predicate.hasProperty(u, "nanoseconds") &&
  Predicate.isNumber(u.seconds) &&
  Predicate.isNumber(u.nanoseconds) &&
  inSecondsRange(u.seconds) &&
  inNanosecondsRange(u.nanoseconds);

/**
 * The same instant, at full precision. `===` counts `-0` seconds as `0`, which
 * `Hash.number` hashes alike.
 *
 * @internal
 */
export const Equivalence: equivalence.Equivalence<Timestamp.Timestamp> = (self, that) =>
  self.seconds === that.seconds && self.nanoseconds === that.nanoseconds;

const Proto: Omit<Timestamp.Timestamp, "seconds" | "nanoseconds"> = {
  ...Inspectable.BaseProto,
  [TypeId]: TypeId,
  pipe() {
    return Pipeable.pipeArguments(this, arguments);
  },
  toJSON(this: Timestamp.Timestamp) {
    return { _id: "Timestamp", seconds: this.seconds, nanoseconds: this.nanoseconds };
  },
  toString(this: Timestamp.Timestamp) {
    return `Timestamp(${formatIso(this)})`;
  },
  [Equal.symbol](this: Timestamp.Timestamp, that: unknown): boolean {
    return isTimestamp(that) && Equivalence(this, that);
  },
  [Hash.symbol](this: Timestamp.Timestamp): number {
    return Hash.combine(Hash.number(this.seconds), Hash.number(this.nanoseconds));
  },
};

/**
 * Builds the value without checking its fields, for ones already checked.
 *
 * @internal
 */
export const makeUnchecked = (seconds: number, nanoseconds: number): Timestamp.Timestamp =>
  Object.assign(Object.create(Proto) as typeof Proto, { seconds, nanoseconds });

/** @internal */
export const makeUnsafe = (seconds: number, nanoseconds: number): Timestamp.Timestamp => {
  if (!inSecondsRange(seconds)) {
    throw new Error(
      `Invalid Firestore timestamp: seconds must be an integer between ${secondsRange.minimum} and ${secondsRange.maximum}, got ${seconds}`,
    );
  }
  if (!inNanosecondsRange(nanoseconds)) {
    throw new Error(
      `Invalid Firestore timestamp: nanoseconds must be an integer between ${nanosecondsRange.minimum} and ${nanosecondsRange.maximum}, got ${nanoseconds}`,
    );
  }
  return makeUnchecked(seconds, nanoseconds);
};

/** @internal */
export const make = (seconds: number, nanoseconds: number): Option.Option<Timestamp.Timestamp> =>
  inSecondsRange(seconds) && inNanosecondsRange(nanoseconds)
    ? Option.some(makeUnchecked(seconds, nanoseconds))
    : Option.none();

/** Splits milliseconds into the second and the fraction of it Firestore stores. */
const partsOfMillis = (millis: number): readonly [seconds: number, nanoseconds: number] => {
  const seconds = Math.floor(millis / 1000);
  return [seconds, Math.floor((millis - seconds * 1000) * nanosecondsPerMillisecond)];
};

/** @internal */
export const fromMillisUnsafe = (millis: number): Timestamp.Timestamp =>
  makeUnsafe(...partsOfMillis(millis));

/** @internal */
export const fromMillis = (millis: number): Option.Option<Timestamp.Timestamp> =>
  make(...partsOfMillis(millis));

/** @internal */
export const fromDateTimeUnsafe = (dateTime: DateTime.Utc): Timestamp.Timestamp =>
  fromMillisUnsafe(DateTime.toEpochMillis(dateTime));

/** @internal */
export const fromDateTime = (dateTime: DateTime.Utc): Option.Option<Timestamp.Timestamp> =>
  fromMillis(DateTime.toEpochMillis(dateTime));

/** @internal */
export const now: Effect.Effect<Timestamp.Timestamp> = Effect.map(DateTime.now, fromDateTimeUnsafe);

/** @internal */
export const toMillis = (self: Timestamp.Timestamp): number =>
  self.seconds * 1000 + Math.floor(self.nanoseconds / nanosecondsPerMillisecond);

/** @internal */
export const toDateTime = (self: Timestamp.Timestamp): DateTime.Utc =>
  DateTime.makeUnsafe(toMillis(self));

/** @internal */
export const Order: order.Order<Timestamp.Timestamp> = order.make((self, that) =>
  self.seconds === that.seconds
    ? order.Number(self.nanoseconds, that.nanoseconds)
    : order.Number(self.seconds, that.seconds),
);

/** @internal */
export const isLessThan: {
  (that: Timestamp.Timestamp): (self: Timestamp.Timestamp) => boolean;
  (self: Timestamp.Timestamp, that: Timestamp.Timestamp): boolean;
} = order.isLessThan(Order);

/** @internal */
export const isLessThanOrEqualTo: {
  (that: Timestamp.Timestamp): (self: Timestamp.Timestamp) => boolean;
  (self: Timestamp.Timestamp, that: Timestamp.Timestamp): boolean;
} = order.isLessThanOrEqualTo(Order);

/** @internal */
export const isGreaterThan: {
  (that: Timestamp.Timestamp): (self: Timestamp.Timestamp) => boolean;
  (self: Timestamp.Timestamp, that: Timestamp.Timestamp): boolean;
} = order.isGreaterThan(Order);

/** @internal */
export const isGreaterThanOrEqualTo: {
  (that: Timestamp.Timestamp): (self: Timestamp.Timestamp) => boolean;
  (self: Timestamp.Timestamp, that: Timestamp.Timestamp): boolean;
} = order.isGreaterThanOrEqualTo(Order);

/** @internal */
export const between: {
  (options: {
    readonly minimum: Timestamp.Timestamp;
    readonly maximum: Timestamp.Timestamp;
  }): (self: Timestamp.Timestamp) => boolean;
  (
    self: Timestamp.Timestamp,
    options: { readonly minimum: Timestamp.Timestamp; readonly maximum: Timestamp.Timestamp },
  ): boolean;
} = order.isBetween(Order);

/** @internal */
export const min: {
  (that: Timestamp.Timestamp): (self: Timestamp.Timestamp) => Timestamp.Timestamp;
  (self: Timestamp.Timestamp, that: Timestamp.Timestamp): Timestamp.Timestamp;
} = order.min(Order);

/** @internal */
export const max: {
  (that: Timestamp.Timestamp): (self: Timestamp.Timestamp) => Timestamp.Timestamp;
  (self: Timestamp.Timestamp, that: Timestamp.Timestamp): Timestamp.Timestamp;
} = order.max(Order);

/** @internal */
export const clamp: {
  (options: {
    readonly minimum: Timestamp.Timestamp;
    readonly maximum: Timestamp.Timestamp;
  }): (self: Timestamp.Timestamp) => Timestamp.Timestamp;
  (
    self: Timestamp.Timestamp,
    options: { readonly minimum: Timestamp.Timestamp; readonly maximum: Timestamp.Timestamp },
  ): Timestamp.Timestamp;
} = order.clamp(Order);

/** @internal */
export const formatIso = (self: Timestamp.Timestamp): string => {
  // `toISOString` writes years 1 to 9999 with four digits; only the
  // milliseconds it prints need replacing by the nanoseconds.
  const wholeSeconds = String_.slice(
    0,
    -"000Z".length,
  )(new Date(self.seconds * 1000).toISOString());
  return `${wholeSeconds}${String_.padStart(9, "0")(String(self.nanoseconds))}Z`;
};

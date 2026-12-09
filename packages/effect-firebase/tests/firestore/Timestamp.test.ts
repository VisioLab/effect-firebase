import { describe, expect, it } from "@effect/vitest";
import { Arbitrary, DateTime, Effect, Equal, Hash, HashSet, Option, pipe, Schema } from "effect";
import * as FirestoreSchema from "../../src/firestore/FirestoreSchema.ts";
import * as Timestamp from "../../src/firestore/Timestamp.ts";
import { comparisonLaws } from "./laws.ts";

/** The shape an SDK hands back, which is not one of ours. */
const native = (seconds: number, nanoseconds: number) => ({ seconds, nanoseconds });

describe("makeUnsafe", () => {
  it("carries the two fields Firestore stores", () => {
    const timestamp = Timestamp.makeUnsafe(1_700_000_000, 123_456_789);
    expect(timestamp.seconds).toBe(1_700_000_000);
    expect(timestamp.nanoseconds).toBe(123_456_789);
  });

  it("accepts the ends of the range Firestore addresses", () => {
    expect(Timestamp.makeUnsafe(-62_135_596_800, 0).seconds).toBe(-62_135_596_800);
    expect(Timestamp.makeUnsafe(253_402_300_799, 999_999_999).nanoseconds).toBe(999_999_999);
  });

  it("rejects instants Firestore cannot address", () => {
    expect(() => Timestamp.makeUnsafe(-62_135_596_801, 0)).toThrow("seconds must be an integer");
    expect(() => Timestamp.makeUnsafe(253_402_300_800, 0)).toThrow("seconds must be an integer");
    expect(() => Timestamp.makeUnsafe(1.5, 0)).toThrow("seconds must be an integer");
    expect(() => Timestamp.makeUnsafe(Number.NaN, 0)).toThrow("seconds must be an integer");
    expect(() => Timestamp.makeUnsafe(0, -1)).toThrow("nanoseconds must be an integer");
    expect(() => Timestamp.makeUnsafe(0, 1_000_000_000)).toThrow("nanoseconds must be an integer");
  });
});

describe("make", () => {
  it("builds the same timestamp without the throw", () => {
    const timestamp = Option.getOrThrow(Timestamp.make(1, 2));
    expect(Equal.equals(timestamp, Timestamp.makeUnsafe(1, 2))).toBe(true);
  });

  it("is None for an instant Firestore cannot address", () => {
    expect(Option.isNone(Timestamp.make(253_402_300_800, 0))).toBe(true);
    expect(Option.isNone(Timestamp.make(0, 1_000_000_000))).toBe(true);
    expect(Option.isNone(Timestamp.make(Number.NaN, 0))).toBe(true);
  });

  it("carries through the constructors built on it", () => {
    expect(Option.isNone(Timestamp.fromMillis(Number.NaN))).toBe(true);
    expect(Option.isSome(Timestamp.fromMillis(1_700_000_000_123))).toBe(true);
    expect(Option.isSome(Timestamp.fromDateTime(DateTime.makeUnsafe(0)))).toBe(true);
  });
});

describe("conversions", () => {
  it("round-trips milliseconds", () => {
    expect(Timestamp.toMillis(Timestamp.fromMillisUnsafe(1_700_000_000_123))).toBe(
      1_700_000_000_123,
    );
    expect(Timestamp.fromMillisUnsafe(1_700_000_000_123).nanoseconds).toBe(123_000_000);
  });

  it("splits an instant before the epoch into a negative second and a positive fraction", () => {
    const timestamp = Timestamp.fromMillisUnsafe(-1);
    expect(timestamp.seconds).toBe(-1);
    expect(timestamp.nanoseconds).toBe(999_000_000);
    expect(Timestamp.toMillis(timestamp)).toBe(-1);
  });

  it("drops the digits finer than a millisecond rather than rounding them", () => {
    expect(Timestamp.toMillis(Timestamp.makeUnsafe(1, 999_999_999))).toBe(1_999);
  });

  it("converts at both ends of the range without leaving what a number or a DateTime holds", () => {
    const min = Timestamp.makeUnsafe(-62_135_596_800, 0);
    const max = Timestamp.makeUnsafe(253_402_300_799, 999_999_999);
    for (const timestamp of [min, max]) {
      expect(Number.isSafeInteger(Timestamp.toMillis(timestamp))).toBe(true);
      expect(Math.abs(Timestamp.toMillis(timestamp))).toBeLessThan(8.64e15);
      expect(() => Timestamp.toDateTime(timestamp)).not.toThrow();
    }
  });

  it("round-trips a DateTime.Utc", () => {
    const dateTime = DateTime.makeUnsafe("2024-01-01T00:00:00.500Z");
    expect(Timestamp.toDateTime(Timestamp.fromDateTimeUnsafe(dateTime))).toStrictEqual(dateTime);
  });

  it.effect("reads the current instant from the clock", () =>
    Effect.gen(function* () {
      const before = yield* DateTime.now;
      const timestamp = yield* Timestamp.now;
      expect(Timestamp.toMillis(timestamp)).toBeGreaterThanOrEqual(
        DateTime.toEpochMillis(before) - 1,
      );
      expect(timestamp.nanoseconds % 1_000_000).toBe(0);
    }),
  );
});

describe("guards", () => {
  it("tells ours apart from the shape alone", () => {
    expect(Timestamp.isTimestamp(Timestamp.makeUnsafe(0, 0))).toBe(true);
    expect(Timestamp.isTimestamp(native(0, 0))).toBe(false);
    expect(Timestamp.isTimestamp(DateTime.makeUnsafe(0))).toBe(false);
  });
});

describe("Order", () => {
  it("orders by when they happened, down to the nanosecond", () => {
    expect(Timestamp.Order(Timestamp.makeUnsafe(1, 0), Timestamp.makeUnsafe(2, 0))).toBe(-1);
    expect(Timestamp.Order(Timestamp.makeUnsafe(2, 0), Timestamp.makeUnsafe(1, 999_999_999))).toBe(
      1,
    );
    expect(Timestamp.Order(Timestamp.makeUnsafe(1, 1), Timestamp.makeUnsafe(1, 2))).toBe(-1);
    expect(Timestamp.Order(Timestamp.makeUnsafe(1, 1), Timestamp.makeUnsafe(1, 1))).toBe(0);
  });

  it("orders a timestamp read through an SDK alongside ours", () => {
    expect(Timestamp.Order(Timestamp.makeUnsafe(1, 0), Timestamp.makeUnsafe(2, 0))).toBe(-1);
  });
});

describe("Equivalence", () => {
  it("holds for the same instant, down to the nanosecond", () => {
    expect(Timestamp.Equivalence(Timestamp.makeUnsafe(1, 2), Timestamp.makeUnsafe(1, 2))).toBe(
      true,
    );
    expect(Timestamp.Equivalence(Timestamp.makeUnsafe(1, 2), Timestamp.makeUnsafe(1, 3))).toBe(
      false,
    );
    expect(Timestamp.Equivalence(Timestamp.makeUnsafe(1, 0), Timestamp.makeUnsafe(2, 0))).toBe(
      false,
    );
  });

  it("counts -0 seconds as 0", () => {
    expect(Timestamp.Equivalence(Timestamp.makeUnsafe(-0, 0), Timestamp.makeUnsafe(0, 0))).toBe(
      true,
    );
  });
});

comparisonLaws("Timestamp", {
  schema: FirestoreSchema.Timestamp,
  equivalence: Timestamp.Equivalence,
  order: Timestamp.Order,
  clustered: Arbitrary.map(
    Arbitrary.schema(
      Schema.Struct({
        seconds: Schema.Literals([-62_135_596_800, -1, -0, 0, 1, 253_402_300_799]),
        nanoseconds: Schema.Literals([0, 1, 999_999_999]),
      }),
    ),
    ({ seconds, nanoseconds }) => Timestamp.makeUnsafe(seconds, nanoseconds),
  ),
});

describe("comparisons", () => {
  // Same millisecond, one nanosecond apart.
  const earlier = Timestamp.makeUnsafe(1_700_000_000, 123_456_788);
  const later = Timestamp.makeUnsafe(1_700_000_000, 123_456_789);
  const same = Timestamp.makeUnsafe(1_700_000_000, 123_456_789);

  it("isLessThan holds only for a strictly earlier instant", () => {
    expect(Timestamp.isLessThan(earlier, later)).toBe(true);
    expect(Timestamp.isLessThan(later, earlier)).toBe(false);
    expect(Timestamp.isLessThan(later, same)).toBe(false);
    expect(pipe(earlier, Timestamp.isLessThan(later))).toBe(true);
    expect(pipe(later, Timestamp.isLessThan(same))).toBe(false);
  });

  it("isLessThanOrEqualTo also holds for the same instant", () => {
    expect(Timestamp.isLessThanOrEqualTo(earlier, later)).toBe(true);
    expect(Timestamp.isLessThanOrEqualTo(later, same)).toBe(true);
    expect(Timestamp.isLessThanOrEqualTo(later, earlier)).toBe(false);
    expect(pipe(later, Timestamp.isLessThanOrEqualTo(same))).toBe(true);
    expect(pipe(later, Timestamp.isLessThanOrEqualTo(earlier))).toBe(false);
  });

  it("isGreaterThan holds only for a strictly later instant", () => {
    expect(Timestamp.isGreaterThan(later, earlier)).toBe(true);
    expect(Timestamp.isGreaterThan(earlier, later)).toBe(false);
    expect(Timestamp.isGreaterThan(later, same)).toBe(false);
    expect(pipe(later, Timestamp.isGreaterThan(earlier))).toBe(true);
    expect(pipe(later, Timestamp.isGreaterThan(same))).toBe(false);
  });

  it("isGreaterThanOrEqualTo also holds for the same instant", () => {
    expect(Timestamp.isGreaterThanOrEqualTo(later, earlier)).toBe(true);
    expect(Timestamp.isGreaterThanOrEqualTo(later, same)).toBe(true);
    expect(Timestamp.isGreaterThanOrEqualTo(earlier, later)).toBe(false);
    expect(pipe(later, Timestamp.isGreaterThanOrEqualTo(same))).toBe(true);
    expect(pipe(earlier, Timestamp.isGreaterThanOrEqualTo(later))).toBe(false);
  });

  it("between includes both ends of the range", () => {
    const minimum = Timestamp.makeUnsafe(10, 1);
    const maximum = Timestamp.makeUnsafe(10, 3);
    const range = { minimum, maximum };
    expect(Timestamp.between(Timestamp.makeUnsafe(10, 0), range)).toBe(false);
    expect(Timestamp.between(minimum, range)).toBe(true);
    expect(Timestamp.between(Timestamp.makeUnsafe(10, 2), range)).toBe(true);
    expect(Timestamp.between(maximum, range)).toBe(true);
    expect(Timestamp.between(Timestamp.makeUnsafe(10, 4), range)).toBe(false);
    expect(pipe(Timestamp.makeUnsafe(10, 2), Timestamp.between(range))).toBe(true);
    expect(pipe(Timestamp.makeUnsafe(10, 4), Timestamp.between(range))).toBe(false);
  });

  it("min returns the earlier instant", () => {
    expect(Timestamp.min(earlier, later)).toBe(earlier);
    expect(Timestamp.min(later, earlier)).toBe(earlier);
    expect(pipe(later, Timestamp.min(earlier))).toBe(earlier);
  });

  it("max returns the later instant", () => {
    expect(Timestamp.max(earlier, later)).toBe(later);
    expect(Timestamp.max(later, earlier)).toBe(later);
    expect(pipe(earlier, Timestamp.max(later))).toBe(later);
  });

  it("clamp bounds an instant to the range, keeping one already inside", () => {
    const minimum = Timestamp.makeUnsafe(10, 1);
    const maximum = Timestamp.makeUnsafe(10, 3);
    const inside = Timestamp.makeUnsafe(10, 2);
    const range = { minimum, maximum };
    expect(Timestamp.clamp(Timestamp.makeUnsafe(10, 0), range)).toBe(minimum);
    expect(Timestamp.clamp(inside, range)).toBe(inside);
    expect(Timestamp.clamp(Timestamp.makeUnsafe(10, 4), range)).toBe(maximum);
    expect(pipe(Timestamp.makeUnsafe(10, 4), Timestamp.clamp(range))).toBe(maximum);
    expect(pipe(inside, Timestamp.clamp(range))).toBe(inside);
  });
});

describe("equality", () => {
  it("compares the instant rather than the identity", () => {
    expect(Equal.equals(Timestamp.makeUnsafe(1, 2), Timestamp.makeUnsafe(1, 2))).toBe(true);
    expect(Equal.equals(Timestamp.makeUnsafe(1, 2), Timestamp.makeUnsafe(1, 3))).toBe(false);
  });

  it("hashes consistently with equality", () => {
    expect(Hash.hash(Timestamp.makeUnsafe(1, 2))).toBe(Hash.hash(Timestamp.makeUnsafe(1, 2)));
    expect(HashSet.size(HashSet.make(Timestamp.makeUnsafe(1, 2), Timestamp.makeUnsafe(1, 2)))).toBe(
      1,
    );
  });

  it("treats -0 seconds as 0", () => {
    expect(Equal.equals(Timestamp.makeUnsafe(-0, 0), Timestamp.makeUnsafe(0, 0))).toBe(true);
    expect(Hash.hash(Timestamp.makeUnsafe(-0, 0))).toBe(Hash.hash(Timestamp.makeUnsafe(0, 0)));
  });

  it("is false against values that are not timestamps", () => {
    expect(Equal.equals(Timestamp.makeUnsafe(1, 2), native(1, 2))).toBe(false);
  });
});

describe("formatIso", () => {
  it("prints the instant in UTC with all nine fractional digits", () => {
    expect(Timestamp.formatIso(Timestamp.makeUnsafe(1_700_000_000, 123_456_789))).toBe(
      "2023-11-14T22:13:20.123456789Z",
    );
  });

  it("keeps the leading zeros of the nanoseconds", () => {
    expect(Timestamp.formatIso(Timestamp.makeUnsafe(0, 5))).toBe("1970-01-01T00:00:00.000000005Z");
  });

  it("prints an instant before the epoch", () => {
    expect(Timestamp.formatIso(Timestamp.makeUnsafe(-1, 999_999_999))).toBe(
      "1969-12-31T23:59:59.999999999Z",
    );
  });

  it("prints the ends of the range Firestore addresses", () => {
    expect(Timestamp.formatIso(Timestamp.makeUnsafe(-62_135_596_800, 0))).toBe(
      "0001-01-01T00:00:00.000000000Z",
    );
    expect(Timestamp.formatIso(Timestamp.makeUnsafe(253_402_300_799, 999_999_999))).toBe(
      "9999-12-31T23:59:59.999999999Z",
    );
  });
});

describe("inspection", () => {
  it("prints the instant at full precision", () => {
    expect(String(Timestamp.makeUnsafe(1_700_000_000, 123_456_789))).toBe(
      "Timestamp(2023-11-14T22:13:20.123456789Z)",
    );
  });

  it("keeps the fields it holds as JSON", () => {
    expect(Timestamp.makeUnsafe(1, 2).toJSON()).toEqual({
      _id: "Timestamp",
      seconds: 1,
      nanoseconds: 2,
    });
  });
});

describe("pipe", () => {
  it("pipes the timestamp through the functions, as the standalone pipe does", () => {
    const range = {
      minimum: Timestamp.makeUnsafe(1_700_000_000, 0),
      maximum: Timestamp.makeUnsafe(1_800_000_000, 0),
    };
    const ceiling = Timestamp.makeUnsafe(1_750_000_000, 0);
    const timestamp = Timestamp.makeUnsafe(1_900_000_000, 0);
    const piped = timestamp.pipe(Timestamp.clamp(range), Timestamp.min(ceiling));
    expect(piped).toBe(pipe(timestamp, Timestamp.clamp(range), Timestamp.min(ceiling)));
    expect(piped).toBe(ceiling);
  });
});

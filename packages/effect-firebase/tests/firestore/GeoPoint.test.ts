import { describe, expect, it } from "@effect/vitest";
import { Arbitrary, Array, Equal, Hash, HashSet, Option, Order, pipe, Schema } from "effect";
import * as FirestoreSchema from "../../src/firestore/FirestoreSchema.ts";
import * as GeoPoint from "../../src/firestore/GeoPoint.ts";
import { comparisonLaws } from "./laws.ts";

/** The shape an SDK hands back, which is not one of ours. */
const native = (latitude: number, longitude: number) => ({ latitude, longitude });

describe("makeUnsafe", () => {
  it("carries the two fields Firestore stores", () => {
    const point = GeoPoint.makeUnsafe(52.52, 13.405);
    expect(point.latitude).toBe(52.52);
    expect(point.longitude).toBe(13.405);
  });

  it("accepts the ends of the range Firestore stores", () => {
    expect(GeoPoint.makeUnsafe(-90, -180).latitude).toBe(-90);
    expect(GeoPoint.makeUnsafe(90, 180).longitude).toBe(180);
  });

  it("rejects places Firestore cannot store", () => {
    expect(() => GeoPoint.makeUnsafe(90.1, 0)).toThrow("latitude must be a number");
    expect(() => GeoPoint.makeUnsafe(-90.1, 0)).toThrow("latitude must be a number");
    expect(() => GeoPoint.makeUnsafe(Number.NaN, 0)).toThrow("latitude must be a number");
    expect(() => GeoPoint.makeUnsafe(0, 180.1)).toThrow("longitude must be a number");
    expect(() => GeoPoint.makeUnsafe(0, -180.1)).toThrow("longitude must be a number");
    expect(() => GeoPoint.makeUnsafe(0, Number.POSITIVE_INFINITY)).toThrow(
      "longitude must be a number",
    );
  });
});

describe("make", () => {
  it("builds the same geopoint without the throw", () => {
    const point = Option.getOrThrow(GeoPoint.make(1, 2));
    expect(Equal.equals(point, GeoPoint.makeUnsafe(1, 2))).toBe(true);
  });

  it("is None for a place Firestore cannot store", () => {
    expect(Option.isNone(GeoPoint.make(91, 0))).toBe(true);
    expect(Option.isNone(GeoPoint.make(0, 181))).toBe(true);
    expect(Option.isNone(GeoPoint.make(Number.NaN, 0))).toBe(true);
  });
});

describe("guards", () => {
  it("tells ours apart from the shape alone", () => {
    expect(GeoPoint.isGeoPoint(GeoPoint.makeUnsafe(0, 0))).toBe(true);
    expect(GeoPoint.isGeoPoint(native(0, 0))).toBe(false);
  });
});

describe("Equivalence", () => {
  it("holds for the same latitude and longitude", () => {
    expect(GeoPoint.Equivalence(GeoPoint.makeUnsafe(1, 2), GeoPoint.makeUnsafe(1, 2))).toBe(true);
    expect(GeoPoint.Equivalence(GeoPoint.makeUnsafe(1, 2), GeoPoint.makeUnsafe(1, 3))).toBe(false);
    expect(GeoPoint.Equivalence(GeoPoint.makeUnsafe(1, 2), GeoPoint.makeUnsafe(2, 2))).toBe(false);
  });

  it("counts -0 as 0", () => {
    expect(GeoPoint.Equivalence(GeoPoint.makeUnsafe(-0, -0), GeoPoint.makeUnsafe(0, 0))).toBe(true);
  });

  it("tells apart what Firestore tells apart, though they are one place", () => {
    expect(GeoPoint.Equivalence(GeoPoint.makeUnsafe(0, 180), GeoPoint.makeUnsafe(0, -180))).toBe(
      false,
    );
    expect(GeoPoint.Equivalence(GeoPoint.makeUnsafe(90, 0), GeoPoint.makeUnsafe(90, 45))).toBe(
      false,
    );
  });
});

describe("Order", () => {
  it("sorts by latitude first, whatever the longitude", () => {
    expect(GeoPoint.Order(GeoPoint.makeUnsafe(1, 180), GeoPoint.makeUnsafe(2, -180))).toBe(-1);
    expect(GeoPoint.Order(GeoPoint.makeUnsafe(2, -180), GeoPoint.makeUnsafe(1, 180))).toBe(1);
  });

  it("sorts by longitude on the same latitude", () => {
    expect(GeoPoint.Order(GeoPoint.makeUnsafe(1, -180), GeoPoint.makeUnsafe(1, 180))).toBe(-1);
    expect(GeoPoint.Order(GeoPoint.makeUnsafe(1, 2), GeoPoint.makeUnsafe(1, 2))).toBe(0);
  });

  it("sorts a list the way Firestore does", () => {
    const sorted = Array.sort(
      [
        GeoPoint.makeUnsafe(10, -5),
        GeoPoint.makeUnsafe(-10, 170),
        GeoPoint.makeUnsafe(10, -170),
        GeoPoint.makeUnsafe(-10, 5),
      ],
      GeoPoint.Order,
    );
    expect(Array.map(sorted, ({ latitude, longitude }) => [latitude, longitude])).toEqual([
      [-10, 5],
      [-10, 170],
      [10, -170],
      [10, -5],
    ]);
  });
});

comparisonLaws("GeoPoint", {
  schema: FirestoreSchema.GeoPoint,
  equivalence: GeoPoint.Equivalence,
  order: GeoPoint.Order,
  clustered: Arbitrary.map(
    Arbitrary.schema(
      Schema.Struct({
        latitude: Schema.Literals([-90, -1, -0, 0, 1, 90]),
        longitude: Schema.Literals([-180, -0, 0, 0.5, 180]),
      }),
    ),
    ({ latitude, longitude }) => GeoPoint.makeUnsafe(latitude, longitude),
  ),
});

describe("equality", () => {
  it("compares the place rather than the identity", () => {
    expect(Equal.equals(GeoPoint.makeUnsafe(1, 2), GeoPoint.makeUnsafe(1, 2))).toBe(true);
    expect(Equal.equals(GeoPoint.makeUnsafe(1, 2), GeoPoint.makeUnsafe(2, 1))).toBe(false);
  });

  it("hashes consistently with equality", () => {
    expect(Hash.hash(GeoPoint.makeUnsafe(1, 2))).toBe(Hash.hash(GeoPoint.makeUnsafe(1, 2)));
    expect(HashSet.size(HashSet.make(GeoPoint.makeUnsafe(1, 2), GeoPoint.makeUnsafe(1, 2)))).toBe(
      1,
    );
  });

  it("treats -0 as 0", () => {
    expect(Equal.equals(GeoPoint.makeUnsafe(-0, -0), GeoPoint.makeUnsafe(0, 0))).toBe(true);
    expect(Hash.hash(GeoPoint.makeUnsafe(-0, -0))).toBe(Hash.hash(GeoPoint.makeUnsafe(0, 0)));
  });

  it("is false against values that are not geopoints", () => {
    expect(Equal.equals(GeoPoint.makeUnsafe(1, 2), native(1, 2))).toBe(false);
  });
});

describe("inspection", () => {
  it("prints the latitude and longitude", () => {
    expect(String(GeoPoint.makeUnsafe(52.52, -13.405))).toBe("GeoPoint(52.52, -13.405)");
  });

  it("keeps the fields it holds as JSON", () => {
    expect(GeoPoint.makeUnsafe(1, 2).toJSON()).toEqual({
      _id: "GeoPoint",
      latitude: 1,
      longitude: 2,
    });
  });
});

describe("pipe", () => {
  it("pipes the point through the functions, as the standalone pipe does", () => {
    const range = { minimum: GeoPoint.makeUnsafe(0, 0), maximum: GeoPoint.makeUnsafe(10, 10) };
    const floor = GeoPoint.makeUnsafe(5, 0);
    const point = GeoPoint.makeUnsafe(20, 0);
    const clamp = Order.clamp(GeoPoint.Order)(range);
    const max = Order.max(GeoPoint.Order)(floor);
    expect(point.pipe(clamp, max)).toBe(pipe(point, clamp, max));
    expect(point.pipe(clamp, max)).toBe(range.maximum);
  });
});

/**
 * Firestore geopoints, independent of either SDK.
 *
 * Firestore stores a place on the globe as a latitude and a longitude, and
 * each SDK reads it back as its own `GeoPoint` class. This module owns a
 * portable version of that value, so a document schema works the same under
 * the Admin SDK and the client SDK.
 *
 * @see {@link FirestoreSchema.GeoPoint} for storing a `GeoPoint` in a document
 *
 * @stability unstable
 * @since 0.2.0
 */
import type {
  Equal,
  Equivalence as equivalence,
  Inspectable,
  Option,
  Order as order,
  Pipeable,
} from "effect";
import * as geoPoint from "./internal/geoPoint.ts";

const TypeId = geoPoint.TypeId;

/**
 * A place on the globe, stored the way Firestore stores it.
 *
 * **Details**
 *
 * Two geopoints are equal when their latitudes and longitudes are, the same
 * as {@link Equivalence}. A geopoint is a pair of numbers, not a place: two
 * pairs naming one place are different values, as they are to Firestore.
 * Longitude 180 and -180 are, and so are two points at a pole with different
 * longitudes.
 *
 * Its `toString` prints `GeoPoint(52.52, 13.405)`; `toJSON` keeps the two
 * numbers as fields.
 *
 * @see {@link FirestoreSchema.GeoPoint} for the schema of this value
 *
 * @stability unstable
 * @category models
 * @since 0.2.0
 */
export interface GeoPoint extends Equal.Equal, Inspectable.Inspectable, Pipeable.Pipeable {
  readonly [TypeId]: typeof TypeId;
  /** Degrees north of the equator, between -90 and 90. */
  readonly latitude: number;
  /** Degrees east of the prime meridian, between -180 and 180. */
  readonly longitude: number;
}

/**
 * Checks whether `u` is a {@link GeoPoint} built by this module.
 *
 * An SDK's own `GeoPoint` is not one.
 *
 * @stability unstable
 * @category guards
 * @since 0.2.0
 */
export const isGeoPoint: (u: unknown) => u is GeoPoint = geoPoint.isGeoPoint;

/**
 * Builds a geopoint from a latitude and a longitude, throwing when either is
 * out of range.
 *
 * **When to use**
 *
 * Use for coordinates known to be valid, such as constants. Use {@link make}
 * for coordinates you have not checked.
 *
 * **Details**
 *
 * Throws unless `latitude` is a number from -90 to 90 and `longitude` a number
 * from -180 to 180.
 *
 * @example Building a geopoint
 * ```ts
 * import { GeoPoint } from "@visiolab/effect-firebase/firestore";
 *
 * const berlin = GeoPoint.makeUnsafe(52.52, 13.405);
 * ```
 *
 * @see {@link make} for the same check returning an `Option`
 *
 * @stability unstable
 * @category constructors
 * @since 0.2.0
 */
export const makeUnsafe: (latitude: number, longitude: number) => GeoPoint = geoPoint.makeUnsafe;

/**
 * Builds a geopoint from a latitude and a longitude, or `None` when either is
 * out of range.
 *
 * **When to use**
 *
 * Use when the coordinates come from outside the program and may be invalid.
 *
 * **Details**
 *
 * Returns `None` unless `latitude` is a number from -90 to 90 and `longitude`
 * a number from -180 to 180.
 *
 * @example Building a geopoint from untrusted input
 * ```ts
 * import { GeoPoint } from "@visiolab/effect-firebase/firestore";
 *
 * GeoPoint.make(52.52, 13.405); // Option.some(...)
 * GeoPoint.make(91, 0); // Option.none()
 * ```
 *
 * @see {@link makeUnsafe} for the same check throwing instead
 *
 * @stability unstable
 * @category constructors
 * @since 0.2.0
 */
export const make: (latitude: number, longitude: number) => Option.Option<GeoPoint> = geoPoint.make;

/**
 * Checks whether two geopoints have the same latitude and longitude.
 *
 * **When to use**
 *
 * Use to pass geopoint equality to a combinator that takes an `Equivalence`,
 * such as `Array.dedupeWith`, `Stream.changesWith` or `Equivalence.mapInput`.
 *
 * **Details**
 *
 * Holds exactly when {@link Order} compares the two as 0, and gives the same
 * answer as `Equal.equals` on two geopoints. `-0` counts as `0`. It compares
 * the numbers, not the places they name, the same as Firestore (see
 * {@link GeoPoint}).
 *
 * @example Dropping repeated geopoints
 * ```ts
 * import { Array } from "effect";
 * import { GeoPoint } from "@visiolab/effect-firebase/firestore";
 *
 * const unique = Array.dedupeWith(
 *   [
 *     GeoPoint.makeUnsafe(52.52, 13.405),
 *     GeoPoint.makeUnsafe(52.52, 13.405),
 *     GeoPoint.makeUnsafe(0, 180),
 *   ],
 *   GeoPoint.Equivalence,
 * ); // two geopoints
 * ```
 *
 * @see {@link Order} for sorting geopoints by latitude, then longitude
 *
 * @stability unstable
 * @category instances
 * @since 0.4.0
 */
export const Equivalence: equivalence.Equivalence<GeoPoint> = geoPoint.Equivalence;

/**
 * Orders geopoints by latitude, then by longitude.
 *
 * **When to use**
 *
 * Use to sort geopoints in memory the way `orderBy` sorts them on the server.
 *
 * **Details**
 *
 * This is the Firestore Order of geopoints, not a geographic one: it says
 * nothing about distance or direction. A point further south sorts first
 * whatever its longitude, and longitude only breaks a tie in latitude. Pairs
 * naming one place are still different values (see {@link GeoPoint}). It
 * compares two geopoints as 0 exactly when {@link Equivalence} holds.
 *
 * @example Sorting geopoints
 * ```ts
 * import { Array } from "effect";
 * import { GeoPoint } from "@visiolab/effect-firebase/firestore";
 *
 * const sorted = Array.sort(
 *   [GeoPoint.makeUnsafe(10, -170), GeoPoint.makeUnsafe(-10, 170)],
 *   GeoPoint.Order,
 * ); // latitude -10 first
 * ```
 *
 * @see {@link Equivalence} for checking whether two geopoints are the same value
 *
 * @stability unstable
 * @category ordering
 * @since 0.4.0
 */
export const Order: order.Order<GeoPoint> = geoPoint.Order;

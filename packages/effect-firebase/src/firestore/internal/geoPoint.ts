import {
  Equal,
  type Equivalence as equivalence,
  Hash,
  Inspectable,
  Option,
  Order as order,
  Pipeable,
  Predicate,
} from "effect";
import type * as GeoPoint from "../GeoPoint.ts";

/** @internal */
export const TypeId = "~@visiolab/effect-firebase/firestore/GeoPoint";

/** @internal */
export const latitudeRange = { minimum: -90, maximum: 90 } as const;

/** @internal */
export const longitudeRange = { minimum: -180, maximum: 180 } as const;

/** Kept apart from the guards below, which narrow a `number` to `never`. */
const inLatitudeRange = (n: number): boolean =>
  Number.isFinite(n) && n >= latitudeRange.minimum && n <= latitudeRange.maximum;

const inLongitudeRange = (n: number): boolean =>
  Number.isFinite(n) && n >= longitudeRange.minimum && n <= longitudeRange.maximum;

/** @internal */
export const isGeoPoint = (u: unknown): u is GeoPoint.GeoPoint =>
  Predicate.hasProperty(u, TypeId) &&
  u[TypeId] === TypeId &&
  Predicate.hasProperty(u, "latitude") &&
  Predicate.hasProperty(u, "longitude") &&
  Predicate.isNumber(u.latitude) &&
  Predicate.isNumber(u.longitude) &&
  inLatitudeRange(u.latitude) &&
  inLongitudeRange(u.longitude);

/**
 * The same latitude and longitude. `===` counts `-0` as `0`, which
 * `Hash.number` hashes alike.
 *
 * @internal
 */
export const Equivalence: equivalence.Equivalence<GeoPoint.GeoPoint> = (self, that) =>
  self.latitude === that.latitude && self.longitude === that.longitude;

/**
 * Firestore Order: latitude, then longitude.
 *
 * @internal
 */
export const Order: order.Order<GeoPoint.GeoPoint> = order.make((self, that) =>
  self.latitude === that.latitude
    ? order.Number(self.longitude, that.longitude)
    : order.Number(self.latitude, that.latitude),
);

const Proto: Omit<GeoPoint.GeoPoint, "latitude" | "longitude"> = {
  ...Inspectable.BaseProto,
  [TypeId]: TypeId,
  pipe() {
    return Pipeable.pipeArguments(this, arguments);
  },
  toJSON(this: GeoPoint.GeoPoint) {
    return { _id: "GeoPoint", latitude: this.latitude, longitude: this.longitude };
  },
  toString(this: GeoPoint.GeoPoint) {
    return `GeoPoint(${this.latitude}, ${this.longitude})`;
  },
  [Equal.symbol](this: GeoPoint.GeoPoint, that: unknown): boolean {
    return isGeoPoint(that) && Equivalence(this, that);
  },
  [Hash.symbol](this: GeoPoint.GeoPoint): number {
    return Hash.combine(Hash.number(this.latitude), Hash.number(this.longitude));
  },
};

/**
 * Builds the value without checking the coordinates, for ones already checked.
 *
 * @internal
 */
export const makeUnchecked = (latitude: number, longitude: number): GeoPoint.GeoPoint =>
  Object.assign(Object.create(Proto) as typeof Proto, { latitude, longitude });

/** @internal */
export const makeUnsafe = (latitude: number, longitude: number): GeoPoint.GeoPoint => {
  if (!inLatitudeRange(latitude)) {
    throw new Error(
      `Invalid Firestore geopoint: latitude must be a number between -90 and 90, got ${latitude}`,
    );
  }
  if (!inLongitudeRange(longitude)) {
    throw new Error(
      `Invalid Firestore geopoint: longitude must be a number between -180 and 180, got ${longitude}`,
    );
  }
  return makeUnchecked(latitude, longitude);
};

/** @internal */
export const make = (latitude: number, longitude: number): Option.Option<GeoPoint.GeoPoint> =>
  inLatitudeRange(latitude) && inLongitudeRange(longitude)
    ? Option.some(makeUnchecked(latitude, longitude))
    : Option.none();

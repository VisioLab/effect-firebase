import { Array, Inspectable, Option, pipe, Predicate, Result, String } from "effect";
import type * as Collection from "../Collection.ts";
import type * as CollectionGroup from "../CollectionGroup.ts";
import { UndefinedCollectionError } from "./firestoreError.ts";
import * as collection from "./collection.ts";
import * as documentReference from "./documentReference.ts";

/** @internal */
export const TypeId = "~@visiolab/effect-firebase/firestore/CollectionGroup";

/** @internal */
export const isCollectionGroup = (u: unknown): u is CollectionGroup.Any =>
  Predicate.hasProperty(u, TypeId);

const memberPattern = (member: Collection.Any): string =>
  pipe(collection.pattern(member), String.slice(0, -"/{id}".length));

const CollectionGroupProto = {
  ...Inspectable.BaseProto,
  [TypeId]: TypeId,
  toJSON(this: CollectionGroup.Any) {
    return { _id: "CollectionGroup", members: Array.map(this.members, memberPattern) };
  },
};

const validate = (members: ReadonlyArray<Collection.Any>): void => {
  const reject = (reason: string): never => {
    throw new Error(`Invalid collection group: ${reason}`);
  };
  if (!Array.isReadonlyArrayNonEmpty(members))
    return reject("it must hold at least one collection");
  const [first] = members;
  const seen = new Set<string>();
  for (const member of members) {
    if (member.segment !== first.segment) {
      reject(
        `"${memberPattern(first)}" and "${memberPattern(member)}" do not share their collection id`,
      );
    }
    const pattern = memberPattern(member);
    if (seen.has(pattern)) reject(`it has more than one member at "${pattern}"`);
    seen.add(pattern);
  }
};

/** @internal */
export const make = <const Members extends Array.NonEmptyReadonlyArray<Collection.Any>>(
  ...valid: CollectionGroup.Valid<Members>
): CollectionGroup.CollectionGroup<Members[number]> => {
  const members = valid as ReadonlyArray<unknown> as Members;
  validate(members);
  return Object.assign(Object.create(CollectionGroupProto) as typeof CollectionGroupProto, {
    members,
    id: Array.headNonEmpty(members).segment,
  }) as CollectionGroup.CollectionGroup<Members[number]>;
};

/** @internal */
export const documentAt = <G extends CollectionGroup.Any>(
  group: G,
  path: string,
): Result.Result<CollectionGroup.DocumentReference<G>, UndefinedCollectionError> => {
  for (const member of group.members) {
    const ref = documentReference.fromPath(member, path);
    if (Option.isSome(ref))
      return Result.succeed(ref.value as CollectionGroup.DocumentReference<G>);
  }
  return Result.fail(new UndefinedCollectionError({ path, collectionId: group.id }));
};

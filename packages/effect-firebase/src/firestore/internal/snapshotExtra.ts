import { Inspectable, Record as Record_ } from "effect";

const ExtraKey = "~@visiolab/effect-firebase/firestore/SnapshotExtra";

/** @internal */
export interface WithExtra {
  readonly [ExtraKey]?: object;
}

/** @internal */
export const attach = <A extends object>(self: A, extra: object | undefined): A => {
  if (extra === undefined) {
    return self;
  }
  Object.defineProperty(self, ExtraKey, { value: extra });
  return Object.assign(self, extra);
};

/** @internal */
export const extraToJson = (self: WithExtra): Record<string, unknown> => {
  const extra = self[ExtraKey];
  if (extra === undefined) {
    return {};
  }
  return Record_.map(extra, (value) => Inspectable.toJson(value));
};

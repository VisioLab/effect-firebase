/** @internal */
import { Context } from "effect";

/** @internal */
export const TypeId = "~@visiolab/effect-firebase/functions/FirebaseFunction";

/** @internal */
export const NoGroupTypeId = "~@visiolab/effect-firebase/functions/FirebaseFunction/NoGroup";

/** @internal */
export const HandlerTypeId = "~@visiolab/effect-firebase/functions/FirebaseFunction/Handler";

/** @internal */
export interface Fields {
  readonly kind: string;
  readonly name: string;
}

/** @internal */
export interface Group {
  readonly identifier: string;
}

/** @internal */
export const handlerKey = <S>(group: string | undefined, name: string) =>
  Context.Service<never, S>(
    group === undefined
      ? `@visiolab/effect-firebase/functions/Handler/${name}`
      : `@visiolab/effect-firebase/functions/Handler/${group}/${name}`,
  );

/** @internal */
export const deployedName = (group: Group | undefined, fn: Fields): string =>
  group === undefined ? fn.name : `${group.identifier}-${fn.name}`;

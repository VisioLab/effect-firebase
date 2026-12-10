/** @internal */
import { Array, Context, type Effect, type Schema, type Types } from "effect";

/** @internal */
export const TypeId = "~@visiolab/effect-firebase/functions/CallableMiddleware";

/** @internal */
export interface Key extends Context.Key<never, Implementation> {
  readonly [TypeId]: typeof TypeId;
  readonly error: ReadonlySet<Schema.Top>;
}

/** @internal */
export type Implementation = <E>(
  effect: Effect.Effect<unknown, E>,
  options: { readonly callable: unknown },
) => Effect.Effect<unknown, E | Types.unhandled>;

/** @internal */
export type Attached<X> = X extends { readonly "~Middleware": infer M } ? M : never;

/** @internal */
export type AttachedServices<X> = X extends { readonly "~MiddlewareServices": infer R } ? R : never;

/** @internal */
export const Service = <S>(
  id: string,
  options?: { readonly error?: Schema.Top | ReadonlyArray<Schema.Top> | undefined },
): S => {
  class Service extends Context.Service<Service, Implementation>()(id) {}
  const error = options?.error;
  return Object.assign(Service, {
    [TypeId]: TypeId,
    error: new Set(error === undefined ? [] : Array.ensure(error)),
  }) as unknown as S;
};

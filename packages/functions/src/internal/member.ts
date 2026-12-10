/** @internal */
import type { Effect } from "effect";
import type { FirebaseFunction, FunctionGroup } from "@visiolab/effect-firebase/functions";

/** @internal */
export const call = <A>(
  group: FunctionGroup.Any | undefined,
  fn: FirebaseFunction.Any,
  api: (...args: ReadonlyArray<never>) => A,
): A => (group === undefined ? api(fn as never) : api(group as never, fn.name as never));

/** @internal */
export const serve = <S, R>(
  group: FunctionGroup.Any | undefined,
  fn: FirebaseFunction.Any,
  api: (...args: ReadonlyArray<never>) => Effect.Effect<S, never, unknown>,
): Effect.Effect<S, never, R> =>
  // @effect-diagnostics-next-line anyUnknownInErrorContext:off unsafeEffectTypeAssertion:off
  call(group, fn, api) as Effect.Effect<S, never, R>;

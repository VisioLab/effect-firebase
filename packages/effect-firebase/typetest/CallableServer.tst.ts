import { Callable, CallableServer } from "@visiolab/effect-firebase/functions";
import { Effect, Schema } from "effect";
import type { Rpc } from "effect/rpc";
import { describe, expect, test } from "tstyche";

const GetUser = Callable.make("users-get", {
  payload: { id: Schema.String },
  success: Schema.String,
});

const DeleteUser = Callable.make("users-delete", { payload: { id: Schema.String } });

describe("CallableServer.toHttpEffect", () => {
  test("requires only the handler of the Callable it serves", () => {
    const GetUserLive = Callable.toLayer(GetUser, ({ id }) => Effect.succeed(id));
    const served = CallableServer.toHttpEffect(GetUser).pipe(
      Effect.provide(GetUserLive),
      Effect.scoped,
    );
    expect<Effect.Services<typeof served>>().type.toBe<never>();
  });

  test("still requires the handler of the Callable it serves", () => {
    const DeleteUserLive = Callable.toLayer(DeleteUser, () => Effect.void);
    const served = CallableServer.toHttpEffect(GetUser).pipe(
      Effect.provide(DeleteUserLive),
      Effect.scoped,
    );
    expect<Effect.Services<typeof served>>().type.toBe<Rpc.Handler<"users-get">>();
  });
});

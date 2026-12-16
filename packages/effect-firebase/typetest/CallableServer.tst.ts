import { CallableServer } from "@visiolab/effect-firebase/functions";
import { Effect, Schema } from "effect";
import { Rpc, RpcGroup } from "effect/rpc";
import { describe, expect, test } from "tstyche";

const Users = RpcGroup.make(
  Rpc.make("get", { payload: { id: Schema.String }, success: Schema.String }),
  Rpc.make("delete", { payload: { id: Schema.String } }),
).prefix("users-");

describe("CallableServer.toHttpEffect", () => {
  test("a tag not in the group fails to compile", () => {
    // @ts-expect-error not assignable
    void CallableServer.toHttpEffect(Users, "users-create");
  });

  test("a tag without the group's prefix fails to compile", () => {
    // @ts-expect-error not assignable
    void CallableServer.toHttpEffect(Users, "get");
  });

  test("requires only the handler of the Callable it serves", () => {
    const GetLive = Users.toLayerHandler("users-get", ({ id }) => Effect.succeed(id));
    const served = CallableServer.toHttpEffect(Users, "users-get").pipe(
      Effect.provide(GetLive),
      Effect.scoped,
    );
    expect<Effect.Services<typeof served>>().type.toBe<never>();
  });

  test("still requires the handler of the Callable it serves", () => {
    const DeleteLive = Users.toLayerHandler("users-delete", () => Effect.void);
    const served = CallableServer.toHttpEffect(Users, "users-get").pipe(
      Effect.provide(DeleteLive),
      Effect.scoped,
    );
    expect<Effect.Services<typeof served>>().type.toBe<Rpc.Handler<"users-get">>();
  });
});

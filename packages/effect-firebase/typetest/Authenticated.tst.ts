import { Authenticated, CallableClient, IdToken } from "@visiolab/effect-firebase/functions";
import { Effect, Layer, Schema } from "effect";
import { FetchHttpClient } from "effect/http";
import { Rpc, RpcClient, RpcGroup } from "effect/rpc";
import { describe, expect, test } from "tstyche";

const Users = RpcGroup.make(Rpc.make("whoAmI", { success: Schema.String }))
  .prefix("users-")
  .middleware(Authenticated.Authenticated);

const ProtocolLive = CallableClient.layer({ projectId: "demo", region: "europe-west1" }).pipe(
  Layer.provide(FetchHttpClient.layer),
);

describe("Authenticated", () => {
  test("RpcClient.make doesn't compile without Authenticated.layerClient", () => {
    const client = RpcClient.make(Users).pipe(Effect.provide(ProtocolLive), Effect.scoped);
    // @ts-expect-error ForClient
    void Effect.runPromise(client); // oxlint-disable-line effecttsgo/missing-effect-context
  });

  test("RpcClient.make compiles with Authenticated.layerClient", () => {
    const client = RpcClient.make(Users).pipe(
      Effect.provide(
        Layer.merge(
          ProtocolLive,
          Authenticated.layerClient.pipe(
            Layer.provide(IdToken.layerEmulator({ projectId: "demo", uid: "ada" })),
          ),
        ),
      ),
      Effect.scoped,
    );
    expect<Effect.Services<typeof client>>().type.toBe<never>();
  });
});

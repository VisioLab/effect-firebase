/** @internal */
import { Effect, Schema, Scope } from "effect";
import { HttpEffect, HttpServerRequest, HttpServerResponse } from "effect/http";
import { Rpc, RpcGroup, RpcMessage, RpcSerialization, RpcServer } from "effect/rpc";
import * as Protocol from "./callableProtocol.ts";

type Served<Rpcs extends Rpc.Any, Tag extends Rpcs["_tag"]> = Extract<Rpcs, { readonly _tag: Tag }>;

/** @internal */
export const toHttpEffect: <Rpcs extends Rpc.Any, const Tag extends Rpcs["_tag"]>(
  group: RpcGroup.RpcGroup<Rpcs>,
  tag: Tag,
) => Effect.Effect<
  Effect.Effect<
    HttpServerResponse.HttpServerResponse,
    never,
    Scope.Scope | HttpServerRequest.HttpServerRequest
  >,
  never,
  | Scope.Scope
  | Rpc.ToHandler<Served<Rpcs, Tag>>
  | Rpc.Middleware<Served<Rpcs, Tag>>
  | Rpc.ServicesServer<Served<Rpcs, Tag>>
> = Effect.fnUntraced(function* <Rpcs extends Rpc.Any, const Tag extends Rpcs["_tag"]>(
  group: RpcGroup.RpcGroup<Rpcs>,
  tag: Tag,
) {
  const rpc = group.requests.get(tag) as unknown as Rpc.AnyWithProps;
  const served = RpcGroup.make(rpc) as unknown as RpcGroup.RpcGroup<Served<Rpcs, Tag>>;
  const services = yield* Effect.context<Rpc.ServicesServer<Served<Rpcs, Tag>>>();
  const decode = Schema.decodeUnknownEffect(Protocol.codecFor(rpc.payloadSchema));
  const decodePayload = (data: unknown) =>
    Effect.provideContext(
      // @effect-diagnostics-next-line anyUnknownInErrorContext:off unsafeEffectTypeAssertion:off
      decode(data) as Effect.Effect<
        unknown,
        Schema.SchemaError,
        Rpc.ServicesServer<Served<Rpcs, Tag>>
      >,
      services,
    );
  const { httpEffect, protocol } = yield* RpcServer.makeProtocolWithHttpEffect().pipe(
    Effect.provideService(RpcSerialization.RpcSerialization, Protocol.serialization),
  );

  const statuses = new Map<number, number>();
  const respond = (clientId: number, status: number, body: Protocol.ResponseBody) => {
    statuses.set(clientId, status);
    return protocol.send(clientId, body as unknown as RpcMessage.FromServerEncoded);
  };
  const reject = (clientId: number) =>
    respond(clientId, 400, Protocol.errorBody("invalid-argument", "The Payload didn't decode"));
  const internal = (clientId: number) =>
    respond(clientId, 500, Protocol.errorBody("internal", "INTERNAL"));

  const callableProtocol = RpcServer.Protocol.of({
    ...protocol,
    run: (write) =>
      protocol.run((clientId, message) =>
        Effect.withFiber((fiber) => {
          if (message._tag !== "Request") return write(clientId, message);
          HttpEffect.appendPreResponseHandlerUnsafe(fiber.context, (_, response) =>
            Effect.sync(() => {
              const status = statuses.get(clientId) ?? 500;
              statuses.delete(clientId);
              return HttpServerResponse.setStatus(response, status);
            }),
          );
          const body = message.payload;
          if (!Protocol.hasData(body)) return reject(clientId);
          return decodePayload(body.data).pipe(
            Effect.matchEffect({
              onFailure: () => reject(clientId),
              onSuccess: () => write(clientId, { ...message, tag, payload: body.data }),
            }),
          );
        }),
      ),
    send: (clientId, response) => {
      if (response._tag === "Exit" && response.exit._tag === "Success") {
        return respond(clientId, 200, { result: response.exit.value });
      }
      return response._tag === "Exit" || response._tag === "Defect"
        ? internal(clientId)
        : Effect.void;
    },
  });

  yield* RpcServer.make(served, {
    spanPrefix: "CallableFunction",
    spanAttributes: { "rpc.system": "firebase_callable" },
    disableFatalDefects: true,
  }).pipe(Effect.provideService(RpcServer.Protocol, callableProtocol), Effect.forkScoped);

  // @effect-diagnostics-next-line returnEffectInGen:off
  return httpEffect;
});

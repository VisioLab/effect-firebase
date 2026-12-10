/** @internal */
import { Array, Context, Data, Effect, Layer, Pipeable, pipe, Schema, type Types } from "effect";
import { HttpServerRequest } from "effect/http";
import * as CallableError from "../CallableError.ts";
import type * as CallableRequest from "../CallableRequest.ts";
import type * as CallableMiddleware from "./callableMiddleware.ts";
import * as callableRequest from "./callableRequest.ts";
import * as FirebaseFunction from "./firebaseFunction.ts";

/** @internal */
export const TypeId = "~@visiolab/effect-firebase/functions/Callable";

/** @internal */
export const kind = "Callable";

/** @internal */
export interface Fields extends FirebaseFunction.Fields {
  readonly kind: typeof kind;
  readonly name: string;
  readonly payload: Schema.Top;
  readonly success: Schema.Top;
  readonly error: ReadonlySet<Schema.Top>;
  readonly middlewares: ReadonlySet<CallableMiddleware.Key>;
}

const Proto = {
  [TypeId]: TypeId,
  middleware(this: Fields, middleware: CallableMiddleware.Key) {
    return make({
      kind,
      name: this.name,
      payload: this.payload,
      success: this.success,
      error: this.error,
      middlewares: new Set(Array.append(this.middlewares, middleware)),
    });
  },
  pipe() {
    return Pipeable.pipeArguments(this, arguments);
  },
};

/** @internal */
export const make = (fields: Fields): Fields =>
  Object.assign(Object.create(Proto) as typeof Proto, fields);

/** @internal */
export type HandlerService = (payload: unknown) => Effect.Effect<unknown, Types.unhandled>;

/** @internal */
export type HandlerInput = HandlerService | Effect.Effect<HandlerService>;

/** @internal */
export const handlerKey = (group: string | undefined, name: string) =>
  FirebaseFunction.handlerKey<HandlerService>(group, name);
/** @internal */
export const toLayer = (group: string | undefined, name: string, handler: HandlerInput) =>
  Layer.effect(
    handlerKey(group, name),
    Effect.gen(function* () {
      const run = Effect.isEffect(handler) ? yield* handler : handler;
      const built = yield* Effect.context<never>();
      return (payload: unknown) =>
        Effect.updateContext(run(payload), (call: Context.Context<never>) =>
          Context.merge(built, call),
        );
    }),
  );

const codec = (schema: Schema.Top) => Schema.toCodecJson(schema as Schema.Codec<unknown>);

/** @internal */
export const getErrorCode = (schema: Schema.Top): CallableError.ErrorCode =>
  Schema.resolveAnnotations(schema)?.callableErrorCode ?? "internal";

/** @internal */
export const deployedName: (group: FirebaseFunction.Group | undefined, callable: Fields) => string =
  FirebaseFunction.deployedName;

/** @internal */
export const spanAttributes = (
  group: FirebaseFunction.Group | undefined,
  callable: Fields,
): Readonly<Record<string, string>> => ({
  "rpc.system": "firebase_callable",
  "rpc.method": callable.name,
  ...(group === undefined ? {} : { "rpc.service": group.identifier }),
  "faas.name": deployedName(group, callable),
});

/** @internal */
export const errorSchemas = (callable: Fields): ReadonlyArray<Schema.Top> =>
  pipe(
    Array.fromIterable(callable.middlewares),
    Array.flatMap((middleware) => Array.fromIterable(middleware.error)),
    Array.prependAll(callable.error),
  );

const encodeFailure = (schemas: ReadonlyArray<Schema.Top>, error: unknown) =>
  Effect.gen(function* () {
    for (const schema of schemas) {
      if (!Schema.is(schema as Schema.Codec<unknown>)(error)) continue;
      const code = getErrorCode(schema);
      const details = yield* Effect.orDie(Schema.encodeUnknownEffect(codec(schema))(error));
      const fields = error as { readonly message?: unknown; readonly _tag?: unknown };
      const message =
        typeof fields.message === "string" && fields.message !== ""
          ? fields.message
          : typeof fields._tag === "string"
            ? fields._tag
            : code;
      return new CallableError.ResponseError({ code, message, details });
    }
    return yield* Effect.die(error);
  });

class PayloadDecodeError extends Data.TaggedError("PayloadDecodeError")<{
  readonly cause: Schema.SchemaError;
}> {}

/** @internal */
export const chain = (group: FirebaseFunction.Group | undefined, callable: Fields) =>
  Effect.gen(function* () {
    const handler = yield* Effect.service(handlerKey(group?.identifier, callable.name));
    const context = yield* Effect.context<never>();
    const implementations = pipe(
      Array.fromIterable(callable.middlewares),
      Array.map((key) => Context.getUnsafe(context, key)),
    );
    const decode = Schema.decodeUnknownEffect(codec(callable.payload));
    return (
      request: CallableRequest.CallableRequest,
    ): Effect.Effect<unknown, PayloadDecodeError | Types.unhandled> => {
      let effect: Effect.Effect<unknown, PayloadDecodeError | Types.unhandled> = decode(
        request.data,
      ).pipe(
        Effect.mapError((cause) => new PayloadDecodeError({ cause })),
        Effect.flatMap(handler),
      );
      for (const implementation of implementations) {
        effect = implementation(effect, { callable });
      }
      return effect.pipe(
        Effect.provideService(callableRequest.CallableRequest, request),
        Effect.updateContext((call: Context.Context<never>) => Context.merge(context, call)),
      );
    };
  });

/** @internal */
export const serve = (group: FirebaseFunction.Group | undefined, callable: Fields) =>
  Effect.map(chain(group, callable), (run) => {
    const encode = Schema.encodeUnknownEffect(codec(callable.success));
    const schemas = errorSchemas(callable);
    const fail = (reason: CallableError.ResponseError) =>
      new CallableError.CallableError({
        callable: deployedName(group, callable),
        reason,
      });
    return (request: CallableRequest.CallableRequest) =>
      run(request).pipe(
        Effect.catch((error) =>
          error instanceof PayloadDecodeError
            ? Effect.logDebug("The Payload of a Callable didn't decode", error.cause).pipe(
                Effect.andThen(
                  Effect.fail(
                    fail(
                      new CallableError.ResponseError({
                        code: "invalid-argument",
                        message: "The Payload didn't decode",
                        details: undefined,
                      }),
                    ),
                  ),
                ),
              )
            : Effect.flatMap(encodeFailure(schemas, error), (reason) => Effect.fail(fail(reason))),
        ),
        Effect.flatMap((value) => Effect.orDie(encode(value))),
      );
  });

const syntheticRequest = (name: string, data: unknown) =>
  HttpServerRequest.fromWeb(
    new Request(`http://localhost/${name}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(data),
    }),
  );

/** @internal */
export const handler = (group: FirebaseFunction.Group | undefined, callable: Fields) =>
  Effect.map(chain(group, callable), (run) => {
    const encode = Schema.encodeUnknownEffect(codec(callable.payload));
    const name = deployedName(group, callable);
    return (payload: unknown, input: CallableRequest.Input) =>
      encode(payload).pipe(
        Effect.orDie,
        Effect.flatMap((data) =>
          run({
            auth:
              input.auth === undefined
                ? undefined
                : {
                    uid: input.auth.uid,
                    token: input.auth.token,
                    rawToken: input.auth.rawToken ?? "",
                  },
            app: input.app,
            instanceIdToken: input.instanceIdToken,
            data,
            rawRequest: input.rawRequest ?? syntheticRequest(name, data),
          }),
        ),
        Effect.catchTag("PayloadDecodeError", (error) => Effect.die(error.cause)),
      );
  });

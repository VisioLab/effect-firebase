/** @internal */
import { type Cause, Context, Effect, Exit, Layer, Logger, Scope } from "effect";
import * as CloudLogging from "../logger/CloudLogging.ts";
import { DeferredTracer, externalParent } from "./serverSpan.ts";

const memoMap = Layer.makeMemoMapUnsafe();
const scope = Scope.makeUnsafe();

const lazyContext = <R, E>(live: Layer.Layer<R, E>) => {
  let pending: Promise<Exit.Exit<Context.Context<R>, E>> | undefined;
  return Effect.flatMap(Effect.context<never>(), (caller) => {
    pending ??= Effect.runPromiseExit(
      Layer.buildWithMemoMap(live, memoMap, scope).pipe(Effect.provideContext(caller)),
    ).then((exit) => {
      if (Exit.isFailure(exit)) pending = undefined;
      return exit;
    });
    const attempt = pending;
    return Effect.flatten(Effect.promise(() => attempt));
  });
};

/** @internal */
export interface Options {
  readonly span: string;
  readonly attributes: Readonly<Record<string, unknown>>;
  readonly onBuildFailure: (cause: Cause.Cause<unknown>) => Effect.Effect<void>;
}

/** @internal */
export const make = <R, E>(live: Layer.Layer<R, E>, options: Options) => {
  const context = lazyContext(live);
  const spanOptions = { kind: "server", attributes: options.attributes } as const;
  return <A, EB>(
    body: Effect.Effect<A, EB, R>,
    signal?: AbortSignal,
  ): Promise<Exit.Exit<A, E | EB>> => {
    const parent = externalParent();
    const deferred = new DeferredTracer();
    return Effect.runPromiseExit(
      Effect.gen(function* () {
        const services = yield* context.pipe(
          Effect.onError(() => Effect.sync(() => deferred.attach(Context.empty()))),
          Effect.onError((cause) => options.onBuildFailure(cause)),
        );
        deferred.attach(services);
        return yield* Effect.provideContext(body, services);
      }).pipe(
        Effect.withSpan(options.span, { ...spanOptions, parent }),
        Effect.updateService(Logger.CurrentLoggers, (loggers) => deferred.holdLogs(loggers)),
        Effect.provide(CloudLogging.layer),
        Effect.withTracer(deferred.tracer),
      ),
      signal === undefined ? undefined : { signal },
    );
  };
};

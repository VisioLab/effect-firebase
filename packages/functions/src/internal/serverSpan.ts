/** @internal */
import {
  Array as Array_,
  Context,
  Logger,
  Option,
  String,
  Tracer,
  pipe,
  type Exit,
  type Fiber,
} from "effect";
import { traceContext } from "firebase-functions/v2";

/** @internal */
export const externalParent = (): Tracer.ExternalSpan | undefined => {
  const store = traceContext.getStore();
  if (store === undefined) return undefined;
  return Tracer.externalSpan({
    traceId: store.traceId,
    spanId: pipe(store.parentId, String.padStart(16, "0")),
    sampled: store.sample,
  });
};

type SpanOptions = Parameters<Tracer.Tracer["span"]>[0];

class DeferredSpan implements Tracer.Span {
  readonly _tag = "Span";
  readonly name: string;
  readonly parent: Option.Option<Tracer.AnySpan>;
  readonly annotations: Context.Context<never>;
  readonly kind: Tracer.SpanKind;
  readonly sampled: boolean;
  readonly options: SpanOptions;
  real: Tracer.Span | undefined;
  private readonly calls: Array<(span: Tracer.Span) => void> = [];
  private readonly pendingAttributes = new Map<string, unknown>();
  private readonly pendingLinks: Array<Tracer.SpanLink>;
  private pendingStatus: Tracer.SpanStatus;
  private provisional: { traceId: string; spanId: string } | undefined;

  constructor(options: SpanOptions) {
    this.options = options;
    this.name = options.name;
    this.parent = options.parent;
    this.annotations = options.annotations;
    this.kind = options.kind;
    this.sampled = options.sampled;
    this.pendingLinks = Array_.copy(options.links);
    this.pendingStatus = { _tag: "Started", startTime: options.startTime };
  }

  private get ids() {
    if (this.provisional === undefined) {
      const native = new Tracer.NativeSpan({ ...this.options, links: [] });
      this.provisional = { traceId: native.traceId, spanId: native.spanId };
    }
    return this.provisional;
  }

  get traceId() {
    return this.real?.traceId ?? this.ids.traceId;
  }

  get spanId() {
    return this.real?.spanId ?? this.ids.spanId;
  }

  get status() {
    return this.real?.status ?? this.pendingStatus;
  }

  get attributes() {
    return this.real?.attributes ?? this.pendingAttributes;
  }

  get links() {
    return this.real?.links ?? this.pendingLinks;
  }

  end(endTime: bigint, exit: Exit.Exit<unknown, unknown>) {
    if (this.real !== undefined) return this.real.end(endTime, exit);
    if (this.pendingStatus._tag === "Ended") return;
    this.pendingStatus = { _tag: "Ended", startTime: this.pendingStatus.startTime, endTime, exit };
  }

  attribute(key: string, value: unknown) {
    if (this.real !== undefined) return this.real.attribute(key, value);
    this.pendingAttributes.set(key, value);
  }

  event(name: string, startTime: bigint, attributes?: Record<string, unknown>) {
    if (this.real !== undefined) return this.real.event(name, startTime, attributes);
    this.calls.push((span) => span.event(name, startTime, attributes));
  }

  addLinks(links: ReadonlyArray<Tracer.SpanLink>) {
    if (this.real !== undefined) return this.real.addLinks(links);
    this.calls.push((span) => span.addLinks(links));
  }

  attach(tracer: Tracer.Tracer) {
    const parent = Option.map(this.parent, (parent) =>
      parent instanceof DeferredSpan ? (parent.real ?? parent) : parent,
    );
    const real = tracer.span({ ...this.options, parent, links: this.pendingLinks });
    for (const [key, value] of this.pendingAttributes) real.attribute(key, value);
    for (const call of this.calls) call(real);
    if (this.pendingStatus._tag === "Ended") {
      real.end(this.pendingStatus.endTime, this.pendingStatus.exit);
    }
    this.real = real;
  }
}

/** @internal */
export class DeferredTracer {
  private readonly deferred: Array<DeferredSpan> = [];
  private readonly held: Array<() => void> = [];
  private real: Tracer.Tracer | undefined;

  holdLogs(
    loggers: ReadonlySet<Logger.Logger<unknown, any>>,
  ): ReadonlySet<Logger.Logger<unknown, any>> {
    return new Set(
      pipe(
        loggers,
        Array_.fromIterable,
        Array_.map((logger) =>
          logger === Logger.tracerLogger
            ? logger
            : Logger.make<unknown, unknown>((options) => {
                if (this.real !== undefined) {
                  const output: unknown = logger.log(options);
                  return output;
                }
                const held = { ...options, fiber: snapshot(options.fiber) };
                this.held.push(() => {
                  logger.log(held);
                });
              }),
        ),
      ),
    );
  }

  readonly tracer: Tracer.Tracer = Tracer.make({
    span: (options) => {
      if (this.real !== undefined) return this.real.span(options);
      const span = new DeferredSpan(options);
      this.deferred.push(span);
      return span;
    },
  });

  attach(services: Context.Context<never>) {
    if (this.real !== undefined) return;
    this.real = Context.get(services, Tracer.Tracer);
    for (const span of this.deferred) span.attach(this.real);
    this.deferred.length = 0;
    for (const log of this.held) log();
    this.held.length = 0;
  }
}

const snapshot = <A, E>(fiber: Fiber.Fiber<A, E>): Fiber.Fiber<A, E> =>
  Object.create(fiber, {
    context: { value: fiber.context },
    cache: { value: fiber.cache },
  }) as Fiber.Fiber<A, E>;

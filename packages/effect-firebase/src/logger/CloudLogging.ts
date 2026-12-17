/**
 * A Logger that writes Effect logs as Cloud Logging structured entries, one
 * JSON line each, tied to the trace of the fiber's current span, on any host.
 *
 * @stability unstable
 * @since 0.4.0
 */
import {
  Array,
  Cause,
  Config,
  Console,
  Effect,
  Formatter,
  Inspectable,
  Layer,
  type LogLevel,
  Logger,
  Record as Record_,
  References,
  String,
  Tuple,
  pipe,
} from "effect";

const severities: Record<LogLevel.LogLevel, string> = {
  All: "DEFAULT",
  Trace: "DEBUG",
  Debug: "DEBUG",
  Info: "INFO",
  Warn: "WARNING",
  Error: "ERROR",
  Fatal: "CRITICAL",
  None: "DEFAULT",
};

/**
 * Options for the Cloud Logging logger.
 *
 * **Details**
 *
 * `projectId` is the Google Cloud project the traces belong to. Cloud Logging
 * links an entry to its trace only through `projects/<projectId>/traces/<id>`.
 *
 * @stability unstable
 * @category models
 * @since 0.4.0
 */
export interface Options {
  readonly projectId: string;
}

/**
 * Makes the Cloud Logging logger: writes each entry as one JSON line to
 * `console.error` for Error and Fatal and to `console.log` for everything else.
 *
 * **When to use**
 *
 * Use with `Logger.layer` to combine it with other loggers. To replace
 * Effect's default logger with it, use {@link layer} or {@link layerConfig}.
 *
 * **Details**
 *
 * Each entry is a JSON object with these fields:
 *
 * - `severity`: Trace and Debug are `DEBUG`, Info is `INFO`, Warn is
 *   `WARNING`, Error is `ERROR` and Fatal is `CRITICAL`.
 * - `message`: the first value logged. A non-empty Cause is appended as
 *   `Cause.pretty` output, with its stacks, so Error Reporting picks up
 *   defects.
 * - `args`: the other values logged, if any.
 * - `spans`: the log spans, as `{ label: milliseconds }`, if any.
 * - `logging.googleapis.com/trace` as `projects/<projectId>/traces/<traceId>`,
 *   `logging.googleapis.com/spanId` and `logging.googleapis.com/trace_sampled`:
 *   the trace of the fiber's current span. Left out when there is no span.
 * - Every log annotation, as a field of its own. `severity`, `message` and the
 *   `logging.googleapis.com/` fields win over an annotation of the same name.
 *
 * The trace comes from the fiber, so concurrent requests on one instance each
 * log under their own trace. Lines go to the `Console` service, which is the
 * global `console` unless you provide another.
 *
 * @example Logging to Cloud Logging and the default logger
 * ```ts
 * import { Effect, Logger } from "effect";
 * import { CloudLogging } from "@visiolab/effect-firebase/logger";
 *
 * const program = Effect.log("Order placed").pipe(
 *   Effect.provide(
 *     Logger.layer([CloudLogging.make({ projectId: "my-project" }), Logger.defaultLogger]),
 *   ),
 * );
 * ```
 *
 * @see {@link layer} for replacing Effect's default logger with it
 * @see {@link layerConfig} for reading the project id from `Config`
 *
 * @stability unstable
 * @category constructors
 * @since 0.4.0
 */
export const make = ({ projectId }: Options): Logger.Logger<unknown, void> =>
  Logger.make(({ cause, date, fiber, logLevel, message }) => {
    const values = Array.ensure(message);
    const [first, ...args] = values;
    let text =
      values.length === 0
        ? ""
        : typeof first === "string"
          ? first
          : Inspectable.toStringUnknown(first);
    if (cause.reasons.length > 0) {
      const pretty = Cause.pretty(cause);
      text = text === "" ? pretty : `${text}\n${pretty}`;
    }

    const entry: Record<string, unknown> = { ...fiber.getRef(References.CurrentLogAnnotations) };
    if (args.length > 0) entry["args"] = args;
    const logSpans = fiber.getRef(References.CurrentLogSpans);
    if (logSpans.length > 0) {
      const now = date.getTime();
      entry["spans"] = pipe(
        logSpans,
        Array.map(([label, start]) => Tuple.make(label, now - start)),
        Record_.fromEntries,
      );
    }
    for (const key of Record_.keys(entry)) {
      if (pipe(key, String.startsWith("logging.googleapis.com/"))) delete entry[key];
    }
    entry["severity"] = severities[logLevel];
    entry["message"] = text;
    const span = fiber.cache.span;
    if (span !== undefined) {
      entry["logging.googleapis.com/trace"] = `projects/${projectId}/traces/${span.traceId}`;
      entry["logging.googleapis.com/spanId"] = span.spanId;
      entry["logging.googleapis.com/trace_sampled"] = span.sampled;
    }

    const console = fiber.getRef(Console.Console);
    const line = Formatter.formatJson(entry);
    if (logLevel === "Error" || logLevel === "Fatal") console.error(line);
    else console.log(line);
  });

/**
 * Replaces the current loggers with the Cloud Logging logger from {@link make}
 * and Effect's `Logger.tracerLogger`, which records logs as span events.
 *
 * **When to use**
 *
 * Use when the project id is known where you compose your layers. To read it
 * from `GOOGLE_CLOUD_PROJECT`, use {@link layerConfig}.
 *
 * @example Logging from a scheduled job
 * ```ts
 * import { Effect } from "effect";
 * import { CloudLogging } from "@visiolab/effect-firebase/logger";
 *
 * const job = Effect.log("Cleaning up").pipe(
 *   Effect.withSpan("cleanup"),
 *   Effect.provide(CloudLogging.layer({ projectId: "my-project" })),
 * );
 * ```
 *
 * @see {@link layerConfig} for reading the project id from `Config`
 * @see {@link make} for the logger on its own
 * @see `CloudLogging.layer` in `@visiolab/effect-firebase-functions/logger` for the copy deployed Functions install, which reads the project id from `process.env`
 *
 * @stability unstable
 * @category layers
 * @since 0.4.0
 */
export const layer = (options: Options): Layer.Layer<never> =>
  Logger.layer([make(options), Logger.tracerLogger]);

/**
 * Like {@link layer}, with the project id read from `Config` as
 * `GOOGLE_CLOUD_PROJECT`.
 *
 * **When to use**
 *
 * Use when `GOOGLE_CLOUD_PROJECT` is set, or with a `ConfigProvider` of your
 * own. To pass the project id yourself, use {@link layer}.
 *
 * **Details**
 *
 * Fails with a `Config.ConfigError` when built if `GOOGLE_CLOUD_PROJECT` is
 * missing or empty, so logs are never written without their trace links.
 * Cloud Run doesn't set `GOOGLE_CLOUD_PROJECT`; set it on the service yourself,
 * for example with `gcloud run deploy --set-env-vars GOOGLE_CLOUD_PROJECT=<project>`.
 *
 * @example Logging on Cloud Run
 * ```ts
 * import { Effect } from "effect";
 * import { CloudLogging } from "@visiolab/effect-firebase/logger";
 *
 * const program = Effect.log("Started").pipe(Effect.provide(CloudLogging.layerConfig));
 * ```
 *
 * @see {@link layer} for passing the project id yourself
 * @see `CloudLogging.layer` in `@visiolab/effect-firebase-functions/logger` for the copy deployed Functions install, which reads the project id from `process.env`
 *
 * @stability unstable
 * @category layers
 * @since 0.4.0
 */
export const layerConfig: Layer.Layer<never, Config.ConfigError> = Layer.unwrap(
  Effect.map(Config.NonEmptyString("GOOGLE_CLOUD_PROJECT"), (projectId) => layer({ projectId })),
);

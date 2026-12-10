/** @internal */
import type { Layer } from "effect";
import type {
  Callable,
  DocumentTrigger,
  FirebaseFunction,
  FunctionGroup,
} from "@visiolab/effect-firebase/functions";
import * as callable from "./callable.ts";
import * as documentTrigger from "./documentTrigger.ts";

/** @internal */
export const deploy = <R, E>(
  group: FunctionGroup.Any | undefined,
  fn: FirebaseFunction.Any,
  live: Layer.Layer<R, E>,
  options: object | undefined,
): unknown => {
  switch (fn.kind) {
    case "Callable":
      return callable.deploy(group, fn as Callable.Any, live, options);
    case "DocumentTrigger":
      return documentTrigger.deploy(group, fn as DocumentTrigger.Any, live, options);
    default:
      throw new Error(`Functions can't deploy "${fn.name}": its kind "${fn.kind}" is unknown`);
  }
};

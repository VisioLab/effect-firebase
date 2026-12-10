import { fileURLToPath } from "node:url";

export const spansLog = fileURLToPath(new URL("../spans.log", import.meta.url));

export const serverLog = fileURLToPath(new URL("../server.log", import.meta.url));

export const consoleLog = fileURLToPath(new URL("../console.log", import.meta.url));

export const triggersLog = fileURLToPath(new URL("../triggers.log", import.meta.url));

export type TraceObservation = {
  action?: string;
  params?: readonly unknown[] | Record<string, unknown>;
  state: Record<string, unknown>;
};

export type TraceSink = (
  specName: string,
  observation: TraceObservation,
) => void;

let activeTraceSink: TraceSink | null = null;

/**
 * Installs a trace sink used exclusively by automated `everystate conform`
 * tests. Production leaves this unset so machine transitions allocate nothing.
 */
export function setMachineTraceSink(sink: TraceSink | null): void {
  activeTraceSink = sink;
}

export function emitMachineTrace(
  specName: string,
  observation: TraceObservation,
): void {
  if (activeTraceSink !== null) {
    activeTraceSink(specName, observation);
  }
}

export function assertNever(value: never, context: string): never {
  throw new Error(`Unhandled ${context} state: ${String(value)}`);
}

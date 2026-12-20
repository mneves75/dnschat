import { assertNever, emitMachineTrace } from "./types";

export const DNS_QUERY_SPEC = "DnsQueryLifecycle";
export const DNS_QUERY_RUNGS = ["native", "udp", "tcp"] as const;
export type DnsQueryRung = (typeof DNS_QUERY_RUNGS)[number] | "mock";

export type DnsQueryPhase =
  | "Idle"
  | "Running"
  | "Backoff"
  | "Succeeded"
  | "Failed"
  | "Cancelled";

export type DnsQueryLogStatus =
  | "none"
  | "pending"
  | "success"
  | "failure"
  | "cancelled";

export type DnsQueryState =
  | {
      phase: "Idle";
      attempt: 0;
      rungIdx: 0;
      appState: "active" | "background";
      queryToken: number;
      bgToken: number;
      elapsed: 0;
      openSockets: 0;
      logStatus: "none";
      staleSuccess: false;
    }
  | {
      phase: "Running";
      attempt: number;
      rungIdx: number;
      appState: "active" | "background";
      queryToken: number;
      bgToken: number;
      elapsed: number;
      openSockets: 0 | 1;
      logStatus: "pending";
      staleSuccess: boolean;
    }
  | {
      phase: "Backoff";
      attempt: number;
      rungIdx: number;
      appState: "active" | "background";
      queryToken: number;
      bgToken: number;
      elapsed: number;
      openSockets: 0;
      logStatus: "pending";
      staleSuccess: boolean;
    }
  | {
      phase: "Succeeded";
      attempt: number;
      rungIdx: number;
      appState: "active" | "background";
      queryToken: number;
      bgToken: number;
      elapsed: number;
      openSockets: 0;
      logStatus: "success";
      staleSuccess: boolean;
    }
  | {
      phase: "Failed";
      attempt: number;
      rungIdx: number;
      appState: "active" | "background";
      queryToken: number;
      bgToken: number;
      elapsed: number;
      openSockets: 0;
      logStatus: "failure";
      staleSuccess: boolean;
    }
  | {
      phase: "Cancelled";
      attempt: number;
      rungIdx: number;
      appState: "active" | "background";
      queryToken: number;
      bgToken: number;
      elapsed: number;
      openSockets: 0;
      logStatus: "cancelled";
      staleSuccess: boolean;
    };

export type DnsQueryEvent =
  | { type: "Start" }
  | { type: "RungSucceed" }
  | { type: "RungFail" }
  | { type: "RungBudgetExhausted" }
  | { type: "BackoffDone" }
  | { type: "AppBackground" }
  | { type: "AppForeground" };

export type DnsQueryLimits = {
  maxAttempts: number;
  maxBudgetUnits: number;
};

export function createInitialDnsQueryState(): DnsQueryState {
  return {
    phase: "Idle",
    attempt: 0,
    rungIdx: 0,
    appState: "active",
    queryToken: 0,
    bgToken: 0,
    elapsed: 0,
    openSockets: 0,
    logStatus: "none",
    staleSuccess: false,
  };
}

export function isQueryTokenActive(
  appState: "active" | "background",
  queryToken: number,
  bgToken: number,
): boolean {
  return appState === "active" && queryToken === bgToken;
}

export function classifyNativeQueryError(
  error: unknown,
  isBudgetError: (candidate: unknown) => boolean,
): "budget" | "timeout" | "network" | "permission" | "resolution" | "other" {
  if (isBudgetError(error)) {
    return "budget";
  }
  const message =
    error instanceof Error
      ? error.message.toLowerCase()
      : String(error ?? "").toLowerCase();
  if (message.includes("deadline") || message.includes("timeout")) {
    return "timeout";
  }
  if (message.includes("network")) {
    return "network";
  }
  if (message.includes("permission")) {
    return "permission";
  }
  if (message.includes("resolution") || message.includes("not found")) {
    return "resolution";
  }
  return "other";
}

export function transitionDnsQuery(
  state: DnsQueryState,
  event: DnsQueryEvent,
  limits: DnsQueryLimits,
): DnsQueryState {
  let next: DnsQueryState = state;

  switch (event.type) {
    case "Start": {
      if (state.phase === "Idle" && state.appState === "active") {
        next = {
          phase: "Running",
          attempt: 1,
          rungIdx: 1,
          appState: "active",
          queryToken: state.bgToken,
          bgToken: state.bgToken,
          elapsed: 0,
          openSockets: 1,
          logStatus: "pending",
          staleSuccess: false,
        };
      }
      break;
    }
    case "RungSucceed": {
      if (
        state.phase === "Running" &&
        isQueryTokenActive(state.appState, state.queryToken, state.bgToken) &&
        state.elapsed < limits.maxBudgetUnits
      ) {
        next = {
          ...state,
          phase: "Succeeded",
          openSockets: 0,
          logStatus: "success",
          staleSuccess: false,
        };
      }
      break;
    }
    case "RungFail": {
      if (
        state.phase === "Running" &&
        isQueryTokenActive(state.appState, state.queryToken, state.bgToken) &&
        state.elapsed < limits.maxBudgetUnits
      ) {
        const nextElapsed = state.elapsed + 1;
        if (state.rungIdx < DNS_QUERY_RUNGS.length) {
          next =
            nextElapsed >= limits.maxBudgetUnits
              ? {
                  ...state,
                  phase: "Failed",
                  rungIdx: state.rungIdx + 1,
                  elapsed: nextElapsed,
                  openSockets: 0,
                  logStatus: "failure",
                }
              : {
                  ...state,
                  phase: "Running",
                  rungIdx: state.rungIdx + 1,
                  elapsed: nextElapsed,
                  openSockets: 1,
                  logStatus: "pending",
                };
        } else if (
          state.attempt < limits.maxAttempts &&
          nextElapsed < limits.maxBudgetUnits
        ) {
          next = {
            ...state,
            phase: "Backoff",
            elapsed: nextElapsed,
            openSockets: 0,
            logStatus: "pending",
          };
        } else {
          next = {
            ...state,
            phase: "Failed",
            elapsed: Math.min(nextElapsed, limits.maxBudgetUnits),
            openSockets: 0,
            logStatus: "failure",
          };
        }
      }
      break;
    }
    case "RungBudgetExhausted": {
      if (
        state.phase === "Running" &&
        isQueryTokenActive(state.appState, state.queryToken, state.bgToken)
      ) {
        next = {
          ...state,
          phase: "Failed",
          elapsed: limits.maxBudgetUnits,
          openSockets: 0,
          logStatus: "failure",
        };
      }
      break;
    }
    case "BackoffDone": {
      if (
        state.phase === "Backoff" &&
        isQueryTokenActive(state.appState, state.queryToken, state.bgToken)
      ) {
        next =
          state.elapsed < limits.maxBudgetUnits
            ? {
                ...state,
                phase: "Running",
                attempt: state.attempt + 1,
                rungIdx: 1,
                openSockets: 1,
                logStatus: "pending",
              }
            : {
                ...state,
                phase: "Failed",
                openSockets: 0,
                logStatus: "failure",
              };
      }
      break;
    }
    case "AppBackground": {
      if (state.appState === "active") {
        const nextBgToken = state.bgToken + 1;
        next =
          state.phase === "Running" || state.phase === "Backoff"
            ? {
                ...state,
                phase: "Cancelled",
                appState: "background",
                bgToken: nextBgToken,
                openSockets: 0,
                logStatus: "cancelled",
              }
            : {
                ...state,
                appState: "background",
                bgToken: nextBgToken,
              };
      }
      break;
    }
    case "AppForeground": {
      if (state.appState === "background") {
        next = {
          ...state,
          appState: "active",
        };
      }
      break;
    }
    default:
      assertNever(event, "DnsQueryEvent");
  }

  emitMachineTrace(DNS_QUERY_SPEC, {
    action: event.type,
    state: next as unknown as Record<string, unknown>,
  });
  return next;
}

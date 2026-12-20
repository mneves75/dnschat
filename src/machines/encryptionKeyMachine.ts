import { assertNever, emitMachineTrace } from "./types";

export const ENCRYPTION_KEY_SPEC = "EncryptionKeyProtection";

export type EncryptionKeySlot =
  | "none"
  | "legacy_k1"
  | "device_k1"
  | "device_k2"
  | "corrupt";
export type StagedKeySlot = "none" | "device_k1" | "device_k2" | "corrupt";

export type EncryptionKeyState = {
  primary: EncryptionKeySlot;
  staged: StagedKeySlot;
  marker: "absent" | "present";
  hasEncryptedHistory: boolean;
  activeReadLoad: "idle" | "missing" | "found";
  activeCreateLoad: "idle" | "checking" | "created" | "blocked";
  originalKeyExists: boolean;
  replacedOverCiphertext: boolean;
  distinctClobbered: boolean;
};

export type EncryptionKeyEvent =
  | { type: "StartReadDecrypt" }
  | { type: "FinishReadDecrypt" }
  | { type: "StartWriteEncrypt" }
  | { type: "ResolveCreate" }
  | { type: "FinishCreate" }
  | { type: "StageCopy" }
  | { type: "DeletePrimaryForReadd" }
  | { type: "ReaddDeviceOnly" }
  | { type: "RestoreFallbackOnReaddFail" }
  | { type: "WriteMarker" }
  | { type: "DeleteStaged" }
  | { type: "DowngradeOldBuildCreatesKey" };

export function createInitialEncryptionKeyState(
  primary: "none" | "legacy_k1",
  hasEncryptedHistory: boolean,
): EncryptionKeyState {
  return {
    primary,
    staged: "none",
    marker: "absent",
    hasEncryptedHistory,
    activeReadLoad: "idle",
    activeCreateLoad: "idle",
    originalKeyExists: primary === "legacy_k1",
    replacedOverCiphertext: false,
    distinctClobbered: false,
  };
}

/**
 * Single-flight slot state for `encryptionService.loadEncryptionKey`.
 * Key reading/protection shares ONE promise so concurrent decrypt and encrypt
 * calls never interleave `protectKey()` migrations (F2). Key creation uses a
 * separate promise so a read (`allowCreation=false`) never waits on or receives
 * a newly generated key, and a write never inherits a read's missing-key error.
 */
export type KeyLoadFlightState = {
  readProtectInFlight: Promise<string | null> | null;
  createKeyInFlight: Promise<Uint8Array> | null;
};

export function transitionEncryptionKey(
  state: EncryptionKeyState,
  event: EncryptionKeyEvent,
): EncryptionKeyState {
  let next: EncryptionKeyState = state;

  switch (event.type) {
    case "StartReadDecrypt": {
      if (state.activeReadLoad === "idle") {
        const found =
          state.primary === "legacy_k1" ||
          state.primary === "device_k1" ||
          state.staged === "device_k1";
        next = { ...state, activeReadLoad: found ? "found" : "missing" };
      }
      break;
    }
    case "FinishReadDecrypt": {
      if (state.activeReadLoad !== "idle") {
        next = { ...state, activeReadLoad: "idle" };
      }
      break;
    }
    case "StartWriteEncrypt": {
      if (
        state.activeCreateLoad === "idle" &&
        state.primary === "none" &&
        state.staged === "none"
      ) {
        next = { ...state, activeCreateLoad: "checking" };
      }
      break;
    }
    case "ResolveCreate": {
      if (state.activeCreateLoad === "checking") {
        if (
          state.hasEncryptedHistory ||
          state.primary !== "none" ||
          state.staged !== "none"
        ) {
          next = { ...state, activeCreateLoad: "blocked" };
        } else {
          next = {
            ...state,
            activeCreateLoad: "created",
            primary: "device_k2",
            marker: "present",
          };
        }
      }
      break;
    }
    case "FinishCreate": {
      if (
        state.activeCreateLoad === "created" ||
        state.activeCreateLoad === "blocked"
      ) {
        next = { ...state, activeCreateLoad: "idle" };
      }
      break;
    }
    case "StageCopy": {
      if (state.primary === "legacy_k1" && state.staged === "none") {
        next = { ...state, staged: "device_k1" };
      }
      break;
    }
    case "DeletePrimaryForReadd": {
      if (state.primary === "legacy_k1" && state.staged === "device_k1") {
        next = { ...state, primary: "none" };
      }
      break;
    }
    case "ReaddDeviceOnly": {
      if (state.primary === "none" && state.staged === "device_k1") {
        next = { ...state, primary: "device_k1" };
      }
      break;
    }
    case "RestoreFallbackOnReaddFail": {
      if (state.primary === "none" && state.staged === "device_k1") {
        next = { ...state, primary: "legacy_k1" };
      }
      break;
    }
    case "WriteMarker": {
      if (
        state.primary === "device_k1" &&
        state.staged === "device_k1" &&
        state.marker === "absent"
      ) {
        next = { ...state, marker: "present" };
      }
      break;
    }
    case "DeleteStaged": {
      if (
        state.primary === "device_k1" &&
        state.staged === "device_k1" &&
        state.marker === "present"
      ) {
        next = { ...state, staged: "none" };
      }
      break;
    }
    case "DowngradeOldBuildCreatesKey": {
      if (state.primary === "none" && state.staged === "device_k1") {
        next = { ...state, primary: "legacy_k1" };
      }
      break;
    }
    default:
      assertNever(event, "EncryptionKeyEvent");
  }

  emitMachineTrace(ENCRYPTION_KEY_SPEC, {
    action: event.type,
    state: next as unknown as Record<string, unknown>,
  });
  return next;
}

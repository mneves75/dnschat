import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  setMachineTraceSink,
  type TraceObservation,
} from "../src/machines/types";
import {
  DNS_QUERY_SPEC,
  createInitialDnsQueryState,
  transitionDnsQuery,
} from "../src/machines/dnsQueryMachine";
import {
  ENCRYPTION_KEY_SPEC,
  createInitialEncryptionKeyState,
  transitionEncryptionKey,
} from "../src/machines/encryptionKeyMachine";
import {
  STORAGE_QUEUE_SPEC,
  createInitialStorageQueueState,
  transitionStorageQueue,
} from "../src/machines/storageQueueMachine";
import {
  DNS_LOG_STORE_SPEC,
  createInitialDnsLogStoreState,
  transitionDnsLogStore,
} from "../src/machines/dnsLogStoreMachine";
import {
  CHAT_SESSION_SPEC,
  createInitialChatSessionState,
  transitionChatSession,
} from "../src/machines/chatSessionMachine";
import {
  NATIVE_BRIDGE_SPEC,
  createInitialNativeBridgeState,
  transitionNativeBridge,
} from "../src/machines/nativeBridgeMachine";
import {
  createInitialOnboardingState,
  transitionOnboarding,
} from "../src/machines/onboardingMachine";
import {
  createInitialComposerEchoState,
  transitionComposerEcho,
} from "../src/machines/composerEchoMachine";

const everystateBin = fs.existsSync("/opt/homebrew/bin/everystate")
  ? "/opt/homebrew/bin/everystate"
  : "everystate";
const probe = spawnSync(everystateBin, ["--version"], { encoding: "utf8" });
const hasEverystate = probe.status === 0;
const describeIfEverystate = hasEverystate ? describe : describe.skip;

const SPEC_DIR = path.resolve(__dirname, "../specs/tla");

function recordTrace(
  specName: string,
  initialState: Record<string, unknown>,
  run: () => void,
): TraceObservation[] {
  const trace: TraceObservation[] = [{ action: "", state: initialState }];
  setMachineTraceSink((emittedSpec, observation) => {
    if (emittedSpec === specName) {
      trace.push(observation);
    }
  });
  try {
    run();
  } finally {
    setMachineTraceSink(null);
  }
  return trace.map((entry, idx) =>
    idx === 0 ? { state: entry.state } : entry,
  );
}

function checkConformance(
  tmpDir: string,
  name: string,
  specName: string,
  observations: TraceObservation[],
) {
  const tracePath = path.join(tmpDir, `${name}.jsonl`);
  fs.writeFileSync(
    tracePath,
    `${observations.map((item) => JSON.stringify(item)).join("\n")}\n`,
    "utf8",
  );
  return spawnSync(
    everystateBin,
    ["conform", "-trace", tracePath, path.join(SPEC_DIR, `${specName}.tla`)],
    { encoding: "utf8", timeout: 15_000 },
  );
}

// Model-only conformance suite: verifies the explicit TypeScript state-machine
// models under `src/machines/` emit traces accepted by the TLC specifications
// under `specs/tla/`. Runtime service invariants are covered separately by
// behavioral, concurrency, and property tests.
describeIfEverystate(
  "TLA+ model trace conformance via everystate conform (src/machines/)",
  () => {
    let tmpDir: string;

    beforeAll(() => {
      tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "dnschat-tla-conform-"));
    });

    afterAll(() => {
      if (tmpDir && fs.existsSync(tmpDir)) {
        fs.rmSync(tmpDir, { recursive: true, force: true });
      }
    });

    it("DnsQueryLifecycle conforms across retry, budget exhaustion, and background cancel", () => {
      const limits = { maxAttempts: 2, maxBudgetUnits: 4 };
      const init = createInitialDnsQueryState();
      const trace = recordTrace(DNS_QUERY_SPEC, init, () => {
        let s = init;
        s = transitionDnsQuery(s, { type: "Start" }, limits);
        s = transitionDnsQuery(s, { type: "RungFail" }, limits);
        s = transitionDnsQuery(s, { type: "RungFail" }, limits);
        s = transitionDnsQuery(s, { type: "RungFail" }, limits);
        s = transitionDnsQuery(s, { type: "BackoffDone" }, limits);
        s = transitionDnsQuery(s, { type: "AppBackground" }, limits);
        transitionDnsQuery(s, { type: "AppForeground" }, limits);
      });
      const res = checkConformance(tmpDir, "dns-query", DNS_QUERY_SPEC, trace);
      expect({ status: res.status, stderr: res.stderr }).toEqual({
        status: 0,
        stderr: "",
      });
    });

    it("EncryptionKeyProtection conforms through device-only key upgrade", () => {
      const init = createInitialEncryptionKeyState("legacy_k1", true);
      const trace = recordTrace(ENCRYPTION_KEY_SPEC, init, () => {
        let s = init;
        s = transitionEncryptionKey(s, { type: "StartReadDecrypt" });
        s = transitionEncryptionKey(s, { type: "FinishReadDecrypt" });
        s = transitionEncryptionKey(s, { type: "StageCopy" });
        s = transitionEncryptionKey(s, { type: "DeletePrimaryForReadd" });
        s = transitionEncryptionKey(s, { type: "ReaddDeviceOnly" });
        s = transitionEncryptionKey(s, { type: "WriteMarker" });
        transitionEncryptionKey(s, { type: "DeleteStaged" });
      });
      const res = checkConformance(
        tmpDir,
        "enc-key",
        ENCRYPTION_KEY_SPEC,
        trace,
      );
      expect({ status: res.status, stderr: res.stderr }).toEqual({
        status: 0,
        stderr: "",
      });
    });

    it("StorageCacheQueue conforms and drops stale quarantine backup after delete", () => {
      const init = createInitialStorageQueueState();
      const trace = recordTrace(STORAGE_QUEUE_SPEC, init, () => {
        let s = init;
        s = transitionStorageQueue(s, { type: "BeginMutation" }, 2);
        s = transitionStorageQueue(s, { type: "CommitMutation" }, 2);
        s = transitionStorageQueue(s, { type: "BeginLoadRead" }, 2);
        s = transitionStorageQueue(s, { type: "QueueQuarantineBackup" }, 2);
        s = transitionStorageQueue(s, { type: "DeleteChatAndBackup" }, 2);
        transitionStorageQueue(s, { type: "FinishQuarantineBackup" }, 2);
      });
      const res = checkConformance(
        tmpDir,
        "storage-queue",
        STORAGE_QUEUE_SPEC,
        trace,
      );
      expect({ status: res.status, stderr: res.stderr }).toEqual({
        status: 0,
        stderr: "",
      });
    });

    it("DnsLogLifecycle conforms across pre-load purge, retain, load, and clear", () => {
      const init = createInitialDnsLogStoreState(["c1", "c2"]);
      const trace = recordTrace(DNS_LOG_STORE_SPEC, init, () => {
        let s = init;
        s = transitionDnsLogStore(s, { type: "PurgeChat", chatId: "c1" });
        s = transitionDnsLogStore(s, { type: "RetainChats", keep: ["c2"] });
        s = transitionDnsLogStore(s, { type: "StartQuery", chatId: "c2" });
        s = transitionDnsLogStore(s, { type: "EndQuery", chatId: "c2" });
        s = transitionDnsLogStore(s, { type: "LoadStore" });
        s = transitionDnsLogStore(s, { type: "BeginClear" });
        transitionDnsLogStore(s, { type: "ClearSucceed" });
      });
      const res = checkConformance(
        tmpDir,
        "dns-log",
        DNS_LOG_STORE_SPEC,
        trace,
      );
      expect({ status: res.status, stderr: res.stderr }).toEqual({
        status: 0,
        stderr: "",
      });
    });

    it("ChatSessionLifecycle conforms across concurrent load invalidation and delete during send", () => {
      const init = createInitialChatSessionState(["c1"]);
      const trace = recordTrace(CHAT_SESSION_SPEC, init, () => {
        let s = init;
        s = transitionChatSession(s, { type: "BeginLoad" });
        s = transitionChatSession(s, { type: "CreateChat", chatId: "c2" });
        s = transitionChatSession(s, { type: "FinishLoad" });
        s = transitionChatSession(s, { type: "SelectChat", chatId: "c2" });
        s = transitionChatSession(s, { type: "StartSend" });
        s = transitionChatSession(s, { type: "DeleteChat", chatId: "c2" });
        transitionChatSession(s, { type: "SendFailDns" });
      });
      const res = checkConformance(
        tmpDir,
        "chat-session",
        CHAT_SESSION_SPEC,
        trace,
      );
      expect({ status: res.status, stderr: res.stderr }).toEqual({
        status: 0,
        stderr: "",
      });
    });

    it("NativeBridgeAndOnboarding conforms across bridge invalidation, onboarding, and echo guard", () => {
      const b0 = createInitialNativeBridgeState();
      const o0 = createInitialOnboardingState();
      const e0 = createInitialComposerEchoState();
      const mergedInit = { ...b0, ...o0, ...e0 };
      const trace: TraceObservation[] = [{ state: mergedInit }];

      let b = b0;
      let o = o0;
      let e = e0;
      const record = (action: string) => {
        trace.push({ action, state: { ...b, ...o, ...e } });
      };

      b = transitionNativeBridge(b, { type: "StartProbe" });
      record("StartProbe");
      b = transitionNativeBridge(b, { type: "ProbeSanitizerTransientFail" });
      record("ProbeSanitizerTransientFail");
      b = transitionNativeBridge(b, { type: "StartProbe" });
      record("StartProbe");
      b = transitionNativeBridge(b, { type: "InvalidateCaps" });
      record("InvalidateCaps");
      b = transitionNativeBridge(b, { type: "StartProbe" });
      record("StartProbe");
      b = transitionNativeBridge(b, { type: "ProbeSucceed" });
      record("ProbeSucceed");
      o = transitionOnboarding(o, { type: "OnbLoad" });
      record("OnbLoad");
      o = transitionOnboarding(o, { type: "OnbNext" });
      record("OnbNext");
      o = transitionOnboarding(o, { type: "OnbComplete" });
      record("OnbComplete");
      e = transitionComposerEcho(e, { type: "SendStart" });
      record("SendStart");
      e = transitionComposerEcho(e, { type: "SendRejected" });
      record("SendRejected");
      e = transitionComposerEcho(e, { type: "SendStart" });
      record("SendStart");
      e = transitionComposerEcho(e, { type: "ChangeTextMatch" });
      record("ChangeTextMatch");

      const res = checkConformance(
        tmpDir,
        "native-onb-echo",
        NATIVE_BRIDGE_SPEC,
        trace,
      );
      expect({ status: res.status, stderr: res.stderr }).toEqual({
        status: 0,
        stderr: "",
      });
    });

    it("rejects a planted illegal trace (stale success after background)", () => {
      const init = createInitialDnsQueryState();
      const badTrace: TraceObservation[] = [
        { state: init },
        {
          action: "RungSucceed",
          state: {
            ...init,
            phase: "Succeeded",
            logStatus: "success",
            staleSuccess: true,
          },
        },
      ];
      const res = checkConformance(
        tmpDir,
        "planted-bad",
        DNS_QUERY_SPEC,
        badTrace,
      );
      expect([12, 20]).toContain(res.status);
    });
  },
);

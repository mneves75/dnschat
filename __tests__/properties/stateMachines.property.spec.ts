import fc from "fast-check";
import {
  classifyNativeQueryError,
  createInitialDnsQueryState,
  transitionDnsQuery,
  type DnsQueryEvent,
} from "../../src/machines/dnsQueryMachine";
import {
  createInitialEncryptionKeyState,
  transitionEncryptionKey,
  type EncryptionKeyEvent,
} from "../../src/machines/encryptionKeyMachine";
import {
  createInitialStorageQueueState,
  transitionStorageQueue,
  type StorageQueueEvent,
} from "../../src/machines/storageQueueMachine";
import {
  createInitialDnsLogStoreState,
  transitionDnsLogStore,
  type DnsLogStoreEvent,
} from "../../src/machines/dnsLogStoreMachine";
import {
  createInitialChatSessionState,
  selectChatAfterLoad,
  transitionChatSession,
  type ChatSessionEvent,
} from "../../src/machines/chatSessionMachine";
import {
  createInitialNativeBridgeState,
  transitionNativeBridge,
  type NativeBridgeEvent,
} from "../../src/machines/nativeBridgeMachine";
import {
  createInitialOnboardingState,
  transitionOnboarding,
  type OnboardingMachineEvent,
} from "../../src/machines/onboardingMachine";
import {
  createInitialComposerEchoState,
  transitionComposerEcho,
  type ComposerEchoEvent,
} from "../../src/machines/composerEchoMachine";

// cccc-gated targets (all cognitive > 5):
// - transitionDnsQuery (37), classifyNativeQueryError (9)
// - transitionEncryptionKey (43)
// - transitionStorageQueue (27)
// - transitionDnsLogStore (39)
// - transitionChatSession (48), selectChatAfterLoad (7)
// - transitionNativeBridge (15)
// - transitionOnboarding (14)
// - transitionComposerEcho (9)

describe("property: explicit state machine safety invariants", () => {
  it("DnsQueryLifecycle preserves no-stale-success, socket hygiene, budget cap, and log parity", () => {
    const limits = { maxAttempts: 2, maxBudgetUnits: 4 };
    const eventArb: fc.Arbitrary<DnsQueryEvent> = fc.constantFrom(
      { type: "Start" },
      { type: "RungSucceed" },
      { type: "RungFail" },
      { type: "RungBudgetExhausted" },
      { type: "BackoffDone" },
      { type: "AppBackground" },
      { type: "AppForeground" },
    );
    fc.assert(
      fc.property(fc.array(eventArb, { maxLength: 40 }), (events) => {
        let s = createInitialDnsQueryState();
        let ok = true;
        for (const ev of events) {
          s = transitionDnsQuery(s, ev, limits);
          ok &&= !s.staleSuccess;
          ok &&=
            s.elapsed !== limits.maxBudgetUnits ||
            (s.phase !== "Running" && s.phase !== "Backoff");
          ok &&= s.phase === "Running" || s.openSockets === 0;
          ok &&= s.phase !== "Succeeded" || s.logStatus === "success";
          ok &&= s.phase !== "Failed" || s.logStatus === "failure";
          ok &&= s.phase !== "Cancelled" || s.logStatus === "cancelled";
        }
        expect(ok).toBe(true);
      }),
      { numRuns: 200 },
    );
    expect(
      classifyNativeQueryError(new Error("deadline expired"), () => false),
    ).toBe("timeout");
    expect(classifyNativeQueryError(new Error("budget"), () => true)).toBe(
      "budget",
    );
  });

  it("EncryptionKeyProtection never loses original key or replaces over ciphertext", () => {
    const eventArb: fc.Arbitrary<EncryptionKeyEvent> = fc.constantFrom(
      { type: "StartReadDecrypt" },
      { type: "FinishReadDecrypt" },
      { type: "StartWriteEncrypt" },
      { type: "ResolveCreate" },
      { type: "FinishCreate" },
      { type: "StageCopy" },
      { type: "DeletePrimaryForReadd" },
      { type: "ReaddDeviceOnly" },
      { type: "RestoreFallbackOnReaddFail" },
      { type: "WriteMarker" },
      { type: "DeleteStaged" },
      { type: "DowngradeOldBuildCreatesKey" },
    );
    fc.assert(
      fc.property(
        fc.constantFrom("none" as const, "legacy_k1" as const),
        fc.boolean(),
        fc.array(eventArb, { maxLength: 40 }),
        (initialPrimary, hasHistory, events) => {
          let s = createInitialEncryptionKeyState(initialPrimary, hasHistory);
          let ok = true;
          for (const ev of events) {
            s = transitionEncryptionKey(s, ev);
            ok &&=
              !s.originalKeyExists ||
              s.primary === "legacy_k1" ||
              s.primary === "device_k1" ||
              s.staged === "device_k1";
            ok &&= !s.hasEncryptedHistory || s.primary !== "device_k2";
          }
          expect(ok).toBe(true);
        },
      ),
      { numRuns: 200 },
    );
  });

  it("StorageCacheQueue never resurrects deleted backup or lags warm cache behind disk", () => {
    const eventArb: fc.Arbitrary<StorageQueueEvent> = fc.constantFrom(
      { type: "BeginMutation" },
      { type: "CommitMutation" },
      { type: "FailMutation" },
      { type: "DeleteChatAndBackup" },
      { type: "BeginLoadRead" },
      { type: "QueueQuarantineBackup" },
      { type: "FinishQuarantineBackup" },
      { type: "FinishLoadRead" },
    );
    fc.assert(
      fc.property(fc.array(eventArb, { maxLength: 40 }), (events) => {
        let s = createInitialStorageQueueState();
        let ok = true;
        for (const ev of events) {
          s = transitionStorageQueue(s, ev, 5);
          ok &&= !s.backupDeletedByUser || s.diskBackup === "absent";
          ok &&=
            s.queueBusy ||
            s.cacheState !== "warm" ||
            s.cacheVersion === s.diskVersion;
          ok &&= s.cacheVersion <= s.diskVersion;
        }
        expect(ok).toBe(true);
      }),
      { numRuns: 200 },
    );
  });

  it("DnsLogLifecycle keeps sensitiveKeys equal to activeQueries and clears pending filters once loaded", () => {
    const chatIdArb = fc.constantFrom("c1", "c2");
    const eventArb: fc.Arbitrary<DnsLogStoreEvent> = fc.oneof(
      fc.constant({ type: "LoadStore" as const }),
      chatIdArb.map((chatId) => ({ type: "StartQuery" as const, chatId })),
      chatIdArb.map((chatId) => ({ type: "EndQuery" as const, chatId })),
      chatIdArb.map((chatId) => ({ type: "PurgeChat" as const, chatId })),
      fc
        .uniqueArray(chatIdArb)
        .map((keep) => ({ type: "RetainChats" as const, keep })),
      fc.constant({ type: "BeginClear" as const }),
      fc.constant({ type: "ClearSucceed" as const }),
      fc.constant({ type: "ClearFail" as const }),
      fc.constant({ type: "ResetClearFlag" as const }),
    );
    fc.assert(
      fc.property(fc.array(eventArb, { maxLength: 40 }), (events) => {
        let s = createInitialDnsLogStoreState(["c1", "c2"]);
        let ok = true;
        for (const ev of events) {
          s = transitionDnsLogStore(s, ev);
          ok &&=
            s.sensitiveKeys.length === s.activeQueries.length &&
            s.sensitiveKeys.every((id, i) => id === s.activeQueries[i]);
          ok &&=
            !s.storeLoaded ||
            (s.pendingPurged.length === 0 &&
              !s.hasRetainFilter &&
              s.retainedSet.length === 0);
        }
        expect(ok).toBe(true);
      }),
      { numRuns: 200 },
    );
  });

  it("ChatSessionLifecycle keeps selectedChat valid and avoids resurrecting deleted chats", () => {
    const chatIdArb = fc.constantFrom("c1", "c2");
    const eventArb: fc.Arbitrary<ChatSessionEvent> = fc.oneof(
      fc.constant({ type: "BeginLoad" as const }),
      fc.constant({ type: "FinishLoad" as const }),
      chatIdArb.map((chatId) => ({ type: "CreateChat" as const, chatId })),
      chatIdArb.map((chatId) => ({ type: "DeleteChat" as const, chatId })),
      chatIdArb.map((chatId) => ({ type: "SelectChat" as const, chatId })),
      fc.constant({ type: "StartSend" as const }),
      fc.constant({ type: "SendSucceed" as const }),
      fc.constant({ type: "SendFailDns" as const }),
    );
    fc.assert(
      fc.property(fc.array(eventArb, { maxLength: 40 }), (events) => {
        let s = createInitialChatSessionState(["c1"]);
        let ok = true;
        for (const ev of events) {
          s = transitionChatSession(s, ev);
          ok &&= s.selectedChat === "none" || s.chats.includes(s.selectedChat);
          ok &&=
            s.sendState !== "idle" ||
            (s.sendChat === "none" && !s.deletedDuringSend);
          ok &&=
            !(s.sendState === "sending" && s.deletedDuringSend) ||
            !s.chats.includes(s.sendChat);
        }
        expect(ok).toBe(true);
      }),
      { numRuns: 200 },
    );
    expect(
      selectChatAfterLoad([{ id: "a" }, { id: "b" }], "b", "missing")?.id,
    ).toBe("b");
  });

  it("NativeBridge, Onboarding, and ComposerEcho uphold their invariants", () => {
    const bridgeArb: fc.Arbitrary<NativeBridgeEvent> = fc.constantFrom(
      { type: "StartProbe" },
      { type: "ProbeSanitizerTransientFail" },
      { type: "ProbeSanitizerPermFail" },
      { type: "ProbeSucceed" },
      { type: "InvalidateCaps" },
    );
    const onbArb: fc.Arbitrary<OnboardingMachineEvent> = fc.constantFrom(
      { type: "OnbLoad" },
      { type: "OnbNext" },
      { type: "OnbPrev" },
      { type: "OnbComplete" },
      { type: "OnbReset" },
    );
    const echoArb: fc.Arbitrary<ComposerEchoEvent> = fc.constantFrom(
      { type: "SendStart" },
      { type: "SendRejected" },
      { type: "ChangeTextMatch" },
      { type: "ChangeTextDistinct" },
    );
    fc.assert(
      fc.property(
        fc.array(bridgeArb, { maxLength: 30 }),
        fc.array(onbArb, { maxLength: 30 }),
        fc.array(echoArb, { maxLength: 30 }),
        (bEvents, oEvents, eEvents) => {
          let ok = true;
          let b = createInitialNativeBridgeState();
          for (const ev of bEvents) {
            b = transitionNativeBridge(b, ev);
            ok &&=
              b.sanitizerState !== "transientFail" ||
              b.capState !== "cachedPermFail";
          }
          let o = createInitialOnboardingState();
          for (const ev of oEvents) {
            o = transitionOnboarding(o, ev);
            ok &&= !o.onbCompleted || o.onbStep === 4;
          }
          let e = createInitialComposerEchoState();
          for (const ev of eEvents) {
            e = transitionComposerEcho(e, ev);
            ok &&= !e.composerCleared || e.echoMatches;
          }
          expect(ok).toBe(true);
        },
      ),
      { numRuns: 150 },
    );
  });
});

import AsyncStorage from "@react-native-async-storage/async-storage";
import { DNSLogService } from "../src/services/dnsLogService";
import { parseTXTResponse } from "../src/services/dnsService";

jest.mock("@react-native-async-storage/async-storage", () => ({
  getItem: jest.fn(),
  setItem: jest.fn(),
  removeItem: jest.fn(),
}));

jest.mock("../src/services/encryptionService", () => ({
  encryptString: jest.fn(async (value: string) => value),
  decryptIfEncrypted: jest.fn(async (value: string) => value),
  isEncryptedPayload: jest.fn((value: string) => value.startsWith("enc:v1:")),
}));

jest.mock("../src/utils/screenshotMode", () => ({
  isScreenshotMode: jest.fn(() => false),
  getMockDNSLogs: jest.fn(() => []),
}));

const mockAsyncStorage = AsyncStorage as jest.Mocked<typeof AsyncStorage>;
const dnsLogServiceInternals = DNSLogService as unknown as {
  initialized: boolean;
  initializationInFlight: Promise<void> | null;
  storeLoaded: boolean;
  pendingPurgedChatIds: Set<string>;
  persistenceQueue: Promise<void>;
  cleanupIntervalId: ReturnType<typeof setInterval> | null;
  sensitiveValuesByQueryId: Map<string, RegExp[]>;
};

// Runs one query to the end and waits for its log to reach storage.
const logQuery = async (message: string): Promise<string> => {
  const queryId = DNSLogService.startQuery(message);
  await DNSLogService.endQuery(queryId, true, "response", "native");
  await dnsLogServiceInternals.persistenceQueue;
  return queryId;
};

describe("DNSLogService concurrent query isolation", () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    await DNSLogService.clearLogs();
    dnsLogServiceInternals.initialized = false;
    dnsLogServiceInternals.initializationInFlight = null;
    dnsLogServiceInternals.storeLoaded = false;
    dnsLogServiceInternals.pendingPurgedChatIds = new Set();
    dnsLogServiceInternals.persistenceQueue = Promise.resolve();
  });

  afterEach(() => {
    DNSLogService.stopCleanupScheduler();
    dnsLogServiceInternals.initialized = false;
    dnsLogServiceInternals.initializationInFlight = null;
    dnsLogServiceInternals.storeLoaded = false;
    dnsLogServiceInternals.pendingPurgedChatIds = new Set();
    dnsLogServiceInternals.persistenceQueue = Promise.resolve();
  });

  it("keeps overlapping queries isolated by query id", async () => {
    const queryOne = DNSLogService.startQuery("alpha");
    const queryTwo = DNSLogService.startQuery("beta");

    DNSLogService.logMethodAttempt(queryOne, "native", "alpha-attempt");
    DNSLogService.logMethodAttempt(queryTwo, "udp", "beta-attempt");

    await DNSLogService.endQuery(queryTwo, true, "beta-response", "udp");
    await DNSLogService.endQuery(queryOne, false, undefined, "native");

    const logs = DNSLogService.getLogs();
    const alphaLog = logs.find((log) => log.id === queryOne);
    const betaLog = logs.find((log) => log.id === queryTwo);

    expect(alphaLog).toBeDefined();
    expect(betaLog).toBeDefined();
    expect(
      alphaLog?.entries.some((entry) => entry.details === "alpha-attempt"),
    ).toBe(true);
    expect(
      alphaLog?.entries.some((entry) => entry.details === "beta-attempt"),
    ).toBe(false);
    expect(
      betaLog?.entries.some((entry) => entry.details === "beta-attempt"),
    ).toBe(true);
    expect(
      betaLog?.entries.some((entry) => entry.details === "alpha-attempt"),
    ).toBe(false);

    // endQuery finalizes in memory synchronously and enqueues the encrypted
    // write instead of awaiting it, so the store is written once the
    // persistence queue drains rather than before endQuery resolves.
    await dnsLogServiceInternals.persistenceQueue;
    expect(mockAsyncStorage.setItem).toHaveBeenCalled();
  });

  it("finalizes a query in memory before its encrypted write completes", async () => {
    let writeCompleted = false;
    let releaseWrite: (() => void) | undefined;
    mockAsyncStorage.setItem.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          releaseWrite = () => {
            writeCompleted = true;
            resolve();
          };
        }),
    );

    const queryId = DNSLogService.startQuery("gamma");
    DNSLogService.logMethodAttempt(queryId, "native", "gamma-attempt");

    await DNSLogService.endQuery(queryId, true, "gamma-response", "native");

    // endQuery has resolved while the encrypted write is still outstanding,
    // yet the finished query is already visible and its active-query state,
    // including the sensitive values, has been released.
    expect(writeCompleted).toBe(false);
    const finished = DNSLogService.getLogs().find((log) => log.id === queryId);
    expect(finished?.finalStatus).toBe("success");
    expect(dnsLogServiceInternals.sensitiveValuesByQueryId.has(queryId)).toBe(
      false,
    );

    // The write is still queued and does complete once allowed to finish.
    for (let attempt = 0; attempt < 10 && !releaseWrite; attempt += 1) {
      await Promise.resolve();
    }
    expect(releaseWrite).toBeDefined();
    releaseWrite?.();
    await dnsLogServiceInternals.persistenceQueue;
    expect(writeCompleted).toBe(true);
  });

  it("lets a queued clear discard a query that finishes while it is pending", async () => {
    // endQuery finalizes in memory immediately, while clearLogs only clears
    // after its storage removals resolve. A query completing inside that window
    // is therefore wiped. This is the accepted trade: moving the clear out of
    // the queue would let a failed removal report a deletion that never
    // happened, which dnsLogService.recovery.spec.ts pins.
    const queryId = DNSLogService.startQuery("epsilon");

    const clearing = DNSLogService.clearLogs();
    await DNSLogService.endQuery(queryId, true, "epsilon-response", "native");
    await clearing;

    expect(DNSLogService.getLogs()).toHaveLength(0);
  });

  it("coalesces the listener fan-out for entries added in one microtask", async () => {
    const queryId = DNSLogService.startQuery("delta");
    const listener = jest.fn();
    const unsubscribe = DNSLogService.subscribe(listener);
    listener.mockClear();

    for (let index = 0; index < 10; index += 1) {
      DNSLogService.logMethodAttempt(queryId, "native", `attempt-${index}`);
    }

    expect(listener).not.toHaveBeenCalled();
    await Promise.resolve();
    expect(listener).toHaveBeenCalledTimes(1);

    const snapshot = listener.mock.calls[0]?.[0] as
      | { id: string; entries: { details?: string }[] }[]
      | undefined;
    const delta = snapshot?.find((log) => log.id === queryId);
    expect(
      delta?.entries.filter((entry) => entry.details?.startsWith("attempt-")),
    ).toHaveLength(10);

    unsubscribe();
  });

  it("releases sensitive query values on completion and clear", async () => {
    const completed = DNSLogService.startQuery("private completed prompt");
    const pending = DNSLogService.startQuery("private pending prompt");
    expect(dnsLogServiceInternals.sensitiveValuesByQueryId.has(completed)).toBe(
      true,
    );
    expect(dnsLogServiceInternals.sensitiveValuesByQueryId.has(pending)).toBe(
      true,
    );

    await DNSLogService.endQuery(completed, false);
    expect(dnsLogServiceInternals.sensitiveValuesByQueryId.has(completed)).toBe(
      false,
    );
    expect(dnsLogServiceInternals.sensitiveValuesByQueryId.has(pending)).toBe(
      true,
    );

    await DNSLogService.clearLogs();
    expect(dnsLogServiceInternals.sensitiveValuesByQueryId.size).toBe(0);
    expect(DNSLogService.getLogs()).toEqual([]);
  });

  it("serializes persistent log saves so older writes cannot overwrite newer state", async () => {
    const resolvers: Array<() => void> = [];
    let latestPersistedPayload = "";

    mockAsyncStorage.setItem.mockImplementation(
      async (_key: string, value: string | number | object) =>
        await new Promise<void>((resolve) => {
          resolvers.push(() => {
            latestPersistedPayload = String(value);
            resolve();
          });
        }),
    );

    const firstWrite = logQuery("first");
    const secondWrite = logQuery("second");

    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(mockAsyncStorage.setItem).toHaveBeenCalledTimes(1);

    const resolveFirst = resolvers.shift();
    if (!resolveFirst) {
      throw new Error("Expected first queued log save");
    }
    resolveFirst();
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(mockAsyncStorage.setItem).toHaveBeenCalledTimes(2);

    const resolveSecond = resolvers.shift();
    if (!resolveSecond) {
      throw new Error("Expected second queued log save");
    }
    resolveSecond();

    const [firstId, secondId] = await Promise.all([firstWrite, secondWrite]);
    mockAsyncStorage.setItem.mockResolvedValue();

    const persistedLogs = JSON.parse(latestPersistedPayload) as Array<{
      id: string;
    }>;
    expect(persistedLogs.map(({ id }) => id)).toEqual([secondId, firstId]);
  });

  it("single-flights initialization and preserves a mutation queued during its read", async () => {
    let releaseRead: ((value: string) => void) | undefined;
    const readStarted = new Promise<void>((resolve) => {
      mockAsyncStorage.getItem.mockImplementationOnce(
        () =>
          new Promise<string>((readResolve) => {
            releaseRead = readResolve;
            resolve();
          }),
      );
    });
    const storedLog = JSON.stringify([
      {
        id: "stored-log",
        query:
          "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa len:3",
        startTime: new Date().toISOString(),
        finalStatus: "success",
        finalMethod: "native",
        entries: [],
      },
    ]);

    const firstInitialize = DNSLogService.initialize();
    const secondInitialize = DNSLogService.initialize();
    await readStarted;
    const concurrentMutation = logQuery("during init");

    expect(mockAsyncStorage.getItem).toHaveBeenCalledTimes(1);
    releaseRead?.(storedLog);
    const [, , queryId] = await Promise.all([
      firstInitialize,
      secondInitialize,
      concurrentMutation,
    ]);

    const ids = DNSLogService.getLogs().map(({ id }) => id);
    expect(ids).toEqual(expect.arrayContaining(["stored-log", queryId]));

    const finalPrimaryWrite = mockAsyncStorage.setItem.mock.calls
      .filter(([key]) => key === "@dns_query_logs")
      .at(-1);
    expect(finalPrimaryWrite).toBeDefined();
    const persisted = JSON.parse(String(finalPrimaryWrite?.[1])) as Array<{
      id: string;
    }>;
    expect(persisted.map(({ id }) => id)).toEqual(
      expect.arrayContaining(["stored-log", queryId]),
    );
  });

  it("starts and stops the cleanup scheduler as part of initialization lifecycle", async () => {
    await DNSLogService.initialize();

    expect(dnsLogServiceInternals.cleanupIntervalId).not.toBeNull();

    DNSLogService.stopCleanupScheduler();

    expect(dnsLogServiceInternals.cleanupIntervalId).toBeNull();
  });

  it("initializes cleanup scheduler only once", async () => {
    jest.useFakeTimers();
    const setIntervalSpy = jest.spyOn(global, "setInterval");
    try {
      await DNSLogService.initializeCleanupScheduler();
      await DNSLogService.initializeCleanupScheduler();

      expect(setIntervalSpy).toHaveBeenCalledTimes(1);
    } finally {
      DNSLogService.stopCleanupScheduler();
      setIntervalSpy.mockRestore();
      jest.useRealTimers();
    }
  });

  it("attributes failed queries to the last attempted transport instead of mock", async () => {
    const queryId = DNSLogService.startQuery("gamma");

    DNSLogService.logMethodAttempt(queryId, "tcp", "tcp-attempt");
    DNSLogService.logMethodFailure(queryId, "tcp", "socket timeout", 42);
    await DNSLogService.endQuery(queryId, false);

    const failedLog = DNSLogService.getLogs().find((log) => log.id === queryId);
    expect(failedLog?.finalMethod).toBe("tcp");
    expect(failedLog?.entries.at(-1)?.method).toBe("tcp");
  });

  it("redacts user prompt, chat title, and response content in persisted logs", async () => {
    const queryId = DNSLogService.startQuery("secret prompt", {
      chatId: "chat-1",
      chatTitle: "secret prompt",
    });

    await DNSLogService.endQuery(queryId, true, "secret response", "native");

    const log = DNSLogService.getLogs().find((entry) => entry.id === queryId);
    const serialized = JSON.stringify(log);

    expect(serialized).toContain("redacted len:");
    expect(serialized).not.toContain("secret prompt");
    expect(serialized).not.toContain("secret response");
  });

  it("does not persist conflicting multipart TXT payload fragments in failure logs", async () => {
    const queryId = DNSLogService.startQuery("secret prompt");

    let errorMessage = "";
    try {
      parseTXTResponse([
        "1/2:secret-fragment",
        "1/2:different-secret",
        "2/2:tail",
      ]);
    } catch (error) {
      errorMessage = error instanceof Error ? error.message : String(error);
    }

    DNSLogService.logMethodFailure(queryId, "tcp", errorMessage, 9);
    await DNSLogService.endQuery(queryId, false);

    const log = DNSLogService.getLogs().find((entry) => entry.id === queryId);
    const serialized = JSON.stringify(log);

    expect(serialized).toContain("Conflicting content for part 1");
    expect(serialized).not.toContain("secret-fragment");
    expect(serialized).not.toContain("different-secret");
  });

  it("redacts sensitive failure details at the logging boundary", async () => {
    const queryId = DNSLogService.startQuery("secret prompt", {
      chatTitle: "private chat",
    });

    DNSLogService.logMethodAttempt(
      queryId,
      "udp",
      "Query secret-prompt.llm.pieter.com for private chat",
    );
    DNSLogService.logMethodFailure(
      queryId,
      "udp",
      "UDP failed for secret prompt with TXT 1/2:secret-fragment",
      7,
    );
    await DNSLogService.endQuery(queryId, false, undefined, "udp");

    const log = DNSLogService.getLogs().find((entry) => entry.id === queryId);
    const serialized = JSON.stringify(log);

    expect(serialized).toContain("redacted len:");
    expect(serialized).not.toContain("secret prompt");
    expect(serialized).not.toContain("private chat");
    expect(serialized).not.toContain("secret-prompt.llm.pieter.com");
    expect(serialized).not.toContain("secret-fragment");
  });

  it("redacts well-formed known DNS queries without over-redacting malformed fragments", async () => {
    const queryId = DNSLogService.startQuery("eta");

    DNSLogService.logMethodFailure(
      queryId,
      "udp",
      "resolve failed for hello-world.llm.pieter.com via fragment -broken.ch.at",
      11,
    );
    await DNSLogService.endQuery(queryId, false, undefined, "udp");

    const log = DNSLogService.getLogs().find((entry) => entry.id === queryId);
    const serialized = JSON.stringify(log);

    // A valid single-label query against a known zone is redacted.
    expect(serialized).not.toContain("hello-world.llm.pieter.com");
    // A malformed fragment (leading dash) is left intact so debug context is not
    // silently destroyed by an over-broad word-boundary match.
    expect(serialized).toContain("-broken.ch.at");
  });

  it("sends the current log snapshot when subscribing after async initialization", () => {
    const queryId = DNSLogService.startQuery("delta");
    const listener = jest.fn();

    const unsubscribe = DNSLogService.subscribe(listener);
    unsubscribe();

    expect(listener).toHaveBeenCalledWith(
      expect.arrayContaining([expect.objectContaining({ id: queryId })]),
    );
  });
});

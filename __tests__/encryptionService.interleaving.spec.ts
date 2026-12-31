/**
 * Runs the real encryption service against an in-memory keychain while callers
 * interleave, keychain calls fail and the app is killed, then checks that
 * - stored history can always be decrypted again, and
 * - the recorded keychain steps are a behavior of
 *   specs/tla/EncryptionKeyProtection.tla (when everystate is installed).
 */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import * as aes from "@noble/ciphers/aes.js";
import * as hashUtils from "@noble/hashes/utils.js";
import * as fc from "fast-check";
import type * as SecureStore from "expo-secure-store";
import type AsyncStorage from "@react-native-async-storage/async-storage";
import {
  ENCRYPTION_CONSTANTS,
  STORAGE_CONSTANTS,
} from "../src/constants/appConstants";

jest.mock("expo-secure-store", () => ({
  getItemAsync: jest.fn(),
  setItemAsync: jest.fn(),
  deleteItemAsync: jest.fn(),
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: "whenUnlockedThisDeviceOnly",
}));

// Each trace runs the model checker once, which a busy machine slows down.
jest.setTimeout(60_000);

const KEY = "dnschat.encryption_key";
const STAGED = "dnschat.encryption_key.v2";
const MARKER = "dnschat.encryption_key.protection";
const LEGACY_HEX = "ab".repeat(ENCRYPTION_CONSTANTS.KEY_LENGTH);
const LEFTOVER_HEX = "cd".repeat(ENCRYPTION_CONSTANTS.KEY_LENGTH);

/** What the device holds before the first launch. */
const STARTS = {
  "a new install": {},
  "a legacy key": { primary: LEGACY_HEX },
  "a legacy key with history": { primary: LEGACY_HEX, history: LEGACY_HEX },
  "two keys": { primary: LEGACY_HEX, staged: LEFTOVER_HEX },
  "two keys, history under the stored one": {
    primary: LEGACY_HEX,
    staged: LEFTOVER_HEX,
    history: LEGACY_HEX,
  },
  "two keys, history under the other one": {
    primary: LEGACY_HEX,
    staged: LEFTOVER_HEX,
    history: LEFTOVER_HEX,
  },
} satisfies Record<
  string,
  { primary?: string; staged?: string; history?: string }
>;
type Start = keyof typeof STARTS;
const START_NAMES = Object.keys(STARTS) as Start[];

type Caller = "encrypt" | "decrypt";
type Observation = { state: Record<string, unknown> };

/** Calls of one app process; only a disturbed one fails or gets killed. */
type Process = {
  disturbed: boolean;
  dead: boolean;
  failed: boolean;
  calls: number;
};

const ticks = async (count: number) => {
  for (let i = 0; i < count; i++) await Promise.resolve();
};

/** One device: its keychain, its stored history, and what happened to them. */
class Device {
  readonly trace: Observation[] = [];
  /** Entries read since they were last written. */
  private readonly read = new Set<string>();
  private readonly keychain = new Map<string, { v: string; only: boolean }>();
  private readonly storage = new Map<string, string>();
  private readonly keyNumbers = new Map([
    [LEGACY_HEX, 1],
    [LEFTOVER_HEX, 2],
  ]);

  constructor(
    private readonly delays: readonly number[],
    private readonly failAt: number,
    private readonly killAt: number,
  ) {}

  private async step<T>(process: Process, apply: () => T): Promise<T> {
    const call = process.calls++;
    await ticks(this.delays[call % this.delays.length] ?? 0);
    if (process.disturbed && call === this.killAt) process.dead = true;
    if (process.dead) throw new Error("app killed");
    if (process.disturbed && call === this.failAt) {
      process.failed = true;
      throw new Error("keychain unavailable");
    }
    const result = apply();
    // The answer can arrive long after the keychain acted on the request.
    await ticks(this.delays[(call * 5 + 1) % this.delays.length] ?? 0);
    return result;
  }

  private numberOf(name: string): number {
    const entry = this.keychain.get(name);
    return entry ? (this.keyNumbers.get(entry.v) ?? -1) : 0;
  }

  private observe(extra: Record<string, unknown> = {}) {
    this.trace.push({
      state: {
        primary: this.numberOf(KEY),
        deviceOnly: this.keychain.get(KEY)?.only ?? false,
        staged: this.numberOf(STAGED),
        marker: this.keychain.has(MARKER),
        primaryRead: this.read.has(KEY),
        stagedRead: this.read.has(STAGED),
        ...extra,
      },
    });
  }

  /** The number of the key that really encrypted a payload. */
  private keyOf(payload: string): number {
    const [, , nonce = "", cipher = ""] = payload.split(":");
    for (const [hex, number] of this.keyNumbers) {
      try {
        aes
          .gcm(hashUtils.hexToBytes(hex), hashUtils.hexToBytes(nonce))
          .decrypt(hashUtils.hexToBytes(cipher));
        return number;
      } catch {
        // Another key wrote it.
      }
    }
    return -1;
  }

  start(from: Start) {
    const start: { primary?: string; staged?: string; history?: string } =
      STARTS[from];
    if (start.primary)
      this.keychain.set(KEY, { v: start.primary, only: false });
    if (start.staged)
      this.keychain.set(STAGED, { v: start.staged, only: true });
    if (start.history) {
      const nonce = new Uint8Array(ENCRYPTION_CONSTANTS.IV_LENGTH).fill(9);
      const cipher = aes
        .gcm(hashUtils.hexToBytes(start.history), nonce)
        .encrypt(hashUtils.utf8ToBytes("history"));
      this.storage.set(
        STORAGE_CONSTANTS.CHATS_KEY,
        `enc:v1:${hashUtils.bytesToHex(nonce)}:${hashUtils.bytesToHex(cipher)}`,
      );
    }
    this.observe({ history: this.keyNumbers.get(start.history ?? "") ?? 0 });
  }

  /** Loads a fresh copy of the service, as a new process would. */
  launch(disturbed: boolean) {
    const process: Process = {
      disturbed,
      dead: false,
      failed: false,
      calls: 0,
    };
    jest.resetModules();
    // Stateless libraries are loaded once, so a launch costs milliseconds.
    jest.doMock("@noble/ciphers/aes.js", () => aes);
    jest.doMock("@noble/hashes/utils.js", () => hashUtils);
    const secureStore = require("expo-secure-store") as jest.Mocked<
      typeof SecureStore
    >;
    secureStore.getItemAsync.mockImplementation((name) =>
      this.step(process, () => {
        const value = this.keychain.get(name)?.v ?? null;
        if (value !== null && name !== MARKER && !this.read.has(name)) {
          this.read.add(name);
          this.observe();
        }
        return value;
      }),
    );
    secureStore.setItemAsync.mockImplementation((name, v, options) =>
      this.step(process, () => {
        // Like SecItemUpdate: an existing item keeps its accessibility.
        const only =
          this.keychain.get(name)?.only ??
          options?.keychainAccessible !== undefined;
        this.keychain.set(name, { v, only });
        this.read.delete(name);
        this.observe();
      }),
    );
    secureStore.deleteItemAsync.mockImplementation((name) =>
      this.step(process, () => {
        this.keychain.delete(name);
        this.read.delete(name);
        this.observe();
      }),
    );
    const storage =
      require("@react-native-async-storage/async-storage") as jest.Mocked<
        typeof AsyncStorage
      >;
    storage.getItem.mockImplementation((name) =>
      this.step(process, () => this.storage.get(name) ?? null),
    );
    jest
      .spyOn(globalThis.crypto, "getRandomValues")
      .mockImplementation((array) => {
        const bytes = array as unknown as Uint8Array;
        const seed = this.keyNumbers.size + this.trace.length + 1;
        bytes.forEach((_, i) => (bytes[i] = (seed * 31 + i * 7) & 0xff));
        if (bytes.length === ENCRYPTION_CONSTANTS.KEY_LENGTH) {
          const hex = Buffer.from(bytes).toString("hex");
          this.keyNumbers.set(hex, this.keyNumbers.size + 1);
        }
        return array;
      });
    const service =
      require("../src/services/encryptionService") as typeof import("../src/services/encryptionService");
    return {
      wasDisturbed: () => process.dead || process.failed,
      decrypt: async () =>
        this.history ? service.decryptString(this.history) : null,
      encrypt: async () => {
        const payload = await service.encryptString("history");
        await this.step(process, () => {
          this.storage.set(STORAGE_CONSTANTS.CHATS_KEY, payload);
          this.observe({ history: this.keyOf(payload) });
        });
      },
    };
  }

  get history(): string | undefined {
    return this.storage.get(STORAGE_CONSTANTS.CHATS_KEY);
  }
}

/** Returns what a calm relaunch reads, before and after its own next write. */
async function runDevice(
  from: Start,
  callers: readonly Caller[],
  stagger: number,
  device: Device,
) {
  device.start(from);
  const app = device.launch(true);
  const outcomes = await Promise.allSettled(
    callers.map(async (caller, index) => {
      await ticks(index * stagger);
      await app[caller]();
    }),
  );
  // Without a failure or a kill, every caller gets its result.
  const rejected = outcomes.filter((outcome) => outcome.status === "rejected");
  expect(app.wasDisturbed() ? [] : rejected).toEqual([]);
  const next = device.launch(false);
  const hadHistory = device.history !== undefined;
  const recovered = await next.decrypt();
  await next.encrypt();
  return { hadHistory, recovered, rewritten: await next.decrypt() };
}

afterEach(() => jest.restoreAllMocks());

/** Random timing, so the two key entries answer in either order. */
const anyRun = fc.record({
  from: fc.constantFrom(...START_NAMES),
  callers: fc.array(fc.constantFrom<Caller>("encrypt", "decrypt"), {
    minLength: 1,
    maxLength: 3,
  }),
  delays: fc.array(fc.constantFrom(0, 1, 3, 40), {
    minLength: 1,
    maxLength: 12,
  }),
  stagger: fc.nat(24),
  failAt: fc.integer({ min: -1, max: 14 }),
  killAt: fc.integer({ min: -1, max: 14 }),
});

it("keeps stored history readable across interleaving, keychain failures and kills", async () => {
  await fc.assert(
    fc.asyncProperty(
      anyRun,
      async ({ from, callers, delays, stagger, failAt, killAt }) => {
        const device = new Device(delays, failAt, killAt);
        const result = await runDevice(from, callers, stagger, device);
        expect(result.recovered).toBe(result.hadHistory ? "history" : null);
        expect(result.rewritten).toBe("history");
      },
    ),
    { numRuns: 100 },
  );
});

const hasEverystate =
  spawnSync("everystate", ["--version"], { encoding: "utf8" }).status === 0;

(hasEverystate ? describe : describe.skip)("recorded keychain steps", () => {
  let dir: string;
  beforeAll(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "dnschat-key-trace-"));
  });
  afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

  let traces = 0;
  /** Resolves to the checker's exit status: 0 means the model allows the run. */
  const conform = (trace: string) =>
    new Promise<number | null>((resolve, reject) => {
      const file = path.join(dir, `${traces++}.jsonl`);
      fs.writeFileSync(file, trace);
      const spec = path.resolve(
        __dirname,
        "../specs/tla/EncryptionKeyProtection.tla",
      );
      const args = ["conform", "-hidden", "8", "-trace", file, spec];
      spawn("everystate", args, { stdio: "ignore" })
        .on("error", reject)
        .on("close", resolve);
    });

  const serialize = (trace: readonly Observation[]) =>
    trace.map((step) => JSON.stringify(step)).join("\n");

  const record = async (from: Start, { failAt = -1, killAt = -1 } = {}) => {
    const device = new Device([0, 3, 1, 40, 2, 0, 1], failAt, killAt);
    const callers: Caller[] = ["encrypt", "decrypt", "encrypt"];
    await runDevice(from, callers, 0, device);
    return device.trace;
  };

  const rejectedByModel = async (runs: ReadonlySet<string>) => {
    const rejected = await Promise.all(
      [...runs].map(async (run) => ((await conform(run)) === 0 ? [] : [run])),
    );
    return rejected.flat();
  };

  it.each(START_NAMES)(
    "match the model from %s, whichever call fails or kills the app",
    async (from) => {
      const runs = new Set<string>();
      for (let at = 0; at < 12; at++) {
        runs.add(serialize(await record(from, { failAt: at })));
        runs.add(serialize(await record(from, { killAt: at })));
      }
      expect(await rejectedByModel(runs)).toEqual([]);
    },
  );

  it("match the model under random timing, with either entry answering first", async () => {
    const runs = new Set<string>();
    const answeredFirst = new Set<string>();
    for (const run of await fc.sample(anyRun, { numRuns: 60 })) {
      const device = new Device(run.delays, run.failAt, run.killAt);
      await runDevice(run.from, run.callers, run.stagger, device);
      runs.add(serialize(device.trace));
      const first = device.trace[1]?.state;
      if (first?.["primary"] && first["staged"])
        answeredFirst.add(first["primaryRead"] ? "primary" : "staged");
    }
    expect(await rejectedByModel(runs)).toEqual([]);
    expect([...answeredFirst].sort()).toEqual(["primary", "staged"]);
  });

  it("reject a run that deletes the original key before copying it", async () => {
    const trace = await record("a legacy key");
    const copied = trace.findIndex((step) => step.state["staged"] === 1);
    expect(copied).toBeGreaterThan(0);
    const planted = trace.map((step, index) =>
      index >= copied ? { state: { ...step.state, staged: 0 } } : step,
    );
    planted.splice(copied, 1);
    expect(await conform(serialize(trace))).toBe(0);
    expect(await conform(serialize(planted))).toBe(20);
  });

  it.each(["stagedRead", "primaryRead"])(
    "reject a run that removes an entry without the read-back in %s",
    async (flag) => {
      const trace = await record("a legacy key");
      const written = trace.findIndex((step) => step.state["staged"] === 1);
      const planted = trace.map((step, index) =>
        index >= written ? { state: { ...step.state, [flag]: false } } : step,
      );
      expect(await conform(serialize(planted))).toBe(20);
    },
  );
});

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
import fc from "fast-check";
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

const KEY = "dnschat.encryption_key";
const STAGED = "dnschat.encryption_key.v2";
const MARKER = "dnschat.encryption_key.protection";
const LEGACY_HEX = "ab".repeat(ENCRYPTION_CONSTANTS.KEY_LENGTH);

type Caller = "encrypt" | "decrypt";
type Observation = { state: Record<string, unknown> };

/** Calls of one app process; only a disturbed one fails or gets killed. */
type Process = { disturbed: boolean; dead: boolean; calls: number };

/** One device: its keychain, its stored history, and what happened to them. */
const ticks = async (count: number) => {
  for (let i = 0; i < count; i++) await Promise.resolve();
};

class Device {
  readonly trace: Observation[] = [];
  private readonly keychain = new Map<string, { v: string; only: boolean }>();
  private readonly storage = new Map<string, string>();
  private readonly keyNumbers = new Map([[LEGACY_HEX, 1]]);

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
    if (process.disturbed && call === this.failAt)
      throw new Error("keychain unavailable");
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

  seedLegacyKey() {
    this.keychain.set(KEY, { v: LEGACY_HEX, only: false });
  }

  start() {
    this.observe({ history: 0 });
  }

  /** Loads a fresh copy of the service, as a new process would. */
  launch(disturbed: boolean) {
    const process: Process = { disturbed, dead: false, calls: 0 };
    jest.resetModules();
    // Stateless libraries are loaded once, so a launch costs milliseconds.
    jest.doMock("@noble/ciphers/aes.js", () => aes);
    jest.doMock("@noble/hashes/utils.js", () => hashUtils);
    const secureStore = require("expo-secure-store") as jest.Mocked<
      typeof SecureStore
    >;
    secureStore.getItemAsync.mockImplementation((name) =>
      this.step(process, () => this.keychain.get(name)?.v ?? null),
    );
    secureStore.setItemAsync.mockImplementation((name, v, options) =>
      this.step(process, () => {
        // Like SecItemUpdate: an existing item keeps its accessibility.
        const only =
          this.keychain.get(name)?.only ??
          options?.keychainAccessible !== undefined;
        this.keychain.set(name, { v, only });
        this.observe();
      }),
    );
    secureStore.deleteItemAsync.mockImplementation((name) =>
      this.step(process, () => {
        this.keychain.delete(name);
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
  legacyKey: boolean,
  callers: readonly Caller[],
  stagger: number,
  device: Device,
) {
  if (legacyKey) device.seedLegacyKey();
  device.start();
  const app = device.launch(true);
  await Promise.allSettled(
    callers.map(async (caller, index) => {
      await ticks(index * stagger);
      await app[caller]();
    }),
  );
  const next = device.launch(false);
  const hadHistory = device.history !== undefined;
  const recovered = await next.decrypt();
  await next.encrypt();
  return { hadHistory, recovered, rewritten: await next.decrypt() };
}

afterEach(() => jest.restoreAllMocks());

it("keeps stored history readable across interleaving, keychain failures and kills", async () => {
  await fc.assert(
    fc.asyncProperty(
      fc.boolean(),
      fc.array(fc.constantFrom<Caller>("encrypt", "decrypt"), {
        minLength: 1,
        maxLength: 4,
      }),
      fc.array(fc.constantFrom(0, 1, 3, 40), { minLength: 1, maxLength: 12 }),
      fc.nat(24),
      fc.integer({ min: -1, max: 14 }),
      fc.integer({ min: -1, max: 14 }),
      async (legacyKey, callers, delays, stagger, failAt, killAt) => {
        const device = new Device(delays, failAt, killAt);
        const result = await runDevice(legacyKey, callers, stagger, device);
        expect(result.recovered).toBe(result.hadHistory ? "history" : null);
        expect(result.rewritten).toBe("history");
      },
    ),
    { numRuns: 60 },
  );
}, 30_000);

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
      const args = ["conform", "-hidden", "14", "-trace", file, spec];
      spawn("everystate", args, { stdio: "ignore" })
        .on("error", reject)
        .on("close", resolve);
    });

  const serialize = (trace: readonly Observation[]) =>
    trace.map((step) => JSON.stringify(step)).join("\n");

  const record = async (
    legacyKey: boolean,
    { failAt = -1, killAt = -1, stagger = 0 } = {},
  ) => {
    const device = new Device([0, 3, 1, 40, 2, 0, 1], failAt, killAt);
    const callers: Caller[] = ["encrypt", "decrypt", "encrypt"];
    await runDevice(legacyKey, callers, stagger, device);
    return device.trace;
  };

  it.each([
    ["a legacy key", true],
    ["a new install", false],
  ])(
    "match the model for %s, whichever call fails or kills the app",
    async (_name, legacyKey) => {
      const runs = new Set<string>();
      for (let at = 0; at < 12; at++) {
        runs.add(serialize(await record(legacyKey, { failAt: at })));
        runs.add(serialize(await record(legacyKey, { killAt: at })));
        runs.add(serialize(await record(legacyKey, { stagger: at * 2 })));
      }
      const rejected = await Promise.all(
        [...runs].map(async (run) => ((await conform(run)) === 0 ? [] : [run])),
      );
      expect(rejected.flat()).toEqual([]);
    },
    60_000,
  );

  it("reject a run that deletes the original key before copying it", async () => {
    const trace = await record(true);
    const copied = trace.findIndex((step) => step.state["staged"] === 1);
    expect(copied).toBeGreaterThan(0);
    const planted = trace.map((step, index) =>
      index >= copied ? { state: { ...step.state, staged: 0 } } : step,
    );
    planted.splice(copied, 1);
    expect(await conform(serialize(trace))).toBe(0);
    expect(await conform(serialize(planted))).toBe(20);
  });
});

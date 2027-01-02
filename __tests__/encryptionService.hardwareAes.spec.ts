import { createCipheriv, createDecipheriv } from "node:crypto";
import type * as SecureStore from "expo-secure-store";
import { gcm } from "@noble/ciphers/aes.js";
import { bytesToHex, hexToBytes, utf8ToBytes } from "@noble/hashes/utils.js";

jest.mock("expo-secure-store", () => ({
  getItemAsync: jest.fn(),
  setItemAsync: jest.fn(),
  deleteItemAsync: jest.fn(),
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: "whenUnlockedThisDeviceOnly",
}));

const KEY_NAME = "dnschat.encryption_key";
const STAGED_KEY_NAME = "dnschat.encryption_key.v2";
const MARKER_NAME = "dnschat.encryption_key.protection";
const KEY_HEX = "ab".repeat(32);
const OTHER_KEY_HEX = "cd".repeat(32);

function createMockExpoAes() {
  const importKey = jest.fn(async (raw: Uint8Array) => ({
    rawKey: new Uint8Array(raw),
  }));

  const fromParts = jest.fn(
    (iv: Uint8Array, ciphertextWithTag: Uint8Array, tagLength = 16) => ({
      iv: new Uint8Array(iv),
      ciphertextWithTag: new Uint8Array(ciphertextWithTag),
      tagLength,
    }),
  );

  const aesEncryptAsync = jest.fn(
    async (
      plaintext: Uint8Array,
      key: { rawKey: Uint8Array },
      options?: { nonce?: { bytes: Uint8Array } },
    ) => {
      const iv = options?.nonce?.bytes ?? new Uint8Array(12);
      const cipher = createCipheriv("aes-256-gcm", key.rawKey, iv);
      const out = Uint8Array.from(
        Buffer.concat([
          cipher.update(plaintext),
          cipher.final(),
          cipher.getAuthTag(),
        ]),
      );
      return {
        ciphertext: async () => out,
      };
    },
  );

  const aesDecryptAsync = jest.fn(
    async (
      sealed: { iv: Uint8Array; ciphertextWithTag: Uint8Array },
      key: { rawKey: Uint8Array },
    ) => {
      const decipher = createDecipheriv("aes-256-gcm", key.rawKey, sealed.iv);
      decipher.setAuthTag(sealed.ciphertextWithTag.subarray(-16));
      return Uint8Array.from(
        Buffer.concat([
          decipher.update(sealed.ciphertextWithTag.subarray(0, -16)),
          decipher.final(),
        ]),
      );
    },
  );

  return {
    AESEncryptionKey: { import: importKey },
    AESSealedData: { fromParts },
    aesEncryptAsync,
    aesDecryptAsync,
    getRandomBytesAsync: jest.fn(async (size: number) =>
      new Uint8Array(size).fill(7),
    ),
    getRandomValues: jest.fn((arr: Uint8Array) => arr.fill(9)),
  };
}

const defaultExpoCrypto = require("expo-crypto");
const defaultNobleAes = require("@noble/ciphers/aes.js");

describe("encryptionService hardware AES-256-GCM backends", () => {
  afterEach(() => {
    jest.doMock("expo-crypto", () => defaultExpoCrypto);
    jest.doMock("@noble/ciphers/aes.js", () => defaultNobleAes);
    jest.dontMock("react-native");
    jest.restoreAllMocks();
    jest.resetModules();
  });

  it("uses native expo-crypto AES-GCM on native runtimes, caches imported keys, and interoperates with @noble/ciphers", async () => {
    jest.resetModules();
    const expoAes = createMockExpoAes();
    const nobleGcmSpy = jest.fn(gcm);
    jest.doMock("expo-crypto", () => expoAes);
    jest.doMock("@noble/ciphers/aes.js", () => ({ gcm: nobleGcmSpy }));

    const secureStore = require("expo-secure-store") as jest.Mocked<
      typeof SecureStore
    >;
    secureStore.getItemAsync.mockImplementation(async (name: string) => {
      if (name === KEY_NAME) return KEY_HEX;
      if (name === MARKER_NAME) return "this-device-only";
      return null;
    });

    const service =
      require("../src/services/encryptionService") as typeof import("../src/services/encryptionService");

    // Exercise empty plaintext, UTF-8, and multi-chunk (>6 KB) hex encoding.
    const samples = [
      "",
      "Olá DNSChat! \u{1F680}",
      "A".repeat(6500) + "çãõ-end",
    ];

    for (const sample of samples) {
      const envelope = await service.encryptString(sample);
      expect(envelope.startsWith("enc:v1:")).toBe(true);

      // Decrypt with the native backend.
      await expect(service.decryptString(envelope)).resolves.toBe(sample);

      // Verify bit-for-bit interoperability with @noble/ciphers (downgrade safety).
      const [, , nonceHex, cipherHex] = envelope.split(":");
      const decryptedByNoble = Buffer.from(
        gcm(hexToBytes(KEY_HEX), hexToBytes(nonceHex!)).decrypt(
          hexToBytes(cipherHex!),
        ),
      ).toString("utf8");
      expect(decryptedByNoble).toBe(sample);
    }

    // Encrypt with legacy @noble/ciphers and decrypt with native expo-crypto.
    const legacyNonce = Uint8Array.from({ length: 12 }, (_, i) => i + 1);
    const legacyCipher = gcm(hexToBytes(KEY_HEX), legacyNonce).encrypt(
      utf8ToBytes("legacy history payload"),
    );
    const legacyEnvelope = `enc:v1:${bytesToHex(legacyNonce)}:${bytesToHex(legacyCipher)}`;
    await expect(service.decryptString(legacyEnvelope)).resolves.toBe(
      "legacy history payload",
    );

    // Key import is cached across all operations; @noble was never invoked by the service.
    expect(expoAes.AESEncryptionKey.import).toHaveBeenCalledTimes(1);
    expect(expoAes.aesEncryptAsync).toHaveBeenCalledTimes(samples.length);
    expect(expoAes.aesDecryptAsync).toHaveBeenCalledTimes(samples.length + 1);
    expect(nobleGcmSpy).not.toHaveBeenCalled();

    // Tampered ciphertext fails authentication cleanly without falling back to @noble.
    const parts = legacyEnvelope.split(":");
    const tampered = Buffer.from(parts[3]!, "hex");
    tampered[0] = tampered[0]! ^ 0xff;
    await expect(
      service.decryptString(`enc:v1:${parts[2]}:${tampered.toString("hex")}`),
    ).rejects.toBeInstanceOf(service.EncryptionPayloadCorruptionError);
    expect(nobleGcmSpy).not.toHaveBeenCalled();
  });

  it("decrypts history encrypted under the secondary staged key via hardware AES", async () => {
    jest.resetModules();
    const expoAes = createMockExpoAes();
    jest.doMock("expo-crypto", () => expoAes);

    const secureStore = require("expo-secure-store") as jest.Mocked<
      typeof SecureStore
    >;
    secureStore.getItemAsync.mockImplementation(async (name: string) => {
      if (name === KEY_NAME) return KEY_HEX;
      if (name === STAGED_KEY_NAME) return OTHER_KEY_HEX;
      return null;
    });

    const service =
      require("../src/services/encryptionService") as typeof import("../src/services/encryptionService");

    const nonce = Uint8Array.from({ length: 12 }, (_, i) => i + 3);
    const cipherUnderOther = gcm(hexToBytes(OTHER_KEY_HEX), nonce).encrypt(
      utf8ToBytes("written under staged key"),
    );
    const envelope = `enc:v1:${bytesToHex(nonce)}:${bytesToHex(cipherUnderOther)}`;

    await expect(service.decryptString(envelope)).resolves.toBe(
      "written under staged key",
    );
    // Repeated decrypt reuses the cached secondary native key (2 total imports: primary + staged).
    await expect(service.decryptString(envelope)).resolves.toBe(
      "written under staged key",
    );
    expect(expoAes.AESEncryptionKey.import).toHaveBeenCalledTimes(2);
  });

  it("uses WebCrypto SubtleCrypto hardware AES-GCM on web runtimes and interoperates with @noble/ciphers", async () => {
    jest.resetModules();
    const nobleGcmSpy = jest.fn(gcm);
    jest.doMock("@noble/ciphers/aes.js", () => ({ gcm: nobleGcmSpy }));
    jest.doMock("react-native", () => ({ Platform: { OS: "web" } }));
    const webStore = new Map<string, string>([[KEY_NAME, KEY_HEX]]);
    Object.defineProperty(globalThis, "localStorage", {
      configurable: true,
      value: {
        getItem: (k: string) => webStore.get(k) ?? null,
        setItem: (k: string, v: string) => webStore.set(k, v),
      },
    });

    try {
      const service =
        require("../src/services/encryptionService") as typeof import("../src/services/encryptionService");

      const encrypted = await service.encryptString("web subtle payload");
      await expect(service.decryptString(encrypted)).resolves.toBe(
        "web subtle payload",
      );
      const [, , nonceHex, cipherHex] = encrypted.split(":");
      expect(
        Buffer.from(
          gcm(hexToBytes(KEY_HEX), hexToBytes(nonceHex!)).decrypt(
            hexToBytes(cipherHex!),
          ),
        ).toString("utf8"),
      ).toBe("web subtle payload");
      expect(nobleGcmSpy).not.toHaveBeenCalled();
    } finally {
      delete (globalThis as { localStorage?: unknown }).localStorage;
    }
  });

  it("falls back to @noble/ciphers when neither expo-crypto AES nor WebCrypto subtle is available", async () => {
    jest.resetModules();
    const originalCrypto = globalThis.crypto;
    const nobleGcmSpy = jest.fn(gcm);
    jest.doMock("@noble/ciphers/aes.js", () => ({ gcm: nobleGcmSpy }));
    Object.defineProperty(globalThis, "crypto", {
      configurable: true,
      value: {
        getRandomValues: (arr: Uint8Array) => {
          for (let i = 0; i < arr.length; i++) arr[i] = (i * 13 + 5) & 0xff;
          return arr;
        },
      },
    });

    try {
      const secureStore = require("expo-secure-store") as jest.Mocked<
        typeof SecureStore
      >;
      secureStore.getItemAsync.mockImplementation(async (name: string) => {
        if (name === KEY_NAME) return KEY_HEX;
        if (name === MARKER_NAME) return "this-device-only";
        return null;
      });

      const service =
        require("../src/services/encryptionService") as typeof import("../src/services/encryptionService");

      const encrypted = await service.encryptString("fallback payload");
      await expect(service.decryptString(encrypted)).resolves.toBe(
        "fallback payload",
      );
      expect(nobleGcmSpy).toHaveBeenCalledTimes(2);
    } finally {
      Object.defineProperty(globalThis, "crypto", {
        configurable: true,
        value: originalCrypto,
      });
    }
  });
});

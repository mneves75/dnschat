import * as SecureStore from "expo-secure-store";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as ExpoCrypto from "expo-crypto";
import { Platform } from "react-native";
import { gcm } from "@noble/ciphers/aes.js";
import { utf8ToBytes } from "@noble/hashes/utils.js";
import {
  ENCRYPTION_CONSTANTS,
  STORAGE_CONSTANTS,
} from "../constants/appConstants";
import { devWarn } from "../utils/devLog";

// SecureStore keys must be alphanumeric plus ., -, _ (no @ or /)
const KEY_STORAGE_KEY = "dnschat.encryption_key";
// Verified copy that holds the key while it is re-added as device-only (and
// where 4.4.5 left a moved key).
const STAGED_KEY_STORAGE_KEY = "dnschat.encryption_key.v2";
// Present once the key under KEY_STORAGE_KEY is known to be device-only.
const KEY_PROTECTION_MARKER = "dnschat.encryption_key.protection";
const DEVICE_ONLY_PROTECTION = "this-device-only";
const DEVICE_ONLY_KEY_OPTIONS = {
  keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
};
const ENCRYPTION_PREFIX = "enc:v1:";
const GCM_AUTH_TAG_LENGTH = 16;
const GCM_AUTH_TAG_BITS = GCM_AUTH_TAG_LENGTH * 8;
const HEX_CHUNK_BYTES = 2048;

const HEX_CHAR_HI = new Uint8Array(256);
const HEX_CHAR_LO = new Uint8Array(256);
const HEX_ALPHABET = "0123456789abcdef";
for (let i = 0; i < 256; i++) {
  HEX_CHAR_HI[i] = HEX_ALPHABET.charCodeAt(i >>> 4);
  HEX_CHAR_LO[i] = HEX_ALPHABET.charCodeAt(i & 0x0f);
}

const HEX_DECODE_LUT = new Int8Array(128).fill(-1);
for (let i = 0; i <= 9; i++) {
  HEX_DECODE_LUT[48 + i] = i;
}
for (let i = 0; i < 6; i++) {
  HEX_DECODE_LUT[65 + i] = 10 + i;
  HEX_DECODE_LUT[97 + i] = 10 + i;
}

type Uint8ArrayWithNativeHex = Uint8Array & {
  toHex?: () => string;
};
type Uint8ArrayConstructorWithNativeHex = Uint8ArrayConstructor & {
  fromHex?: (hex: string) => Uint8Array;
};

type ExpoAesBinding = {
  AESEncryptionKey: typeof ExpoCrypto.AESEncryptionKey;
  AESSealedData: typeof ExpoCrypto.AESSealedData;
  aesEncryptAsync: typeof ExpoCrypto.aesEncryptAsync;
  aesDecryptAsync: typeof ExpoCrypto.aesDecryptAsync;
};

type SubtleCryptoLike = {
  importKey(
    format: "raw",
    keyData: Uint8Array,
    algorithm: { name: "AES-GCM" },
    extractable: boolean,
    keyUsages: readonly ("encrypt" | "decrypt")[],
  ): Promise<unknown>;
  encrypt(
    algorithm: { name: "AES-GCM"; iv: Uint8Array; tagLength: number },
    key: unknown,
    data: Uint8Array,
  ): Promise<ArrayBuffer>;
  decrypt(
    algorithm: { name: "AES-GCM"; iv: Uint8Array; tagLength: number },
    key: unknown,
    data: Uint8Array,
  ): Promise<ArrayBuffer>;
};

type AesGcmBackend =
  | {
      kind: "expo";
      key: ExpoCrypto.AESEncryptionKey;
      binding: ExpoAesBinding;
    }
  | {
      kind: "subtle";
      key: unknown;
      subtle: SubtleCryptoLike;
    }
  | {
      kind: "noble";
      key: Uint8Array;
    };

const bytesToHex = (bytes: Uint8Array): string => {
  const nativeToHex = (bytes as Uint8ArrayWithNativeHex).toHex;
  if (typeof nativeToHex === "function") {
    return nativeToHex.call(bytes);
  }
  const len = bytes.length;
  if (len === 0) return "";
  const chunkSize = Math.min(len, HEX_CHUNK_BYTES);
  const codes: number[] = [];
  codes.length = chunkSize * 2;
  let out = "";
  for (let offset = 0; offset < len; offset += HEX_CHUNK_BYTES) {
    const end = Math.min(len, offset + HEX_CHUNK_BYTES);
    let j = 0;
    for (let i = offset; i < end; i++) {
      const byte = bytes[i]!;
      codes[j++] = HEX_CHAR_HI[byte]!;
      codes[j++] = HEX_CHAR_LO[byte]!;
    }
    if (j < codes.length) {
      codes.length = j;
    }
    out += String.fromCharCode(...codes);
  }
  return out;
};

const hexToBytes = (hex: string): Uint8Array => {
  const len = hex.length;
  if ((len & 1) !== 0) {
    throw new Error(`hex string expected, got unpadded hex of length ${len}`);
  }
  const nativeFromHex = (Uint8Array as Uint8ArrayConstructorWithNativeHex)
    .fromHex;
  if (typeof nativeFromHex === "function") {
    return nativeFromHex(hex);
  }
  const out = new Uint8Array(len >>> 1);
  for (let i = 0, j = 0; i < len; i += 2, j++) {
    const c1 = hex.charCodeAt(i);
    const c2 = hex.charCodeAt(i + 1);
    const hi = c1 < 128 ? (HEX_DECODE_LUT[c1] ?? -1) : -1;
    const lo = c2 < 128 ? (HEX_DECODE_LUT[c2] ?? -1) : -1;
    if (hi < 0 || lo < 0) {
      throw new Error("hex string expected, got non-hex character");
    }
    out[j] = (hi << 4) | lo;
  }
  return out;
};

export class EncryptionKeyCorruptionError extends Error {
  readonly code = "ENCRYPTION_KEY_CORRUPTION";

  constructor(
    message: string,
    public override readonly cause?: Error,
  ) {
    super(message);
    this.name = "EncryptionKeyCorruptionError";
  }
}

export class EncryptionKeyUnavailableError extends Error {
  readonly code = "ENCRYPTION_KEY_UNAVAILABLE";

  constructor(
    message: string,
    public override readonly cause?: Error,
  ) {
    super(message);
    this.name = "EncryptionKeyUnavailableError";
  }
}

export class EncryptionPayloadCorruptionError extends Error {
  readonly code = "ENCRYPTION_PAYLOAD_CORRUPTION";

  constructor(
    message: string,
    public override readonly cause?: Error,
  ) {
    super(message);
    this.name = "EncryptionPayloadCorruptionError";
  }
}

export class EncryptionBackendUnavailableError extends Error {
  readonly code = "ENCRYPTION_BACKEND_UNAVAILABLE";

  constructor(
    message: string,
    public override readonly cause?: Error,
  ) {
    super(message);
    this.name = "EncryptionBackendUnavailableError";
  }
}

// Match only exact, end-anchored AES-GCM authentication tag failure signatures
// from real platform providers (iOS CryptoKit error 3 / authenticationFailure,
// Android Conscrypt/JCA/BouncyCastle AEADBadTagException, @noble/ciphers
// "aes-gcm: invalid tag", and Node crypto test harness). Never match partial
// substrings that could catch operational/configuration/initialization errors.
const CONFIRMED_EXPO_AUTH_FAILURE_RE =
  /(?:\(CryptoKit\.CryptoKitError\s+\S+\s+3\.?\)|(?:^|:\s+)(?:CryptoKit\.CryptoKitError\.authenticationFailure|(?:javax\.crypto\.)?AEADBadTagException|Tag mismatch!?|mac check in GCM failed|Unsupported state or unable to authenticate data)|:OPENSSL_internal:BAD_DECRYPT)$/i;
const CONFIRMED_NOBLE_AUTH_FAILURE_RE =
  /^(?:(?:aes-gcm:\s*)?invalid tag|Unsupported state or unable to authenticate data)$/i;

const getErrorMessageText = (error: unknown): string => {
  if (error instanceof Error) return error.message;
  if (
    typeof error === "object" &&
    error !== null &&
    typeof (error as { message?: unknown }).message === "string"
  ) {
    return (error as { message: string }).message;
  }
  return String(error ?? "");
};

const isConfirmedAesGcmAuthFailure = (
  backendKind: AesGcmBackend["kind"],
  error: unknown,
): boolean => {
  if (backendKind === "subtle") {
    return (
      typeof error === "object" &&
      error !== null &&
      (error as { name?: unknown }).name === "OperationError"
    );
  }
  const message = getErrorMessageText(error).trim();
  if (backendKind === "noble") {
    return CONFIRMED_NOBLE_AUTH_FAILURE_RE.test(message);
  }
  return CONFIRMED_EXPO_AUTH_FAILURE_RE.test(message);
};

let cachedKey: Uint8Array | null = null;
// A second, different key found on the device: an older build made a new one
// while a move was unfinished. History from before that still needs it.
let otherStoredKey: string | null = null;
let cachedOtherKey: Uint8Array | null = null;
// Cache only confirmed hardware key imports or permanent hardware API absence.
// Transient import errors stay uncached so subsequent calls retry hardware AES.
const cachedBackendByKey = new WeakMap<Uint8Array, AesGcmBackend>();
const inFlightImportByKey = new WeakMap<Uint8Array, Promise<AesGcmBackend>>();
// Concurrent callers share one read flight, so key protection never interleaves
// with itself. Creation has its own flight: a reader never receives a new key,
// and a writer never inherits a reader's missing-key error. Modeled in
// specs/tla/EncryptionKeyProtection.tla.
const keyLoadFlights: {
  readProtectInFlight: Promise<string | null> | null;
  createKeyInFlight: Promise<Uint8Array> | null;
} = {
  readProtectInFlight: null,
  createKeyInFlight: null,
};
let cachedEncoder: TextEncoder | null = null;
let cachedDecoder: TextDecoder | null = null;
let warnedWebKeyPersisted = false;

const getRandomBytes = async (size: number): Promise<Uint8Array> => {
  try {
    if (
      typeof crypto !== "undefined" &&
      typeof crypto.getRandomValues === "function"
    ) {
      const bytes = new Uint8Array(size);
      crypto.getRandomValues(bytes);
      return bytes;
    }
  } catch {}

  try {
    const bytes = new Uint8Array(size);
    ExpoCrypto.getRandomValues(bytes);
    return bytes;
  } catch {}

  return ExpoCrypto.getRandomBytesAsync(size);
};

const isWebRuntime = (): boolean => Platform.OS === "web";

const getExpoAesBinding = (): ExpoAesBinding | null => {
  if (isWebRuntime()) return null;
  if (
    typeof ExpoCrypto.AESEncryptionKey?.import === "function" &&
    typeof ExpoCrypto.AESSealedData?.fromParts === "function" &&
    typeof ExpoCrypto.aesEncryptAsync === "function" &&
    typeof ExpoCrypto.aesDecryptAsync === "function"
  ) {
    return {
      AESEncryptionKey: ExpoCrypto.AESEncryptionKey,
      AESSealedData: ExpoCrypto.AESSealedData,
      aesEncryptAsync: ExpoCrypto.aesEncryptAsync,
      aesDecryptAsync: ExpoCrypto.aesDecryptAsync,
    };
  }
  return null;
};

const getSubtleCrypto = (): SubtleCryptoLike | null => {
  if (!isWebRuntime()) return null;
  try {
    const subtle = (globalThis.crypto as { subtle?: unknown } | undefined)
      ?.subtle as Partial<SubtleCryptoLike> | undefined;
    if (
      subtle &&
      typeof subtle.importKey === "function" &&
      typeof subtle.encrypt === "function" &&
      typeof subtle.decrypt === "function"
    ) {
      return subtle as SubtleCryptoLike;
    }
  } catch {}
  return null;
};

const resolveAesGcmBackend = (keyBytes: Uint8Array): Promise<AesGcmBackend> => {
  const cached = cachedBackendByKey.get(keyBytes);
  if (cached) return Promise.resolve(cached);

  const inFlight = inFlightImportByKey.get(keyBytes);
  if (inFlight) return inFlight;

  // Prefer hardware-accelerated, constant-time AES-256-GCM off the JS thread:
  // CryptoKit (iOS) / Conscrypt JCA (Android) via expo-crypto, or WebCrypto
  // SubtleCrypto on web. Fall back to @noble/ciphers only when neither
  // hardware backend is available (e.g. insecure HTTP web preview).
  const resolution = (async (): Promise<AesGcmBackend> => {
    let sawTransientImportError = false;

    const expoBinding = getExpoAesBinding();
    if (expoBinding) {
      try {
        const nativeKey = await expoBinding.AESEncryptionKey.import(keyBytes);
        const backend: AesGcmBackend = {
          kind: "expo",
          key: nativeKey,
          binding: expoBinding,
        };
        cachedBackendByKey.set(keyBytes, backend);
        return backend;
      } catch (error) {
        sawTransientImportError = true;
        devWarn(
          "[EncryptionService] Native AES key import unavailable; falling back",
          error,
        );
      }
    }

    const subtle = getSubtleCrypto();
    if (subtle) {
      try {
        const webKey = await subtle.importKey(
          "raw",
          keyBytes,
          { name: "AES-GCM" },
          false,
          ["encrypt", "decrypt"],
        );
        const backend: AesGcmBackend = { kind: "subtle", key: webKey, subtle };
        cachedBackendByKey.set(keyBytes, backend);
        return backend;
      } catch (error) {
        sawTransientImportError = true;
        devWarn(
          "[EncryptionService] WebCrypto AES key import unavailable; falling back",
          error,
        );
      }
    }

    const fallback: AesGcmBackend = { kind: "noble", key: keyBytes };
    if (!sawTransientImportError) {
      cachedBackendByKey.set(keyBytes, fallback);
    }
    return fallback;
  })();

  const settled = resolution.then(
    (backend) => {
      if (inFlightImportByKey.get(keyBytes) === settled) {
        inFlightImportByKey.delete(keyBytes);
      }
      return backend;
    },
    (error) => {
      if (inFlightImportByKey.get(keyBytes) === settled) {
        inFlightImportByKey.delete(keyBytes);
      }
      throw error;
    },
  );
  inFlightImportByKey.set(keyBytes, settled);
  return settled;
};

const encryptWithBackend = async (
  keyBytes: Uint8Array,
  nonce: Uint8Array,
  plaintextBytes: Uint8Array,
): Promise<Uint8Array> => {
  const backend = await resolveAesGcmBackend(keyBytes);
  if (backend.kind === "expo") {
    try {
      const sealed = await backend.binding.aesEncryptAsync(
        plaintextBytes,
        backend.key,
        {
          nonce: { bytes: nonce },
        },
      );
      return await sealed.ciphertext({ includeTag: true });
    } catch (error) {
      cachedBackendByKey.delete(keyBytes);
      const cause = error instanceof Error ? error : new Error(String(error));
      throw new EncryptionBackendUnavailableError(
        "Native AES-GCM encryption backend failed",
        cause,
      );
    }
  }
  if (backend.kind === "subtle") {
    try {
      const encrypted = await backend.subtle.encrypt(
        { name: "AES-GCM", iv: nonce, tagLength: GCM_AUTH_TAG_BITS },
        backend.key,
        plaintextBytes,
      );
      return new Uint8Array(encrypted);
    } catch (error) {
      cachedBackendByKey.delete(keyBytes);
      const cause = error instanceof Error ? error : new Error(String(error));
      throw new EncryptionBackendUnavailableError(
        "WebCrypto AES-GCM encryption backend failed",
        cause,
      );
    }
  }
  return gcm(backend.key, nonce).encrypt(plaintextBytes);
};

const decryptWithBackend = async (
  keyBytes: Uint8Array,
  nonce: Uint8Array,
  cipherBytes: Uint8Array,
): Promise<Uint8Array> => {
  const backend = await resolveAesGcmBackend(keyBytes);
  if (backend.kind === "expo") {
    // Constructing SealedData happens before authentication; any error here is
    // strictly operational and must never trigger destructive payload recovery.
    let sealed: ExpoCrypto.AESSealedData;
    try {
      sealed = backend.binding.AESSealedData.fromParts(
        nonce,
        cipherBytes,
        GCM_AUTH_TAG_LENGTH,
      );
    } catch (error) {
      cachedBackendByKey.delete(keyBytes);
      const cause = error instanceof Error ? error : new Error(String(error));
      throw new EncryptionBackendUnavailableError(
        "AES-GCM sealed-data construction unavailable",
        cause,
      );
    }
    try {
      return await backend.binding.aesDecryptAsync(sealed, backend.key, {
        output: "bytes",
      });
    } catch (error) {
      const cause = error instanceof Error ? error : new Error(String(error));
      if (isConfirmedAesGcmAuthFailure("expo", error)) {
        throw new EncryptionPayloadCorruptionError(
          "Failed to decrypt encrypted payload",
          cause,
        );
      }
      cachedBackendByKey.delete(keyBytes);
      throw new EncryptionBackendUnavailableError(
        "AES-GCM decryption backend unavailable",
        cause,
      );
    }
  }
  try {
    if (backend.kind === "subtle") {
      const decrypted = await backend.subtle.decrypt(
        { name: "AES-GCM", iv: nonce, tagLength: GCM_AUTH_TAG_BITS },
        backend.key,
        cipherBytes,
      );
      return new Uint8Array(decrypted);
    }
    return gcm(backend.key, nonce).decrypt(cipherBytes);
  } catch (error) {
    const cause = error instanceof Error ? error : new Error(String(error));
    if (isConfirmedAesGcmAuthFailure(backend.kind, error)) {
      throw new EncryptionPayloadCorruptionError(
        "Failed to decrypt encrypted payload",
        cause,
      );
    }
    if (backend.kind !== "noble") {
      cachedBackendByKey.delete(keyBytes);
    }
    throw new EncryptionBackendUnavailableError(
      "AES-GCM decryption backend unavailable",
      cause,
    );
  }
};

const encodeUtf8 = (text: string): Uint8Array => {
  try {
    if (typeof TextEncoder !== "undefined") {
      cachedEncoder = cachedEncoder ?? new TextEncoder();
      return cachedEncoder.encode(text);
    }
  } catch {}
  return utf8ToBytes(text);
};

const getKeyStorageName = (): string =>
  isWebRuntime() ? "web fallback key storage" : "SecureStore";

const getWebStoredKey = (): string | null => {
  if (!isWebRuntime()) return null;
  try {
    const localStorage = globalThis.localStorage;
    if (!localStorage || typeof localStorage.getItem !== "function")
      return null;
    return localStorage.getItem(KEY_STORAGE_KEY);
  } catch (error) {
    devWarn(
      "[EncryptionService] Failed to read web fallback key storage",
      error,
    );
    return null;
  }
};

const setWebStoredKey = (key: string): boolean => {
  if (!isWebRuntime()) return false;
  try {
    const localStorage = globalThis.localStorage;
    if (!localStorage || typeof localStorage.setItem !== "function")
      return false;
    localStorage.setItem(KEY_STORAGE_KEY, key);
    if (!warnedWebKeyPersisted) {
      warnedWebKeyPersisted = true;
      // Web preview stores the key in same-origin browser storage, which is not a
      // secure production at-rest boundary (see SECURITY.md / docs/data-inventory.md).
      // Surface this at runtime so it is never silently treated as native SecureStore.
      devWarn(
        "[EncryptionService] Web preview persists the encryption key in browser storage; this is not a secure at-rest boundary.",
      );
    }
    return true;
  } catch (error) {
    devWarn(
      "[EncryptionService] Failed to persist web fallback key storage",
      error,
    );
    return false;
  }
};

const decodeStoredKey = (stored: string): Uint8Array => {
  let decoded: Uint8Array;
  try {
    decoded = hexToBytes(stored);
  } catch (error) {
    const cause = error instanceof Error ? error : new Error(String(error));
    devWarn(
      "[EncryptionService] Stored key is malformed; preserving existing key material",
      cause,
    );
    throw new EncryptionKeyCorruptionError(
      "Stored encryption key is malformed",
      cause,
    );
  }

  if (decoded.length !== ENCRYPTION_CONSTANTS.KEY_LENGTH) {
    const cause = new Error(`Stored key has invalid length: ${decoded.length}`);
    devWarn(
      "[EncryptionService] Stored key has invalid length; preserving existing key material",
      cause,
    );
    throw new EncryptionKeyCorruptionError(
      "Stored encryption key has invalid length",
      cause,
    );
  }

  return decoded;
};

const decodeUtf8 = (payload: Uint8Array): string => {
  try {
    if (typeof TextDecoder !== "undefined") {
      cachedDecoder = cachedDecoder ?? new TextDecoder();
      return cachedDecoder.decode(payload);
    }
  } catch {}
  let out = "";
  for (const byte of payload) {
    out += String.fromCharCode(byte);
  }
  return out;
};

const generateAndPersistKey = async (): Promise<Uint8Array> => {
  // A restored device-only key can be absent while its ciphertext survives.
  // Never replace that key or classify its history as corrupt. Backups also
  // belong to the original key; leave them intact even if their wrapper is bad.
  let payloads: (string | null)[];
  try {
    payloads = await Promise.all([
      AsyncStorage.getItem(STORAGE_CONSTANTS.CHATS_KEY),
      AsyncStorage.getItem(STORAGE_CONSTANTS.LOGS_KEY),
      AsyncStorage.getItem(STORAGE_CONSTANTS.CHAT_BACKUP_KEY),
      AsyncStorage.getItem(STORAGE_CONSTANTS.LOGS_BACKUP_KEY),
    ]);
  } catch {
    throw new EncryptionKeyUnavailableError(
      "Existing encrypted storage cannot be checked",
    );
  }
  const [chats, logs, chatBackup, logsBackup] = payloads;
  if (
    chats?.startsWith(ENCRYPTION_PREFIX) ||
    logs?.startsWith(ENCRYPTION_PREFIX) ||
    chatBackup ||
    logsBackup
  ) {
    throw new EncryptionKeyUnavailableError(
      "Encryption key is missing for existing history",
    );
  }
  const generated = await getRandomBytes(ENCRYPTION_CONSTANTS.KEY_LENGTH);
  const encoded = bytesToHex(generated);

  if (isWebRuntime()) {
    if (!setWebStoredKey(encoded)) {
      devWarn(
        "[EncryptionService] Web key fallback is session-only because localStorage is unavailable",
      );
    }
    cachedKey = generated;
    return generated;
  }

  // THIS_DEVICE_ONLY keeps the key out of iCloud/device backups, preserving the
  // key/ciphertext separation: chat payloads live in AsyncStorage (which IS
  // backed up), so the key must never travel with them.
  await SecureStore.setItemAsync(
    KEY_STORAGE_KEY,
    encoded,
    DEVICE_ONLY_KEY_OPTIONS,
  );
  try {
    await markKeyProtected();
  } catch (error) {
    // Without the marker the next launch re-adds the same key; nothing is lost.
    devWarn("[EncryptionService] Key protection marker deferred", error);
  }
  cachedKey = generated;
  return generated;
};

const markKeyProtected = (): Promise<void> =>
  SecureStore.setItemAsync(
    KEY_PROTECTION_MARKER,
    DEVICE_ONLY_PROTECTION,
    DEVICE_ONLY_KEY_OPTIONS,
  );

const storeAndVerify = async (
  name: string,
  value: string,
): Promise<boolean> => {
  await SecureStore.setItemAsync(name, value, DEVICE_ONLY_KEY_OPTIONS);
  return (await SecureStore.getItemAsync(name)) === value;
};

// Keys written before 4.3.6 used the library default accessibility, which a
// backup restores onto another device, and expo-secure-store answers a
// duplicate item by replacing only its value. So the key is re-added under its
// own name: copy it to the staging entry and read it back, delete the original,
// add it again as device-only and read it back, record the marker, then drop
// the copy. Older builds keep reading the same name. At every step the key
// exists in at least one verified entry, and any failure is finished by a later
// launch.
const protectKey = async (
  encoded: string,
  originalPresent: boolean,
  staged: string | null,
): Promise<void> => {
  try {
    if (originalPresent) {
      if (
        staged !== encoded &&
        !(await storeAndVerify(STAGED_KEY_STORAGE_KEY, encoded))
      ) {
        devWarn("[EncryptionService] Staged key copy did not read back");
        return;
      }
      await SecureStore.deleteItemAsync(KEY_STORAGE_KEY);
    }
    if (!(await addDeviceOnlyKey(encoded))) {
      return;
    }
    await markKeyProtected();
    await SecureStore.deleteItemAsync(STAGED_KEY_STORAGE_KEY);
  } catch (error) {
    devWarn(
      "[EncryptionService] Key protection deferred to next launch",
      error,
    );
  }
};

// Re-adds the key under its own name as device-only. If that fails, the name
// is written back with the default accessibility so an older build installed
// before the next launch still finds this key instead of generating another.
const addDeviceOnlyKey = async (encoded: string): Promise<boolean> => {
  try {
    if (await storeAndVerify(KEY_STORAGE_KEY, encoded)) return true;
  } catch (error) {
    devWarn("[EncryptionService] Device-only key re-add failed", error);
  }
  await SecureStore.setItemAsync(KEY_STORAGE_KEY, encoded);
  return false;
};

// Returns the stored key, finishing its device-only protection on the way.
const readKeyProtectingIt = async (): Promise<string | null> => {
  if (isWebRuntime()) return getWebStoredKey();
  const [stored, staged] = await Promise.all([
    SecureStore.getItemAsync(KEY_STORAGE_KEY),
    SecureStore.getItemAsync(STAGED_KEY_STORAGE_KEY),
  ]);
  if (stored === null) {
    if (staged === null) return null;
    // Stopped after deleting the original, or moved there by 4.4.5.
    decodeStoredKey(staged);
    await protectKey(staged, false, staged);
    return staged;
  }
  // Validate first so corrupt key material is preserved, never copied.
  decodeStoredKey(stored);
  if (staged !== null && staged !== stored) {
    // Two different keys (a downgrade during an interrupted move). Either may
    // be the one some history needs, so neither is overwritten or deleted, and
    // decryptString tries both.
    devWarn(
      "[EncryptionService] Staged key differs from stored key; leaving both",
    );
    otherStoredKey = staged;
    cachedOtherKey = null;
    return stored;
  }
  if (
    staged === null &&
    (await SecureStore.getItemAsync(KEY_PROTECTION_MARKER)) ===
      DEVICE_ONLY_PROTECTION
  ) {
    return stored;
  }
  await protectKey(stored, true, staged);
  return stored;
};

const readKeyProtectingItSingleFlight = async (): Promise<string | null> => {
  if (keyLoadFlights.readProtectInFlight) {
    return keyLoadFlights.readProtectInFlight;
  }
  const flight = (async () => {
    try {
      return await readKeyProtectingIt();
    } catch (error) {
      if (error instanceof EncryptionKeyCorruptionError) throw error;
      const cause = error instanceof Error ? error : new Error(String(error));
      devWarn(
        `[EncryptionService] Failed to read key from ${getKeyStorageName()}`,
        cause,
      );
      throw new EncryptionKeyUnavailableError(
        "Encryption key is unavailable",
        cause,
      );
    }
  })();
  keyLoadFlights.readProtectInFlight = flight;
  try {
    return await flight;
  } finally {
    if (keyLoadFlights.readProtectInFlight === flight) {
      keyLoadFlights.readProtectInFlight = null;
    }
  }
};

const createKeySingleFlight = async (): Promise<Uint8Array> => {
  if (cachedKey) return cachedKey;
  if (keyLoadFlights.createKeyInFlight) {
    return keyLoadFlights.createKeyInFlight;
  }
  const flight = (async () => {
    if (cachedKey) return cachedKey;
    try {
      return await generateAndPersistKey();
    } catch (error) {
      if (error instanceof EncryptionKeyUnavailableError) throw error;
      devWarn(
        `[EncryptionService] Failed to persist key in ${getKeyStorageName()}`,
        error,
      );
      throw new Error("Encryption key could not be persisted");
    }
  })();
  keyLoadFlights.createKeyInFlight = flight;
  try {
    return await flight;
  } finally {
    if (keyLoadFlights.createKeyInFlight === flight) {
      keyLoadFlights.createKeyInFlight = null;
    }
  }
};

const loadEncryptionKey = async (allowCreation = true): Promise<Uint8Array> => {
  if (cachedKey) return cachedKey;

  const stored = await readKeyProtectingItSingleFlight();
  // A concurrent first writer may have finished creating and caching the key
  // while our read flight was settling; never generate a second key over it.
  if (cachedKey) return cachedKey;

  if (stored !== null) {
    const decoded = decodeStoredKey(stored);
    cachedKey = decoded;
    return decoded;
  }

  if (!allowCreation) {
    throw new EncryptionKeyUnavailableError(
      "Encryption key is missing for existing history",
    );
  }

  return createKeySingleFlight();
};

export const isEncryptedPayload = (value: string): boolean =>
  typeof value === "string" && value.startsWith(ENCRYPTION_PREFIX);

export const encryptString = async (plaintext: string): Promise<string> => {
  // Every payload gets a fresh random nonce. AES-GCM nonce reuse under one key
  // is catastrophic (it leaks the authentication key, not just plaintext), so
  // there is deliberately no branch here that can produce a constant nonce.
  // The key load and the nonce do not depend on each other, so they run
  // together rather than making every write wait for both in turn.
  const [key, nonce] = await Promise.all([
    loadEncryptionKey(),
    getRandomBytes(ENCRYPTION_CONSTANTS.IV_LENGTH),
  ]);
  const cipher = await encryptWithBackend(key, nonce, encodeUtf8(plaintext));
  return `${ENCRYPTION_PREFIX}${bytesToHex(nonce)}:${bytesToHex(cipher)}`;
};

const decryptWithEitherKey = async (
  key: Uint8Array,
  nonce: Uint8Array,
  cipher: Uint8Array,
): Promise<Uint8Array> => {
  try {
    return await decryptWithBackend(key, nonce, cipher);
  } catch (error) {
    if (
      !(error instanceof EncryptionPayloadCorruptionError) ||
      otherStoredKey === null
    ) {
      throw error;
    }
    cachedOtherKey = cachedOtherKey ?? decodeStoredKey(otherStoredKey);
    return decryptWithBackend(cachedOtherKey, nonce, cipher);
  }
};

export const decryptString = async (payload: string): Promise<string> => {
  if (!payload.startsWith(ENCRYPTION_PREFIX)) {
    throw new EncryptionPayloadCorruptionError(
      "Invalid encrypted payload format",
    );
  }

  // Key availability takes precedence over envelope corruption: without the
  // key, recovery must not overwrite an earlier backup or remove ciphertext.
  const key = await loadEncryptionKey(false);
  const remainder = payload.slice(ENCRYPTION_PREFIX.length);
  const fields = remainder.split(":");
  if (fields.length !== 2) {
    throw new EncryptionPayloadCorruptionError(
      "Invalid encrypted payload format",
    );
  }

  const [nonceHex, cipherHex] = fields;
  if (!nonceHex || !cipherHex) {
    throw new EncryptionPayloadCorruptionError(
      "Invalid encrypted payload format",
    );
  }

  let nonce: Uint8Array;
  let cipher: Uint8Array;
  try {
    nonce = hexToBytes(nonceHex);
    cipher = hexToBytes(cipherHex);
  } catch (error) {
    const cause = error instanceof Error ? error : new Error(String(error));
    throw new EncryptionPayloadCorruptionError(
      "Encrypted payload contains invalid hexadecimal data",
      cause,
    );
  }

  if (nonce.length !== ENCRYPTION_CONSTANTS.IV_LENGTH) {
    throw new EncryptionPayloadCorruptionError(
      `Encrypted payload nonce must be ${ENCRYPTION_CONSTANTS.IV_LENGTH} bytes`,
    );
  }
  if (cipher.length < GCM_AUTH_TAG_LENGTH) {
    throw new EncryptionPayloadCorruptionError(
      `Encrypted payload ciphertext must include at least the ${GCM_AUTH_TAG_LENGTH}-byte authentication tag`,
    );
  }

  try {
    return decodeUtf8(await decryptWithEitherKey(key, nonce, cipher));
  } catch (error) {
    if (
      error instanceof EncryptionPayloadCorruptionError ||
      error instanceof EncryptionBackendUnavailableError ||
      error instanceof EncryptionKeyCorruptionError ||
      error instanceof EncryptionKeyUnavailableError
    ) {
      throw error;
    }
    const cause = error instanceof Error ? error : new Error(String(error));
    throw new EncryptionPayloadCorruptionError(
      "Failed to decrypt encrypted payload",
      cause,
    );
  }
};

export const decryptIfEncrypted = async (payload: string): Promise<string> => {
  if (!isEncryptedPayload(payload)) {
    return payload;
  }
  return decryptString(payload);
};

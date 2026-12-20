jest.mock("react-native", () => {
  const actual = jest.requireActual("react-native");
  return {
    ...actual,
    AppState: {
      addEventListener: jest.fn(() => ({ remove: jest.fn() })),
    },
  };
});

import { DNSService } from "../src/services/dnsService";
import { DNSLogService } from "../src/services/dnsLogService";
import { nativeDNS, DNSError, DNSErrorType } from "../modules/dns-native";
import {
  sanitizeDNSMessage,
  composeDNSQueryName,
} from "../src/services/dnsService";
import { DNS_CONSTANTS } from "../modules/dns-native/constants";

jest.mock("../modules/dns-native", () => {
  const actual = jest.requireActual("../modules/dns-native");
  return {
    ...actual,
    nativeDNS: {
      queryTXT: jest.fn(),
      queryTXTUDP: jest.fn(),
      queryTXTTCP: jest.fn(),
      parseMultiPartResponse: jest.fn((records: string[]) => records.join("")),
      isAvailable: jest.fn().mockResolvedValue({
        available: true,
        platform: "ios",
        supportsCustomServer: true,
        supportsAsyncQuery: true,
      }),
    },
  };
});

const mockedNativeDNS = nativeDNS as jest.Mocked<typeof nativeDNS>;
type DNSServiceInternals = {
  performNativeUDPQuery: (
    queryName: string,
    server: string,
    port: number,
    allowExperimental: boolean,
  ) => Promise<string[]>;
};
const dnsServiceInternals = DNSService as unknown as DNSServiceInternals;

describe("DNSService native retry integration", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(DNSLogService, "startQuery").mockReturnValue("query-1");
    jest.spyOn(DNSLogService, "addLog").mockImplementation(() => undefined);
    jest
      .spyOn(DNSLogService, "logMethodFailure")
      .mockImplementation(() => undefined);
    jest
      .spyOn(DNSLogService, "logFallback")
      .mockImplementation(() => undefined);
    jest.spyOn(DNSLogService, "endQuery").mockResolvedValue(undefined);
  });
  afterEach(() => {
    DNSService.destroyBackgroundListener();
  });

  it("falls back to UDP when native DNS reports missing TXT records", async () => {
    mockedNativeDNS.queryTXT.mockRejectedValueOnce(
      new DNSError(DNSErrorType.INVALID_RESPONSE, "No TXT records found"),
    );
    mockedNativeDNS.queryTXTUDP.mockResolvedValueOnce(["Hello from UDP"]);

    const udpSpy = jest
      .spyOn(dnsServiceInternals, "performNativeUDPQuery")
      .mockResolvedValue(["Hello from UDP"]);

    const result = await DNSService.queryLLM("test fallback", "ch.at", false);

    expect(mockedNativeDNS.queryTXT).toHaveBeenCalledTimes(1);
    expect(mockedNativeDNS.queryTXTUDP).toHaveBeenCalledTimes(1);
    expect(udpSpy).not.toHaveBeenCalled();
    expect(result).toBe("Hello from UDP");
  });

  it("composes the query name in TypeScript and passes it to native as-is", async () => {
    // `jest.clearAllMocks()` does not clear queued `mockResolvedValueOnce` entries,
    // so make this test explicitly independent of prior test setup.
    mockedNativeDNS.queryTXT.mockReset();
    mockedNativeDNS.queryTXT.mockResolvedValueOnce(["Hello from native"]);

    const message = "Hello DNS World";
    const targetServer = "ch.at";
    const label = sanitizeDNSMessage(message);
    const expectedQueryName = composeDNSQueryName(label, targetServer);
    const fixedNow = 1_800_000_000_000;
    const nowSpy = jest.spyOn(Date, "now").mockReturnValue(fixedNow);

    const result = await DNSService.queryLLM(message, targetServer, false);
    nowSpy.mockRestore();

    expect(result).toBe("Hello from native");
    expect(mockedNativeDNS.queryTXT).toHaveBeenCalledTimes(1);
    expect(mockedNativeDNS.queryTXT).toHaveBeenCalledWith(
      targetServer,
      expectedQueryName,
      53, // ch.at uses standard DNS port
      fixedNow + DNS_CONSTANTS.QUERY_TIMEOUT_MS,
    );
  });

  it("falls back to UDP when native reports a per-rung deadline timeout before the overall query budget expires", async () => {
    mockedNativeDNS.queryTXT.mockReset();
    mockedNativeDNS.queryTXTUDP.mockReset();
    const fixedNow = 1_800_000_000_000;
    const nowSpy = jest.spyOn(Date, "now").mockReturnValue(fixedNow);
    try {
      mockedNativeDNS.queryTXT.mockRejectedValueOnce(
        new DNSError(DNSErrorType.TIMEOUT, "native deadline exceeded"),
      );
      mockedNativeDNS.queryTXTUDP.mockResolvedValueOnce([
        "Recovered via UDP after native timeout",
      ]);

      const result = await DNSService.queryLLM(
        "timeout fallback",
        "ch.at",
        false,
      );

      expect(mockedNativeDNS.queryTXT).toHaveBeenCalledTimes(1);
      expect(mockedNativeDNS.queryTXTUDP).toHaveBeenCalledTimes(1);
      expect(result).toBe("Recovered via UDP after native timeout");
    } finally {
      nowSpy.mockRestore();
    }
  });
});

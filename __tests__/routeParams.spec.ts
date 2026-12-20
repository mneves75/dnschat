import { normalizeRouteParam } from "../src/utils/routeParams";

describe("route params", () => {
  describe("normalizeRouteParam", () => {
    it("returns null for empty values", () => {
      expect(normalizeRouteParam(undefined)).toBeNull();
      expect(normalizeRouteParam("")).toBeNull();
      expect(normalizeRouteParam(["", " "])).toBeNull();
    });

    it("returns trimmed strings for valid values", () => {
      expect(normalizeRouteParam(" chat-1 ")).toBe("chat-1");
      expect(normalizeRouteParam(["chat-2"])).toBe("chat-2");
      expect(normalizeRouteParam(["", "chat-3"])).toBe("chat-3");
    });
  });
});

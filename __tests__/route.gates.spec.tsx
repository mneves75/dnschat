import React from "react";
import { act } from "react-test-renderer";
import type { ReactTestRenderer } from "react-test-renderer";
import DevLogsRoute from "../app/dev/logs";
import { createWithSuppressedWarnings } from "./utils/reactTestRenderer";

jest.mock("expo-router", () => ({ Stack: { Screen: () => null } }));
jest.mock("../src/i18n", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
jest.mock("../src/navigation/screens/Logs", () => ({ Logs: () => "logs" }));
jest.mock("../src/navigation/screens/NotFound", () => ({
  NotFound: () => "not-found",
}));

const globals = globalThis as { __DEV__?: boolean };
const originalDev = globals.__DEV__;
afterEach(() => {
  if (originalDev === undefined) delete globals.__DEV__;
  else globals.__DEV__ = originalDev;
});

it.each([
  [true, "logs"],
  [false, "not-found"],
])("dev logs route with __DEV__=%s shows %s", async (dev, expected) => {
  globals.__DEV__ = dev;
  let tree: ReactTestRenderer;
  await act(async () => {
    tree = createWithSuppressedWarnings(<DevLogsRoute />);
  });
  expect(JSON.stringify(tree!.toJSON())).toContain(expected);
  act(() => tree!.unmount());
});

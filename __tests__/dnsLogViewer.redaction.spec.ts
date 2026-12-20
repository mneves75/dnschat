import fs from "node:fs";

describe("DNS log UI redaction policy", () => {
  it("does not render stored query or response payload fields directly", () => {
    const logsScreen = fs.readFileSync(
      "src/navigation/screens/Logs.tsx",
      "utf8",
    );

    expect(logsScreen).not.toContain("{item.chatTitle || item.query");
    expect(logsScreen).not.toContain("{item.response ||");
    expect(logsScreen).toContain('t("screen.logs.labels.redactedQuery")');
    expect(logsScreen).toContain('t("screen.logs.labels.redactedResponse")');
    expect(logsScreen).toContain('t("screen.logs.accessibility.rowLabel"');
    expect(logsScreen).toContain("screen.logs.alerts.clearErrorTitle");
    expect(logsScreen).toContain("screen.logs.alerts.clearErrorMessage");
  });
});

import fs from "node:fs";

// iOS 27 asserts at launch unless the app adopts the scene life cycle, and
// ExpoAppSceneDelegate aborts unless the app delegate provides the factory.
describe("iOS scene lifecycle", () => {
  const appDelegate = fs.readFileSync("ios/DNSChat/AppDelegate.swift", "utf8");
  const infoPlist = fs.readFileSync("ios/DNSChat/Info.plist", "utf8");

  it("declares a single-window scene backed by SceneDelegate", () => {
    expect(infoPlist).toContain("<key>UIApplicationSceneManifest</key>");
    expect(infoPlist).toMatch(
      /<key>UIApplicationSupportsMultipleScenes<\/key>\s*<false\/>/,
    );
    expect(infoPlist).toContain("$(PRODUCT_MODULE_NAME).SceneDelegate");
  });

  it("lets Expo's scene delegate own the window and React Native startup", () => {
    expect(appDelegate).toMatch(
      /@objc\(SceneDelegate\)\s*class SceneDelegate: ExpoAppSceneDelegate/,
    );
    expect(appDelegate).toContain(
      "class AppDelegate: ExpoAppDelegate, ExpoReactNativeFactoryProvider",
    );
    expect(appDelegate).not.toContain("startReactNative(");
  });
});

#!/usr/bin/env node

/**
 * Opens the release APK on a running emulator and walks the main screens.
 *
 * A build can compile, pass every test and still open on an error screen, so this
 * drives the installed app through its test IDs and keeps a screenshot per step.
 * It needs no network: no message is sent.
 *
 * Usage: node scripts/android-smoke.js <signed.apk> <screenshot dir>
 */

const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const APP = "org.mvneves.dnschat";
const STEP_TIMEOUT_MS = 90_000;
const MIN_TOUCH_TARGET_DP = 44;

const [apk, shotDir] = process.argv.slice(2);
if (!apk || !shotDir) {
  console.error("Usage: android-smoke.js <signed.apk> <screenshot dir>");
  process.exit(2);
}
fs.mkdirSync(shotDir, { recursive: true });

// Named explicitly, so a phone plugged into the same computer is never touched.
const emulators = [
  ...execFileSync("adb", ["devices"], { encoding: "utf8" }).matchAll(
    /^(emulator-\d+)\tdevice$/gm,
  ),
].map((match) => match[1]);
if (emulators.length !== 1) {
  console.error(`Expected one running emulator, found ${emulators.length}.`);
  process.exit(2);
}

const adbBytes = (...args) =>
  execFileSync("adb", ["-s", emulators[0], ...args], {
    maxBuffer: 32 * 1024 * 1024,
  });
const adb = (...args) => adbBytes(...args).toString("utf8");
const sleep = (ms) =>
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

function screenshot(name) {
  fs.writeFileSync(
    path.join(shotDir, `${name}.png`),
    adbBytes("exec-out", "screencap", "-p"),
  );
}

function readScreen() {
  try {
    adb("shell", "uiautomator", "dump", "/sdcard/ui.xml");
    return adb("exec-out", "cat", "/sdcard/ui.xml");
  } catch {
    // The dump fails while the screen is still animating; the caller retries.
    return "";
  }
}

/**
 * Finds the element with this test ID, on screen and with a real size.
 * An ID ending in "-" matches any element whose ID starts with it.
 */
function find(testId, selected) {
  const id = `resource-id="${testId}${testId.endsWith("-") ? "" : '"'}`;
  const node = readScreen()
    .split("<node ")
    .find(
      (item) =>
        item.includes(id) && (!selected || item.includes('selected="true"')),
    );
  const bounds = node?.match(/bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/);
  if (!bounds) return null;
  const [left, top, right, bottom] = bounds.slice(1).map(Number);
  if (right <= left || bottom <= top) return null;
  return {
    height: bottom - top,
    x: Math.round((left + right) / 2),
    y: Math.round((top + bottom) / 2),
  };
}

function waitFor(testId, { scroll = false, selected = false } = {}) {
  const deadline = Date.now() + STEP_TIMEOUT_MS;
  while (Date.now() < deadline) {
    const found = find(testId, selected);
    if (found) return found;
    if (scroll) {
      adb("shell", "input", "swipe", "500", "1500", "500", "900", "300");
    }
    sleep(1000);
  }
  const problem = selected ? "was not selected" : "did not appear";
  throw new Error(`"${testId}" ${problem} in ${STEP_TIMEOUT_MS / 1000} s`);
}

function tap(testId, options) {
  const { x, y } = waitFor(testId, options);
  adb("shell", "input", "tap", String(x), String(y));
}

function launch() {
  adb("shell", "am", "force-stop", APP);
  adb("shell", "am", "start", "-W", "-n", `${APP}/.MainActivity`);
}

function openLink(route) {
  const url = `dnschat://${route}`;
  adb(
    "shell",
    "am",
    "start",
    "-W",
    "-a",
    "android.intent.action.VIEW",
    "-d",
    url,
  );
}

function step(name, run) {
  console.log(`- ${name}`);
  run();
  sleep(1500);
  screenshot(name);
}

try {
  adb("install", "-r", apk);
  adb("logcat", "-c");

  step("1-onboarding", () => {
    launch();
    waitFor("skip-onboarding");
  });
  step("2-chat-list", () => {
    tap("skip-onboarding");
    waitFor("chat-list-new-chat");
  });
  step("3-settings", () => {
    openLink("settings");
    waitFor("settings-theme", { scroll: true });
  });
  step("4-theme-sheet", () => {
    tap("settings-theme");
    const option = waitFor("settings-theme-option-dark");
    const density = Number(adb("shell", "wm", "density").match(/(\d+)\s*$/)[1]);
    const height = (option.height * 160) / density;
    if (height < MIN_TOUCH_TARGET_DP) {
      throw new Error(`the theme option is ${height.toFixed(0)} dp tall`);
    }
  });
  step("5-dark-theme", () => {
    tap("settings-theme-option-dark");
    waitFor("settings-theme");
  });
  step("6-dark-chat-list", () => {
    adb("shell", "input", "keyevent", "KEYCODE_BACK");
    waitFor("chat-list-new-chat");
  });
  step("7-new-chat", () => {
    tap("chat-list-new-chat");
    waitFor("chat-input-field");
  });
  step("8-after-restart", () => {
    launch();
    waitFor("chat-list-item-");
  });
  step("9-theme-kept", () => {
    openLink("settings");
    tap("settings-theme", { scroll: true });
    waitFor("settings-theme-option-dark", { selected: true });
  });
  console.log("The release app opens and works.");
} catch (error) {
  screenshot("failure");
  fs.writeFileSync(path.join(shotDir, "failure.xml"), readScreen());
  console.error(`Android smoke test failed: ${error.message}`);
  console.error(
    adb(
      "logcat",
      "-d",
      "-t",
      "400",
      "ReactNativeJS:V",
      "AndroidRuntime:E",
      "*:S",
    ),
  );
  process.exit(1);
}

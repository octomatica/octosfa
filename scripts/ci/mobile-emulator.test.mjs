// The emulator of mobile-it on the owner's Mac (apps/mobile/integration_test/emulator.sh), against a
// fake SDK: `emulator` marks itself booted until `adb emu kill`, `adb` answers from that mark.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(
  new URL("../../apps/mobile/integration_test/emulator.sh", import.meta.url),
);

const fakeEmulator = `#!/usr/bin/env bash
echo "$@" > "$FAKE_STATE/args"
while [ "$#" -gt 0 ]; do [ "$1" = -port ] && echo "$2" > "$FAKE_STATE/port"; shift; done
[ -n "\${FAKE_EMULATOR_FAIL:-}" ] && exit 1
touch "$FAKE_STATE/booted"
while [ -f "$FAKE_STATE/booted" ]; do sleep 0.1; done
`;

const fakeAdb = `#!/usr/bin/env bash
echo "$@" >> "$FAKE_STATE/adb.log"
[ "$1" = -s ] && shift 2
case "$1" in
  devices)
    echo "List of devices attached"
    echo "R58M phone device"
    printf 'emulator-5554\\tdevice\\n'
    [ -f "$FAKE_STATE/booted" ] && printf 'emulator-%s\\tdevice\\n' "$(cat "$FAKE_STATE/port")"
    ;;
  shell)
    [ -f "$FAKE_STATE/booted" ] || exit 1
    [ "$2" = getprop ] && echo 1
    ;;
  emu) rm -f "$FAKE_STATE/booted" ;;
esac
exit 0
`;

/** A fake SDK in a temporary directory; `run` calls the script with ANDROID_HOME pointing at it. */
function sdk() {
  const home = mkdtempSync(join(tmpdir(), "sfa-emulator-"));
  const state = join(home, "state");
  for (const [dir, name, body] of [
    ["emulator", "emulator", fakeEmulator],
    ["platform-tools", "adb", fakeAdb],
  ]) {
    mkdirSync(join(home, dir), { recursive: true });
    writeFileSync(join(home, dir, name), body);
    chmodSync(join(home, dir, name), 0o755);
  }
  mkdirSync(state);
  const run = (args, env = {}) =>
    spawnSync(script, args, {
      encoding: "utf8",
      timeout: 30_000,
      env: {
        PATH: process.env.PATH,
        ANDROID_HOME: home,
        FAKE_STATE: state,
        RUNNER_TEMP: home,
        ...env,
      },
    });
  const read = (name) =>
    existsSync(join(state, name)) ? readFileSync(join(state, name), "utf8") : "";
  const cleanup = () => {
    run(["stop"]);
    rmSync(home, { recursive: true, force: true });
  };
  return { run, read, booted: () => existsSync(join(state, "booted")), cleanup };
}

test("start boots the AVD clean on port 5584 without animations, stop shuts it down", () => {
  const s = sdk();
  try {
    const r = s.run(["start"]);
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.match(r.stdout, /emulator sfa-it-29 booted as emulator-5584/);
    const args = s.read("args");
    for (const option of [
      "-avd sfa-it-29",
      "-port 5584",
      "-no-window",
      "-no-snapshot",
      "-wipe-data",
    ]) {
      assert.ok(args.includes(option), `${option} in ${args}`);
    }
    const adb = s.read("adb.log");
    for (const scale of [
      "window_animation_scale",
      "transition_animation_scale",
      "animator_duration_scale",
    ]) {
      assert.ok(adb.includes(`-s emulator-5584 shell settings put global ${scale} 0`), scale);
    }

    const stop = s.run(["stop"]);
    assert.equal(stop.status, 0, stop.stdout + stop.stderr);
    assert.equal(s.booted(), false);
    assert.ok(s.read("adb.log").includes("-s emulator-5584 emu kill"));
  } finally {
    s.cleanup();
  }
});

test("MOBILE_IT_AVD names another AVD", () => {
  const s = sdk();
  try {
    const r = s.run(["start"], { MOBILE_IT_AVD: "pixel-29" });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.ok(s.read("args").includes("-avd pixel-29"));
  } finally {
    s.cleanup();
  }
});

test("an emulator that exits during boot fails start at once", () => {
  const s = sdk();
  try {
    const r = s.run(["start"], { FAKE_EMULATOR_FAIL: "1" });
    assert.equal(r.status, 1);
    assert.match(r.stderr, /emulator sfa-it-29 exited during boot/);
  } finally {
    s.cleanup();
  }
});

test("MOBILE_IT_EMULATOR_PORT moves the emulator and its serial", () => {
  const s = sdk();
  try {
    const r = s.run(["start"], { MOBILE_IT_EMULATOR_PORT: "5600" });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.ok(s.read("args").includes("-port 5600"));
    assert.match(r.stdout, /booted as emulator-5600/);
    s.run(["stop"], { MOBILE_IT_EMULATOR_PORT: "5600" });
    assert.equal(s.booted(), false);
  } finally {
    s.cleanup();
  }
});

test("stop leaves the emulator of another user (emulator-5554) and a phone alone", () => {
  const s = sdk();
  try {
    const r = s.run(["stop"]);
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.ok(!s.read("adb.log").includes("emu kill"));
  } finally {
    s.cleanup();
  }
});

test("fails without ANDROID_HOME, and on an unknown command", () => {
  const s = sdk();
  try {
    const noSdk = s.run(["start"], { ANDROID_HOME: "" });
    assert.equal(noSdk.status, 1);
    assert.match(noSdk.stderr, /ANDROID_HOME is not set/);
    const usage = s.run(["boot"]);
    assert.equal(usage.status, 2);
    assert.match(usage.stderr, /usage/);
  } finally {
    s.cleanup();
  }
});

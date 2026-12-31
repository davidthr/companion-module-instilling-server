import assert from "node:assert/strict";
import { test } from "node:test";
import Module, { ConfigFields, exchange } from "./index.js";
import {
  feedbackInputFieldSchema,
  configFieldSchema,
} from "@companion-module/base/host-api";
const { url, key, pin } = process.env;
test("Secret configuration and HTTPS only", async () => {
  for (const f of ConfigFields) configFieldSchema.parse(f);
  assert.throws(() => exchange({ url: "http://localhost" }, "k"));
  assert.throws(() => exchange({ url: "https://localhost", pin: "bad" }, "k"));
});
test(
  "Live HTTPS Companion SDK and disposable Innstilling server",
  { skip: process.env.INNSTILLING_TEST_SERVER !== "disposable" || !url },
  async () => {
    const context = new Proxy(
      { _isInstanceContext: true, id: "cc", label: "Test" },
      {
        get: (obj, k) =>
          obj[k] ??
          ((...args) => {
            obj["last_" + k] = args;
          }),
      },
    );
    const m = new Module(context);
    try {
      await assert.rejects(
        exchange(
          { url, pin: "0".repeat(64) },
          key,
          null,
          AbortSignal.timeout(3000),
        ),
        /mismatch/,
      );
      await m.init({ url, pin }, true, { key });
      assert.ok(m.state?.server, JSON.stringify(context.last_updateStatus));
      const [defs] = context.last_setActionDefinitions;
      const [fb] = context.last_setFeedbackDefinitions;
      for (const field of fb.archive.options)
        feedbackInputFieldSchema.parse(field);
      assert.equal(fb.blocked.callback(), true);
      assert.equal(
        Object.keys(context.last_setPresetDefinitions[1]).length >= 8,
        true,
      );
      if (process.env.disabled === "yes") {
        const status = context.last_updateStatus[0];
        assert.equal(m.state.configured, false);
        await defs.toggle_osc.callback();
        assert.equal(m.state.osc, true);
        assert.equal(m.state.configured, true);
        await defs.toggle_osc.callback();
        assert.equal(m.state.configured, false);
        assert.equal(context.last_updateStatus[0], status);
        assert.equal(m.state.server, true);
        assert.equal(m.state.osc, false);

        return;
      }
      const presets = context.last_setPresetDefinitions[1];
      assert.equal(presets.toggle_osc.steps[0].down[0].actionId, "toggle_osc");
      assert.equal(presets.toggle_osc.feedbacks[1].style.text, "OSC OFF");
      m.lastStatus = 0;
      await defs.toggle_osc.callback();
      assert.equal(m.state.osc, false);
      await m.sync();
      await defs.toggle_osc.callback();
      assert.equal(m.state.osc, true);
      await defs.toggle_osc.callback();
      assert.equal(m.state.osc, false);
      await defs.toggle_show.callback();
      assert.equal(m.state.performance, true);
      await defs.toggle_show.callback();
      assert.equal(fb.unlocked.callback(), true);
      await Promise.all([defs.allow.callback(), defs.block.callback()]);
      assert.equal(fb.blocked.callback(), true);
      await defs.allow.callback();
      assert.equal(fb.osc.callback(), true);
      await defs.lock.callback();
      assert.equal(fb.osc.callback(), false);
      assert.equal(fb.performance.callback(), true);
      await defs.unlock.callback();
      await defs.select.callback({ options: { show: 1 } });
      assert.equal(m.state.show, 1);
      await defs.toggle_focus.callback();
      assert.ok(m.state.run);
      await defs.toggle_focus.callback();
      assert.ok(m.state.run);
      assert.match(context.last_setVariableValues[0].error, /óyfirfarið/);
      await defs.block.callback();
      assert.equal(m.state.osc, false);
    } finally {
      await m.destroy();
    }
  },
);

test("Toggle presets stay grouped before connection and after show discovery", () => {
  const fixture = {
    catalog: null,
    setVariableValues() {},
    checkFeedbacks() {},
    setActionDefinitions() {},
    setPresetDefinitions(groups, presets) {
      const ids = groups.flatMap((g) => g.definitions);
      assert.deepEqual(ids.sort(), Object.keys(presets).sort());
      const toggles = groups.find((g) => g.name === "Toggle").definitions;
      assert.deepEqual(toggles, ["toggle_osc", "toggle_show", "toggle_focus"]);
      for (const id of toggles) {
        const item = presets[id];
        assert.equal(item.steps[0].down[0].actionId, id);
        const label = id.slice(7).toUpperCase();
        assert.equal(item.style.text, label + " ?");
        assert.deepEqual(
          item.feedbacks.map((f) => f.style.text),
          [label + " ON", label + " OFF"],
        );
      }
    },
  };
  Module.prototype.publish.call(fixture, null, "");
  Module.prototype.publish.call(
    fixture,
    { shows: [{ id: 1, name: "Test" }] },
    "",
  );
});

test("Eos OSC reception is independent of output permission", () => {
  const fixture = {
    catalog: null,
    setVariableValues(values) {
      this.values = values;
    },
    checkFeedbacks() {},
    setActionDefinitions() {},
    setPresetDefinitions(groups, presets) {
      assert.ok(
        groups.find((g) => g.id === "connections").definitions.includes("eos"),
      );
      this.preset = presets.eos;
    },
  };
  for (const [s, status, label] of [
    [{ eos: true, osc: false }, "RX", "RX"],
    [{ eos: false, osc: true }, "NO DATA", "NO DATA"],
    [null, "UNKNOWN", "?"],
    [{ osc: true }, "UNKNOWN", "?"],
  ]) {
    Module.prototype.publish.call(fixture, s, "");
    assert.equal(fixture.values.eos_osc_status, status);
    const active = fixture.preset.feedbacks.find(
      (f) => fixture.state?.[f.feedbackId],
    );
    assert.equal((active || fixture.preset).style.text, "EOS OSC\n" + label);
    assert.deepEqual(fixture.preset.steps[0].down, []);
  }
});

test(
  "Disposable archive board via Companion HTTPS",
  {
    skip:
      process.env.INNSTILLING_ARCHIVE_FIXTURE !== "disposable" ||
      process.env.INNSTILLING_TEST_SERVER !== "disposable" ||
      !url ||
      !!process.env.disabled,
  },
  async () => {
    const context = new Proxy(
      { _isInstanceContext: true, id: "archive", label: "Archive" },
      {
        get: (obj, k) =>
          obj[k] ??
          ((...args) => {
            obj["last_" + k] = args;
          }),
      },
    );
    const m = new Module(context);
    try {
      await m.init({ url, pin }, true, { key });
      for (let i = 0; i < 40 && !m.activeBoard(1); i++)
        await new Promise((resolve) => setTimeout(resolve, 50));
      assert.ok(m.activeBoard(1), JSON.stringify(context.last_log));
      assert.equal(m.activeBoard(2), undefined);
      const [groups, presets] = context.last_setPresetDefinitions;
      const group = groups.find((x) => x.id === "autosave").definitions[0];
      assert.equal(group.presets.length, 6);
      const defs = context.last_setActionDefinitions[0];
      const press = async (k) => defs["archive_1_" + k].callback();
      assert.equal(presets.archive_1_status.steps[0].down.length, 0);
      assert.equal(presets.archive_1_last.steps[0].down.length, 0);
      await press("automatic");
      assert.equal(m.activeBoard(1).automatic, false);
      await press("osc");
      assert.equal(m.activeBoard(1).osc, false);
      await press("osc");
      assert.equal(m.activeBoard(1).osc, true);
      await press("backup");
      await new Promise((resolve) => setTimeout(resolve, 100));
      await m.pollArchive();
      const first = m.activeBoard(1).success;
      assert.ok(first > 0);
      await press("save_backup");
      await new Promise((resolve) => setTimeout(resolve, 100));
      await m.pollArchive();
      assert.ok(m.activeBoard(1).success > first);
      await press("automatic");
      assert.equal(m.activeBoard(1).automatic, true);
    } finally {
      await m.destroy();
    }
  },
);

test("Archive feedback distinguishes unavailable, paused and last successful scan", async () => {
  const { archiveStyle } = await import("./index.js");
  const board = {
    id: 7,
    automatic: false,
    osc: true,
    macro: false,
    state: "ok",
    success: 0,
  };
  assert.match(archiveStyle(null, "status").text, /\?/);
  assert.match(archiveStyle(board, "backup", true).text, /PAUSED/);
  assert.match(archiveStyle(board, "save_backup").text, /NO MACRO/);
  assert.match(archiveStyle(board, "automatic").text, /OFF/);
  assert.match(archiveStyle(board, "osc").text, /ON/);
  assert.match(archiveStyle(board, "last").text, /—/);
  assert.match(
    archiveStyle({ ...board, success: 1700000000 }, "last").text,
    /22:13/,
  );
  assert.equal(
    archiveStyle({ ...board, state: "error" }, "status").text,
    "ERROR",
  );
  assert.equal(
    archiveStyle({ ...board, state: "busy" }, "status").text,
    "BACKING\nUP",
  );
});

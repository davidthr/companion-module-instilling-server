import { InstanceBase, InstanceStatus } from "@companion-module/base";
import https from "node:https";
import tls from "node:tls";

export const ConfigFields = [
  {
    type: "textinput",
    id: "url",
    label: "Innstilling HTTPS",
    width: 12,
    default: "https://",
  },
  { type: "secret-text", id: "key", label: "Companion key", width: 12 },
  {
    type: "textinput",
    id: "pin",
    label: "Certificate SHA-256 (optional for trusted HTTPS)",
    width: 12,
    default: "",
  },
];
export const UpgradeScripts = [];
export function exchange(config, key, body, signal) {
  const url = new URL(config.url);
  const pin = (config.pin || "").replace(/[:\s]/g, "").toLowerCase();
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.pathname !== "/" ||
    url.search ||
    url.hash ||
    !key ||
    (pin && !/^[a-f0-9]{64}$/.test(pin))
  )
    throw Error("Check HTTPS URL, certificate and key");
  url.pathname = "/companion";
  return new Promise((resolve, reject) => {
    const agent = new https.Agent({ keepAlive: false });
    if (pin)
      agent.createConnection = (opts, cb) => {
        const socket = tls.connect(
          { ...opts, rejectUnauthorized: false },
          () => {
            if (
              socket
                .getPeerCertificate()
                .fingerprint256?.replaceAll(":", "")
                .toLowerCase() !== pin
            ) {
              socket.destroy();
              cb(Error("Certificate mismatch"));
              return;
            }
            socket.removeListener("error", fail);
            cb(null, socket);
          },
        );
        const fail = (e) => cb(e);
        socket.once("error", fail);
        const abort = () => socket.destroy(Error("Timeout"));
        signal.addEventListener("abort", abort, { once: true });
        socket.once("close", () => signal.removeEventListener("abort", abort));
      };
    const req = https.request(
      url,
      {
        agent,
        signal,
        method: body ? "POST" : "GET",
        headers: {
          Authorization: "Bearer " + key,
          "Content-Type": "application/json",
        },
      },
      (res) => {
        let text = "";
        res.setEncoding("utf8");
        res.on("error", reject);
        res.on("data", (x) => {
          text += x;
          if (text.length > 2000000) req.destroy(Error("Large response"));
        });
        res.on("end", () => {
          try {
            const data = JSON.parse(text);
            if (
              body &&
              [400, 409, 422].includes(res.statusCode) &&
              typeof data.error === "string"
            )
              throw Object.assign(Error(data.error), { refused: true });
            if (
              res.statusCode !== 200 ||
              !Array.isArray(data.shows) ||
              typeof data.osc !== "boolean"
            )
              throw Error(data.error || "Invalid response");
            resolve(data);
          } catch (e) {
            reject(e);
          }
        });
      },
    );
    req.on("error", reject);
    req.end(body ? JSON.stringify(body) : undefined);
  });
}
const actions = {
  allow: "OSC ON",
  block: "OSC OFF",
  lock: "SHOW",
  unlock: "END SHOW",
  start: "START",
  stop: "STOP",
};
const feedback = {
  server: "SERVER",
  eos: "EOS",
  osc: "OSC ON",
  blocked: "OSC OFF",
  performance: "SHOW",
  run: "FOCUS",
  idle: "FOCUS OFF",
  unlocked: "SHOW OFF",
};
const style = (bgcolor) => ({ color: 0xffffff, bgcolor });
export default class Innstilling extends InstanceBase {
  getConfigFields() {
    return ConfigFields;
  }
  async init(config, first, secrets) {
    this.setVariableDefinitions(
      Object.fromEntries(
        [
          "show",
          "show_id",
          "run",
          "osc",
          "server",
          "eos",
          "performance",
          "error",
        ].map((id) => [id, { name: id }]),
      ),
    );
    this.setFeedbackDefinitions(
      Object.fromEntries(
        Object.entries(feedback).map(([id, name]) => [
          id,
          {
            type: "boolean",
            name,
            options: [],
            defaultStyle: style(0x117552),
            callback: () => !!this.state?.[id],
          },
        ]),
      ),
    );
    await this.configUpdated(config, secrets);
  }
  async destroy() {
    clearInterval(this.timer);
    this.controller?.abort();
    this.controller = null;
  }
  async configUpdated(config, secrets) {
    await this.destroy();
    this.config = config;
    this.key = secrets?.key;
    this.controller = new AbortController();
    this.queue = Promise.resolve();
    this.busy = false;
    this.catalog = null;
    this.publish(null, "");
    this.updateStatus(InstanceStatus.Connecting);
    this.timer = setInterval(() => {
      if (!this.busy) this.sync();
    }, 1800);
    await this.sync();
  }
  publish(s, error) {
    if (s) this.lastStatus = Date.now();
    this.state = s
      ? {
          ...s,
          server: true,
          blocked: !s.osc,
          idle: !s.run,
          unlocked: !s.performance,
        }
      : null;
    this.setVariableValues({
      show: s?.name || "",
      show_id: s?.show || 0,
      run: s?.run || 0,
      server: !!s,
      eos: !!s?.eos,
      osc: !!s?.osc,
      performance: !!s?.performance,
      error,
    });
    this.checkFeedbacks(...Object.keys(feedback));
    if (!s && this.catalog !== null) return;
    const shows = s?.shows || [],
      key = JSON.stringify(shows);
    if (this.catalog === key) return;
    this.catalog = key;
    const definitions = {},
      presets = {};
    const add = (id, name, action, fb, options = {}) => {
      const color =
        fb === "blocked"
          ? 0xad3434
          : fb === "performance"
            ? 0xa45c09
            : 0x13745f;
      presets[id] = {
        type: "simple",
        name,
        style: { ...style(0x202a32), text: name, size: "auto" },
        steps: [
          { down: action ? [{ actionId: action, options }] : [], up: [] },
        ],
        feedbacks: fb
          ? [{ feedbackId: fb, options: {}, style: style(color) }]
          : [],
      };
    };
    for (const [id, label, on, off, enable, disable] of [
      ["toggle_osc", "OSC", "osc", "blocked", "allow", "block"],
      ["toggle_show", "SHOW", "performance", "unlocked", "lock", "unlock"],
      ["toggle_focus", "FOCUS", "run", "idle", "start", "stop"],
    ]) {
      const name = label + " Toggle";
      definitions[id] = {
        name,
        options: [],
        callback: () => {
          const current = this.state;
          if (!current || Date.now() - this.lastStatus > 4000) {
            this.log(
              "warn",
              "No fresh server status. Check the connection and press again.",
            );
            return;
          }
          if (id === "toggle_focus" && !current.show) {
            this.log("warn", "Select a show before starting focus");
            return;
          }
          return this.command(
            current[on] ? disable : enable,
            undefined,
            current,
          );
        },
      };
      add(id, name, id, on);
      presets[id].style.text = label + " ?";
      presets[id].feedbacks[0].style.text = label + " ON";
      presets[id].feedbacks.push({
        feedbackId: off,
        options: {},
        style: {
          ...style(id === "toggle_osc" ? 0xad3434 : 0x384450),
          text: label + " OFF",
        },
      });
    }
    for (const [id, name] of Object.entries(actions)) {
      definitions[id] = { name, options: [], callback: () => this.command(id) };
      add(
        id,
        name,
        id,
        { allow: "osc", block: "blocked", lock: "performance", start: "run" }[
          id
        ],
      );
    }
    for (const id of ["server", "eos"]) add(id, feedback[id], null, id);
    if (shows.length) {
      definitions.select = {
        name: "Select show",
        options: [
          {
            type: "dropdown",
            id: "show",
            label: "Show",
            default: shows[0].id,
            choices: shows.map((x) => ({ id: x.id, label: x.name })),
          },
        ],
        callback: ({ options }) => this.command("select", Number(options.show)),
      };
      for (const x of shows)
        add("show_" + x.id, x.name, "select", null, { show: x.id });
    }
    this.setActionDefinitions(definitions);
    const ids = Object.keys(presets);
    this.setPresetDefinitions(
      [
        {
          id: "toggles",
          name: "Toggle",
          definitions: ids.filter((id) => id.startsWith("toggle_")),
        },
        {
          id: "control",
          name: "Innstilling",
          definitions: ids.filter((id) => !id.startsWith("toggle_")),
        },
      ],
      presets,
    );
  }
  command(action, show, expected) {
    const owner = this.controller;
    this.queue = this.queue.then(() => {
      if (owner !== this.controller) return;
      if (
        expected &&
        (!this.state ||
          Date.now() - this.lastStatus > 4000 ||
          expected.osc !== this.state.osc ||
          expected.performance !== this.state.performance ||
          expected.show !== this.state.show ||
          expected.run !== this.state.run)
      )
        return;
      return this.sendAction(action, show);
    });
    return this.queue;
  }
  async sendAction(action, show) {
    const body = { action };
    if (action === "select") body.show = show;
    if (action === "start" || action === "stop") body.show = this.state?.show;
    if (action === "stop") body.run = this.state?.run;
    await this.sync(body);
  }
  async sync(body) {
    if (!this.controller) return;
    if (body && this.busy) {
      this.poll?.abort();
    }
    const ticket = (this.poll = new AbortController());
    this.busy = true;

    try {
      const signal = AbortSignal.any([
        this.controller.signal,
        ticket.signal,
        AbortSignal.timeout(3500),
      ]);
      let s,
        refusal = "";
      try {
        s = await exchange(this.config, this.key, body, signal);
      } catch (err) {
        if (!err.refused || this.poll !== ticket || !this.controller) throw err;
        refusal = err.message;
        this.log("warn", refusal);
        s = await exchange(this.config, this.key, null, signal);
      }
      if (this.poll !== ticket || !this.controller) return;
      this.publish(
        s,
        refusal ||
          (s.configured === false ? "Enable OSC in server settings" : ""),
      );
      this.updateStatus(InstanceStatus.Ok);
    } catch (e) {
      if (this.poll !== ticket || !this.controller) return;
      this.publish(null, e.message);
      this.updateStatus(InstanceStatus.ConnectionFailure, e.message);
      if (body) this.log("warn", e.message);
    } finally {
      if (this.poll === ticket) this.busy = false;
    }
  }
}

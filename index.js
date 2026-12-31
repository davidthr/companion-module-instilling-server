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
            if (body?.action === "autosave") {
              if (
                res.statusCode !== 200 ||
                (body.op === "status"
                  ? !Array.isArray(data.boards)
                  : data.accepted !== true)
              )
                throw Error(data.error || "Eos Autosave unavailable");
              resolve(data);
              return;
            }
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
  eos: "Eos OSC · receiving",
  eosSilent: "Eos OSC · no recent data",
  osc: "OSC ON",
  blocked: "OSC OFF",
  performance: "SHOW",
  run: "FOCUS",
  idle: "FOCUS OFF",
  unlocked: "SHOW OFF",
};
const style = (bgcolor) => ({ color: 0xffffff, bgcolor });
const archiveButtons = {
  backup: "BACKUP NOW",
  automatic: "AUTOSAVE",
  osc: "OSC",
  save_backup: "SAVE & BACKUP",
  status: "STATUS",
  last: "LAST BACKUP",
};
export function archiveStyle(board, kind, show) {
  const badge = (text, bg = 0x273542) => ({ ...style(bg), text });
  if (!board) return badge(archiveButtons[kind] + "\n?");
  if (kind === "last") {
    const when = board.success ? new Date(board.success * 1000) : null;
    return badge(
      when
        ? "LAST UTC\n" + when.toISOString().slice(5, 16).replace("T", "\n")
        : "LAST\n—",
    );
  }
  if (kind === "automatic" || kind === "osc")
    return badge(
      archiveButtons[kind] + (board[kind] ? "\nON" : "\nOFF"),
      board[kind] ? 0x13745f : 0x384450,
    );
  if (show || board.state === "paused") return badge("SHOW\nPAUSED", 0x92400e);
  if (board.state === "busy") return badge("BACKING\nUP", 0x145a92);
  if (kind === "save_backup" && (!board.osc || !board.macro))
    return badge(board.osc ? "NO MACRO" : "OSC OFF");
  if (kind !== "status") return badge(archiveButtons[kind]);
  if (board.state === "error" || board.state === "partial")
    return badge(board.state === "partial" ? "PARTIAL" : "ERROR", 0xad3434);
  if (board.warning) return badge("WARNING", 0x92400e);
  return board.state === "ok" ? badge("OK", 0x13745f) : badge("IDLE");
}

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
          "eos_osc_status",
          "performance",
          "error",
        ].map((id) => [id, { name: id }]),
      ),
    );
    this.setFeedbackDefinitions(
      Object.fromEntries([
        [
          "archive",
          {
            type: "advanced",
            name: "Eos Autosave · board status",
            affectedProperties: ["text", "color", "bgcolor"],
            options: [
              {
                id: "board",
                type: "number",
                label: "Board ID",
                min: 1,
                max: 2147483647,
                default: 1,
              },
              {
                id: "kind",
                type: "dropdown",
                label: "Display",
                default: "status",
                choices: Object.entries(archiveButtons).map(([id, label]) => ({
                  id,
                  label,
                })),
              },
            ],
            callback: ({ options }) =>
              archiveStyle(
                this.activeBoard(options.board),
                options.kind,
                this.state?.performance,
              ),
          },
        ],
        ...Object.entries(feedback).map(([id, name]) => [
          id,
          {
            type: "boolean",
            name,
            options: [],
            defaultStyle: style(0x117552),
            callback: () => !!this.state?.[id],
          },
        ]),
      ]),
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
    this.boards = [];
    this.archivePoll = null;
    this.archiveWrite = false;
    this.archiveAt = 0;
    this.catalog = null;
    this.publish(null, "");
    this.updateStatus(InstanceStatus.Connecting);
    this.timer = setInterval(() => {
      if (!this.busy) this.sync();
    }, 1800);
    await this.sync();
  }
  activeBoard(id) {
    if (!this.state || !this.archiveAt || Date.now() - this.archiveAt > 6000)
      return null;
    return this.boards.find((b) => b.id === Number(id));
  }
  async pollArchive() {
    if (
      this.archivePoll ||
      this.archiveWrite ||
      !this.controller ||
      this.state?.autosaveApi !== 1
    )
      return;
    const ticket = (this.archivePoll = new AbortController());
    try {
      const response = await exchange(
        this.config,
        this.key,
        { action: "autosave", op: "status" },
        AbortSignal.any([
          ticket.signal,
          this.controller.signal,
          AbortSignal.timeout(3000),
        ]),
      );
      if (this.archivePoll !== ticket || !this.controller || !this.state)
        return;
      if (response.configured !== true) throw Error("Eos Autosave unavailable");
      this.boards = response.boards.filter(
        (b) =>
          Number.isSafeInteger(b?.id) &&
          b.id > 0 &&
          typeof b.name === "string" &&
          typeof b.osc === "boolean" &&
          typeof b.automatic === "boolean",
      );
      this.archiveAt = Date.now();
      this.updateCatalog(this.state);
    } catch {
      if (this.archivePoll === ticket) this.archiveAt = 0;
    } finally {
      if (this.archivePoll === ticket) {
        this.archivePoll = null;
        this.checkFeedbacks("archive");
      }
    }
  }
  async controlArchive(id, op) {
    const b = this.activeBoard(id);
    if (
      !b ||
      this.archiveWrite ||
      this.state.performance ||
      ["paused", "busy"].includes(b.state) ||
      (op === "save_backup" && (!b.osc || !b.macro))
    ) {
      this.log("warn", "Check Eos Autosave status, SHOW lock and save macro");
      return;
    }
    const owner = this.controller;
    const body = { action: "autosave", id: b.id, op };
    if (op === "automatic" || op === "osc") body.enabled = !b[op];
    this.archiveWrite = true;
    this.archivePoll?.abort();
    this.archivePoll = null;
    try {
      await exchange(
        this.config,
        this.key,
        body,
        AbortSignal.any([owner.signal, AbortSignal.timeout(3500)]),
      );
    } catch (error) {
      if (owner === this.controller) this.log("warn", error.message);
    } finally {
      if (owner === this.controller) {
        this.archiveWrite = false;
        this.archiveAt = 0;
        await this.pollArchive();
      }
    }
  }
  publish(s, error) {
    if (s) this.lastStatus = Date.now();
    this.state = s
      ? {
          ...s,
          server: true,
          eosSilent: s.eos === false,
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
      eos_osc_status:
        s?.eos === true ? "RX" : s?.eos === false ? "NO DATA" : "UNKNOWN",
      osc: !!s?.osc,
      performance: !!s?.performance,
      error,
    });
    if (s?.autosaveApi !== 1) this.archiveAt = 0;
    this.checkFeedbacks(...Object.keys(feedback), "archive");
    Innstilling.prototype.updateCatalog.call(this, s);
  }
  updateCatalog(s) {
    if (!s && this.catalog !== null) return;
    const shows = s?.shows || [],
      key = JSON.stringify([shows, this.boards?.map((b) => [b.id, b.name])]);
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
    presets.eos.name = "Eos OSC status";
    presets.eos.style.text = "EOS OSC\n?";
    presets.eos.feedbacks[0].style.text = "EOS OSC\nRX";
    presets.eos.feedbacks.push({
      feedbackId: "eosSilent",
      options: {},
      style: { ...style(0x92400e), text: "EOS OSC\nNO DATA" },
    });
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
    const archiveGroups = [];
    for (const board of this.boards || []) {
      const group = {
        type: "simple",
        id: "board_" + board.id,
        name: board.name,
        presets: [],
      };
      for (const [kind, label] of Object.entries(archiveButtons)) {
        const id = "archive_" + board.id + "_" + kind;
        const name = board.name + " · " + label;
        const action = kind !== "last" && kind !== "status";
        if (action)
          definitions[id] = {
            name,
            options: [],
            callback: () => this.controlArchive(board.id, kind),
          };
        add(id, name, action ? id : null, null);
        presets[id].style.text = label + "\n?";
        presets[id].feedbacks = [
          { feedbackId: "archive", options: { board: board.id, kind } },
        ];
        group.presets.push(id);
      }
      archiveGroups.push(group);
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
          id: "connections",
          name: "Connections",
          definitions: ["server", "eos"],
        },
        ...(archiveGroups.length
          ? [
              {
                id: "autosave",
                name: "Eos Autosave",
                definitions: archiveGroups,
              },
            ]
          : []),
        {
          id: "control",
          name: "Innstilling",
          definitions: ids.filter(
            (id) =>
              !id.startsWith("toggle_") &&
              !id.startsWith("archive_") &&
              id !== "server" &&
              id !== "eos",
          ),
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
      void this.pollArchive();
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

import assert from "node:assert/strict";
import test from "node:test";
import { createSignals } from "./signals.js";

function setup(t) {
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval"] });
  const sockets = [];
  const reports = [];
  class Socket {
    readyState = 0;
    sent = [];
    constructor(url) { this.url = url; sockets.push(this); }
    send(data) { this.sent.push(JSON.parse(data)); }
    close() { this.readyState = 3; }
    open() { this.readyState = 1; this.onopen(); }
    receive(message) { this.onmessage({ data: JSON.stringify(message) }); }
    accept(topic) {
      const { ref } = this.sent.findLast((sent) => sent.event === "phx_join" && sent.topic === `realtime:${topic}`);
      this.receive({ topic: `realtime:${topic}`, event: "phx_reply", ref, payload: { status: "ok", response: {} } });
    }
  }
  const signals = createSignals({ WebSocket: Socket, report: (report) => reports.push(`${report.topic} ${report.type}`) });
  return { reports, signals, sockets };
}

const access = (topic) => ({ url: "wss://example", topic });

test("cameras share one connection, which closes with the last of them", (t) => {
  const { reports, signals, sockets } = setup(t);
  signals.follow(access("a"));
  signals.follow(access("b"));
  sockets[0].open();
  sockets[0].accept("a");
  sockets[0].accept("b");
  sockets[0].receive({ topic: "realtime:b", event: "broadcast", payload: { event: "check", payload: {} } });
  assert.deepEqual(reports, ["a up", "b up", "b check"]);
  signals.leave("a");
  assert.equal(sockets[0].readyState, 1);
  signals.leave("b");
  assert.equal(sockets[0].readyState, 3);
  t.mock.timers.tick(120_000);
  assert.equal(sockets.length, 1);
});

test("a lost connection is noticed without being closed, and opened again", (t) => {
  const { reports, signals, sockets } = setup(t);
  signals.follow(access("a"));
  sockets[0].open();
  sockets[0].accept("a");
  t.mock.timers.tick(25_000);
  assert.equal(sockets[0].sent.at(-1).event, "heartbeat");
  sockets[0].receive({ topic: "phoenix", event: "phx_reply", ref: sockets[0].sent.at(-1).ref, payload: { status: "ok" } });
  t.mock.timers.tick(25_000);
  t.mock.timers.tick(10_000);
  assert.deepEqual(reports, ["a up", "a down"]);
  t.mock.timers.tick(1_000);
  sockets[1].open();
  sockets[1].accept("a");
  assert.deepEqual(reports, ["a up", "a down", "a up"]);
});

test("a refused connection is tried less and less often", (t) => {
  const { reports, signals, sockets } = setup(t);
  signals.follow(access("a"));
  sockets[0].onclose();
  t.mock.timers.tick(1_000);
  assert.equal(sockets.length, 2);
  sockets[1].onclose();
  t.mock.timers.tick(1_000);
  assert.equal(sockets.length, 2);
  t.mock.timers.tick(1_000);
  assert.equal(sockets.length, 3);
  assert.deepEqual(reports, []);
});

// Lets Batchlogg tell Connect when there is something to ask for, over one connection to Supabase Realtime.
// Runs in signal-worker.js, since timers on a hidden page are slowed down too much to keep it open.

// Supabase closes a connection that has been silent for longer than this.
const HEARTBEAT_MS = 25_000;
const REPLY_MS = 10_000;
const RECONNECT_MS = [1_000, 2_000, 5_000, 10_000, 30_000, 60_000];

/**
 * Listens to every topic it is told to follow and calls `report({ topic, type })`, where type is "check",
 * "up" or "down". The connection is only open while there is something to follow.
 */
export function createSignals({ WebSocket, report }) {
  const topics = new Map();
  let url = "";
  let socket = null;
  let ref = 0;
  let heartbeatTimer = null;
  let replyTimer = null;
  let reconnectTimer = null;
  let failures = 0;

  function send(topic, event, payload = {}) {
    const message = { topic, event, payload, ref: String(++ref) };
    if (event === "phx_join") message.join_ref = message.ref;
    socket.send(JSON.stringify(message));
    return message.ref;
  }

  function setUp(topic, up) {
    const entry = topics.get(topic);
    if (!entry || entry.up === up) return;
    entry.up = up;
    report({ topic, type: up ? "up" : "down" });
  }

  function join(topic) {
    const config = { broadcast: { ack: false, self: false }, presence: { enabled: false }, private: false };
    topics.get(topic).joinRef = send(`realtime:${topic}`, "phx_join", { config });
    expectReply();
  }

  // Without an answer the connection is lost, even when nothing has closed it.
  function expectReply() {
    replyTimer ??= setTimeout(lose, REPLY_MS);
  }

  function beat() {
    send("phoenix", "heartbeat");
    expectReply();
  }

  function close() {
    clearInterval(heartbeatTimer);
    clearTimeout(replyTimer);
    clearTimeout(reconnectTimer);
    replyTimer = null;
    reconnectTimer = null;
    const old = socket;
    socket = null;
    old?.close();
  }

  function lose() {
    close();
    for (const topic of topics.keys()) setUp(topic, false);
    if (!topics.size) return;
    const delay = RECONNECT_MS[Math.min(failures++, RECONNECT_MS.length - 1)];
    reconnectTimer = setTimeout(open, delay);
  }

  function receive(data) {
    let message;
    try {
      message = JSON.parse(data);
    } catch {
      return;
    }
    clearTimeout(replyTimer);
    replyTimer = null;
    const topic = String(message.topic ?? "").replace(/^realtime:/, "");
    const entry = topics.get(topic);
    if (!entry) return;
    if (message.event === "phx_reply" && message.ref === entry.joinRef) {
      if (message.payload?.status !== "ok") return lose();
      failures = 0;
      setUp(topic, true);
    } else if (message.event === "phx_error" || message.event === "phx_close") {
      lose();
    } else if (message.event === "broadcast" && message.payload?.event === "check") {
      report({ topic, type: "check" });
    }
  }

  function open() {
    close();
    let current;
    try {
      current = new WebSocket(url);
    } catch {
      return lose();
    }
    socket = current;
    // Also covers a connection that never opens.
    expectReply();
    current.onopen = () => {
      if (socket !== current) return;
      heartbeatTimer = setInterval(beat, HEARTBEAT_MS);
      for (const topic of topics.keys()) join(topic);
    };
    current.onmessage = (event) => {
      if (socket === current) receive(event.data);
    };
    current.onclose = () => {
      if (socket === current) lose();
    };
  }

  return {
    follow(access) {
      topics.set(access.topic, { up: false, joinRef: null });
      url = access.url;
      if (socket?.readyState === 1) join(access.topic);
      else if (!socket) open();
    },
    leave(topic) {
      if (!topics.delete(topic)) return;
      if (!topics.size) {
        failures = 0;
        close();
      } else if (socket?.readyState === 1) send(`realtime:${topic}`, "phx_leave");
    },
  };
}

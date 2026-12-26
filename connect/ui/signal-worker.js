import { createSignals } from "./signals.js";

const signals = createSignals({ WebSocket, report: (message) => postMessage(message) });

addEventListener("message", ({ data }) => {
  if (data.follow) signals.follow(data.follow);
  else signals.leave(data.leave);
});

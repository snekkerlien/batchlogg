export type ActivityType = "note" | "tasting_note" | "measurement" | "photo" | "step" | "timer";

export type Activity = {
  id: string;
  actor_id: string;
  username: string;
  avatar_url: string | null;
  activity_type: ActivityType;
  content: string;
  created_at: string;
  image_url: string | null;
};

export type Participant = {
  user_id: string;
  username: string;
  avatar_url: string | null;
  status: "host" | "invited" | "accepted";
  online: boolean;
};

export type CompletedStep = {
  step_id: string;
  completed_by: string;
  username: string;
  completed_at: string;
};

export type BrewDayEvent = {
  id: string;
  host_id: string;
  title: string;
  starts_at: string;
  ends_at: string | null;
  recipe_id: string | null;
  recipe_snapshot: Record<string, unknown>;
  batch_id: string | null;
  batch_name: string | null;
  timer_step_id: string | null;
  timer_started_at: string | null;
  timer_ends_at: string | null;
  timer_started_by_name: string | null;
};

export type Batch = { id: string; name: string | null; status: string };

export type { BrewDayHandoff } from "@/lib/brewDayHandoff";

export type SessionAction =
  | { action: "complete_step" | "undo_step"; stepId: string }
  | { action: "start_timer"; timerId: string; minutes: number }
  | { action: "stop_timer" };

export function formatClock(ms: number) {
  const totalSeconds = Math.max(0, Math.ceil(ms / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const pad = (value: number) => String(value).padStart(2, "0");
  return hours > 0 ? `${hours}:${pad(minutes)}:${pad(seconds)}` : `${pad(minutes)}:${pad(seconds)}`;
}

let audioContext: AudioContext | null = null;

export function unlockAlarmSound() {
  if (typeof window === "undefined") return;
  const AudioContextClass = window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioContextClass) return;
  audioContext ??= new AudioContextClass();
  if (audioContext.state === "suspended") void audioContext.resume();
}

export function playAlarmSound() {
  unlockAlarmSound();
  if (!audioContext || audioContext.state !== "running") return;
  const start = audioContext.currentTime;
  [0, 0.22, 0.44].forEach((offset, index) => {
    const oscillator = audioContext!.createOscillator();
    const gain = audioContext!.createGain();
    oscillator.type = "triangle";
    oscillator.frequency.value = index === 2 ? 1046 : 784;
    gain.gain.setValueAtTime(0.0001, start + offset);
    gain.gain.exponentialRampToValueAtTime(0.25, start + offset + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + offset + 0.2);
    oscillator.connect(gain).connect(audioContext!.destination);
    oscillator.start(start + offset);
    oscillator.stop(start + offset + 0.22);
  });
  if ("vibrate" in navigator) navigator.vibrate([200, 100, 200]);
}

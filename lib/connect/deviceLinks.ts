export interface DeviceLink {
  device_id: string;
  batch_id: string;
  started_at: string;
  ended_at: string | null;
}

// The batch a device was connected to when a reading was recorded.
export function batchAt(links: DeviceLink[], deviceId: string, recordedAt: string) {
  const time = Date.parse(recordedAt);
  const matches = links
    .filter(
      (link) =>
        link.device_id === deviceId &&
        Date.parse(link.started_at) <= time &&
        (link.ended_at === null || time < Date.parse(link.ended_at))
    )
    .sort((left, right) => Date.parse(right.started_at) - Date.parse(left.started_at));
  return matches[0]?.batch_id ?? null;
}

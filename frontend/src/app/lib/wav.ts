const RATE = 16_000;

/** Cut one stretch out of a recording as a mono WAV file. */
export async function clip(url: string, start: number, end: number): Promise<Blob> {
  const data = await (await fetch(url)).arrayBuffer();
  // Decoding at 16 kHz keeps an hour-long file within a browser's memory.
  const audio = await new OfflineAudioContext(1, 1, RATE).decodeAudioData(data);
  const from = Math.max(0, Math.floor((start - 0.5) * RATE));
  const to = Math.min(audio.length, Math.ceil((end + 0.5) * RATE));
  const view = new DataView(new ArrayBuffer(44 + (to - from) * 2));
  const text = (at: number, s: string) => [...s].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
  text(0, "RIFF");
  view.setUint32(4, view.byteLength - 8, true);
  text(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, RATE, true);
  view.setUint32(28, RATE * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  text(36, "data");
  view.setUint32(40, (to - from) * 2, true);
  const channels = Array.from({ length: audio.numberOfChannels }, (_, i) => audio.getChannelData(i));
  for (let i = from; i < to; i++) {
    const v = channels.reduce((sum, c) => sum + c[i], 0) / channels.length;
    view.setInt16(44 + (i - from) * 2, Math.max(-1, Math.min(1, v)) * 32767, true);
  }
  return new Blob([view], { type: "audio/wav" });
}

export function download(content: Blob | string, name: string, type = "text/plain") {
  const url = URL.createObjectURL(typeof content === "string" ? new Blob([content], { type }) : content);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const fileName = (s: string) => s.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "recording";

/// <reference lib="webworker" />
import { parseSourceCsv } from '../parse/sourceCsv';

export type WorkerIn = { file: File };
export type WorkerOut =
  | { type: 'progress'; message: string }
  | { type: 'done'; data: ReturnType<typeof parseSourceCsv>; ms: number }
  | { type: 'error'; message: string };

const post = (m: WorkerOut) => (self as unknown as DedicatedWorkerGlobalScope).postMessage(m);

self.onmessage = async (ev: MessageEvent<WorkerIn>) => {
  const t0 = performance.now();
  try {
    const { file } = ev.data;
    post({ type: 'progress', message: `Bestand lezen (${(file.size / 1e6).toFixed(1)} MB)…` });
    const text = await file.text();
    post({ type: 'progress', message: 'CSV parsen…' });
    const data = parseSourceCsv(text, file.name);
    post({ type: 'progress', message: `${data.rows.length.toLocaleString('nl-NL')} rijen gelezen, overdragen…` });
    post({ type: 'done', data, ms: performance.now() - t0 });
  } catch (e) {
    post({ type: 'error', message: (e as Error).message });
  }
};

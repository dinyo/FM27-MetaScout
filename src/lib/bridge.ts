// Typed wrapper around the preload API. The renderer never touches Node or
// Electron directly; every native operation goes through window.api.

export interface DumpStatus {
  state: string;
  players?: number;
  staff?: number;
  at?: string;
  progress?: number;
  error?: string;
}

export type AppApi = Window['api'];

const base = (typeof window !== 'undefined' ? window.api : undefined) as AppApi | undefined;

// Main tags every dump stream with an id: a new loadDump cancels the previous
// stream, and its late events must not be mixed into the new dump. Main sends
// dump:begin before it cancels the old stream, so the current id is known before
// any event of either stream arrives.
let streamId = 0;
if (typeof base?.onDumpBegin === 'function') {
  base.onDumpBegin((id) => {
    if (id > streamId) streamId = id;
  });
}

export const api = base as AppApi;

export function hasApi(): boolean {
  return typeof window !== 'undefined' && !!window.api;
}

export function apiStatus(): Promise<{
  dataDir: string;
  hasDump: boolean;
  dumpSize: number | null;
  reader: DumpStatus | null;
}> {
  return api.status();
}

export async function requestDump(): Promise<boolean> {
  const r = await api.loadDump();
  return typeof r === 'object' && r !== null ? r.ok : !!r;
}

function current(id: number): boolean {
  if (id < streamId) return false;
  streamId = id;
  return true;
}

export function onDumpChunk(
  cb: (chunk: ArrayBuffer, received: number, total: number) => void,
): () => void {
  return api.onDumpChunk((chunk, received, total, id) => {
    if (!current(id)) return;
    cb(chunk, received, total);
  });
}

export function onDumpEnd(cb: (ok: boolean) => void): () => void {
  return api.onDumpEnd((ok, id) => {
    if (!current(id)) return;
    cb(ok);
  });
}

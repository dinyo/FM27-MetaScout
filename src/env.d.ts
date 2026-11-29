/// <reference types="vite/client" />

declare module '*.vue' {
  import type { DefineComponent } from 'vue';
  const component: DefineComponent<{}, {}, any>;
  export default component;
}

interface DumpStatus {
  state: string;
  players?: number;
  staff?: number;
  at?: string;
  progress?: number;
  error?: string;
}

interface AppApi {
  status(): Promise<{ dataDir: string; hasDump: boolean; dumpSize: number | null; reader: DumpStatus | null }>;
  loadDump(): Promise<{ ok: boolean; id: number }>;
  onDumpBegin(cb: (id: number) => void): () => void;
  onDumpChunk(cb: (chunk: ArrayBuffer, received: number, total: number, id: number) => void): () => void;
  onDumpEnd(cb: (ok: boolean, id: number) => void): () => void;
  dumpAck(id: number): void;
  refresh(): Promise<{ started: boolean }>;
  loadGameShortlist(): Promise<{ ok: boolean; ids?: number[]; gameVersion?: string | null; error?: string }>;
  fmStatus(): Promise<{ running: boolean }>;
  diagnostics(): Promise<string>;
  clearData(): Promise<{ ok: boolean; removed?: string[]; error?: string }>;
  scanConfig(): Promise<{ db: string }>;
  setScanConfig(db: string): Promise<{ db: string }>;
  exportFmf(name: string, ids: number[]): Promise<number[]>;
  importFmf(): Promise<{ name: string; ids: number[] }>;
  historyAdd(manager: string, gameDate: string, players: any[]): Promise<any>;
  historyDeltas(manager: string, since?: string): Promise<any>;
  historySeries(uid: number, manager: string): Promise<any>;
  historyClear(manager: string, gameDate?: string): Promise<any>;
}

interface Window {
  api: AppApi;
}

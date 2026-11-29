'use strict';

const { contextBridge, ipcRenderer } = require('electron');

function channel(name, ...args) {
  return ipcRenderer.invoke(name, ...args);
}

function listen(name, cb) {
  const listener = (_event, ...args) => cb(...args);
  ipcRenderer.on(name, listener);
  return () => ipcRenderer.removeListener(name, listener);
}

contextBridge.exposeInMainWorld('api', {
  status: () => channel('status'),
  loadDump: () => channel('loadDump'),
  onDumpBegin: (cb) => listen('dump:begin', cb),
  // Each chunk is acked as it reaches the renderer so main's 4-chunk window can
  // keep reading. Callers that hand the chunk to a worker may ack again; main
  // clamps the counter, and a duplicate ack only resumes an already-running stream.
  onDumpChunk: (cb) =>
    listen('dump:chunk', (chunk, received, total, id) => {
      try {
        cb(chunk, received, total, id);
      } finally {
        if (typeof id === 'number') ipcRenderer.send('dump:ack', id);
      }
    }),
  onDumpEnd: (cb) => listen('dump:end', cb),
  dumpAck: (id) => ipcRenderer.send('dump:ack', id),
  refresh: () => channel('refresh'),
  loadGameShortlist: () => channel('loadGameShortlist'),
  fmStatus: () => channel('fmStatus'),
  diagnostics: () => channel('diagnostics'),
  clearData: () => channel('clearData'),
  scanConfig: () => channel('scanConfig'),
  setScanConfig: (db) => channel('setScanConfig', db),
  exportFmf: (name, ids) => channel('exportFmf', name, ids),
  importFmf: () => channel('importFmf'),
  historyAdd: (manager, gameDate, players) => channel('historyAdd', manager, gameDate, players),
  historyDeltas: (manager, since) => channel('historyDeltas', manager, since),
  historySeries: (uid, manager) => channel('historySeries', uid, manager),
  historyClear: (manager, gameDate) => channel('historyClear', manager, gameDate),
});

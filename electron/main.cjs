'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const net = require('net');
const crypto = require('crypto');
const zlib = require('zlib');
const { spawn, execFile } = require('child_process');
const { pathToFileURL } = require('url');
const { app, BrowserWindow, ipcMain, dialog, session, Menu } = require('electron');

const APP_DIR = __dirname;
const ROOT_DIR = path.join(APP_DIR, '..');
const DATA_DIR = path.join(
  process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'),
  'FM27MetaScout',
);
const HIST_DIR = path.join(DATA_DIR, 'history');
const HIST_MAX_DATES = 120;
const SCAN_IDLE_MS = 60000;
const SCAN_HARD_CAP_MS = 300000;
const CHUNK_SIZE = 1024 * 1024;
const DUMP_WINDOW = 4;
const FMF_IMPORT_LIMIT = 32 * 1024 * 1024;

const dumpPath = () => path.join(DATA_DIR, 'dump.json');
const shortlistPath = () => path.join(DATA_DIR, 'shortlist.json');
const statusPath = () => path.join(DATA_DIR, 'status.json');
const diagnosticsPath = () => path.join(DATA_DIR, 'diagnostics.txt');
const configPath = () => path.join(DATA_DIR, 'scan-config.json');

let mainWindow = null;
let activeScan = null;
let activeDump = null;
let dumpSeq = 0;
const acks = new Map();
let histCache = null;
let histCacheFile = null;

// ---------- small helpers ----------

function ensureDataDir() {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  } catch {
    /* the reader may already own the folder */
  }
  try {
    fs.mkdirSync(HIST_DIR, { recursive: true });
  } catch {
    /* history writes report their own failures */
  }
}

function writeJsonAtomic(file, obj, tmpName) {
  ensureDataDir();
  const tmp = tmpName ? path.join(path.dirname(file), tmpName) : file + '.tmp';
  try {
    fs.writeFileSync(tmp, JSON.stringify(obj));
    fs.renameSync(tmp, file);
    return true;
  } catch {
    // A status write happens from timers and exit handlers, where a throw would
    // take the process down. Callers that need the failure check the result.
    return false;
  }
}

async function writeJsonAtomicAsync(file, obj) {
  await fs.promises.mkdir(path.dirname(file), { recursive: true });
  const tmp = file + '.tmp';
  await fs.promises.writeFile(tmp, JSON.stringify(obj));
  await fs.promises.rename(tmp, file);
}

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

function cancelDump() {
  const cur = activeDump;
  if (!cur) return;
  activeDump = null;
  try {
    cur.rs.destroy();
  } catch {
    /* the stream is already closed */
  }
  cur.cancel();
}

function sendTo(sender, channel, ...args) {
  if (sender && !sender.isDestroyed()) sender.send(channel, ...args);
}

// ---------- FMF archive support ----------

const u32 = (n) => {
  const b = Buffer.alloc(4);
  b.writeUInt32LE(n >>> 0);
  return b;
};
const u64 = (n) => {
  const b = Buffer.alloc(8);
  b.writeBigUInt64LE(BigInt(n));
  return b;
};
const str = (s) => {
  const b = Buffer.from(String(s), 'utf8');
  return Buffer.concat([u32(b.length), b]);
};

function encryptedMember(plain) {
  const key = crypto.randomBytes(16);
  const iv = crypto.randomBytes(16);
  const packed = zlib.zstdCompressSync(plain);
  const cipher = crypto.createCipheriv('aes-128-ctr', key, iv);
  return Buffer.concat([u32(16), u32(16), key, iv, cipher.update(packed), cipher.final()]);
}

function slf(name, ids) {
  const sig = Buffer.alloc(4);
  sig.writeUInt32LE(0x008cd257);
  const list = Buffer.alloc(ids.length * 4);
  ids.forEach((id, i) => list.writeUInt32LE(id >>> 0, i * 4));
  return Buffer.concat([
    Buffer.from([3, 1, 0x66, 0x6c, 0x73, 0x2e, 2, 0, 1]),
    sig,
    str(name),
    u32(ids.length),
    list,
    Buffer.from([0]),
  ]);
}

function details(name) {
  return Buffer.concat([
    Buffer.from([3, 1, 0x6d, 0x6f, 0x61, 0x2e, 4, 0]),
    str('PLAYER_SHORTLIST_TYPE_HANDLER'),
    str(name),
    Buffer.alloc(10),
    Buffer.alloc(16, 0xff),
    str('Player'),
    Buffer.from([1, 0, 1, 0, 2, 0xba, 0x56, 0, 0, 1, 0, 0x10, 1]),
  ]);
}

const THUMB = Buffer.from([1, 0, 0, 0, 0, 0, 0, 0, 0, 0]);

function manifest(name, members) {
  const stamp = Buffer.from('00096e88f1ffffff', 'hex');
  const entry = (parts, m) =>
    Buffer.concat([
      ...parts.map(str),
      u64(m.offset),
      u64(m.data.length),
      u64(m.plain.length),
      stamp,
      stamp,
    ]);
  return Buffer.concat([
    str(name),
    u32(2),
    entry(['image', '.img'], members[1]),
    entry([name, '.slf'], members[2]),
    u32(1),
    str('_data'),
    u32(1),
    entry(['details', '.aom'], members[0]),
    u32(0),
  ]);
}

function createShortlistFmf(name, inputIds) {
  name =
    String(name || 'Shortlist')
      .replace(/[\\/:*?"<>|]/g, '_')
      .trim()
      .slice(0, 80) || 'Shortlist';
  const ids = [
    ...new Set(
      (inputIds || [])
        .map(Number)
        .filter(Number.isInteger)
        .filter((n) => n > 0 && n <= 0xffffffff),
    ),
  ];
  if (!ids.length) throw new Error('shortlist is empty');
  const plains = [details(name), THUMB, slf(name, ids)];
  let offset = 0;
  const members = plains.map((plain) => {
    const data = encryptedMember(plain);
    const m = { plain, data, offset };
    offset += data.length;
    return m;
  });
  const body = Buffer.concat(members.map((m) => m.data));
  const outer = Buffer.concat([
    Buffer.from([2, 1, 0x61, 0x66, 0x65, 0x2e, 8, 0, 0]),
    u32(body.length + 17),
    Buffer.from([0, 0, 0, 0, 0x11]),
    Buffer.alloc(7),
    Buffer.from([3]),
  ]);
  const index = zlib.zstdCompressSync(manifest(name, members));
  return {
    name,
    ids,
    data: Buffer.concat([outer, body, Buffer.from([2, 1, 0x66, 0x6d, 0x66, 0x2e, 8, 0, 0]), index]),
  };
}

function readText(buf, cursor) {
  if (cursor.pos + 4 > buf.length) throw new Error('Truncated manifest.');
  const n = buf.readUInt32LE(cursor.pos);
  cursor.pos += 4;
  if (n > 1024 * 1024 || cursor.pos + n > buf.length) throw new Error('Invalid manifest string.');
  const value = buf.subarray(cursor.pos, cursor.pos + n).toString('utf8');
  cursor.pos += n;
  return value;
}

function parseManifest(buf) {
  const c = { pos: 0 };
  const title = readText(buf, c);
  const members = [];
  const entries = (count) => {
    for (let i = 0; i < count; i++) {
      const parts = [];
      for (;;) {
        const part = readText(buf, c);
        parts.push(part);
        if (part.startsWith('.')) break;
        if (parts.length > 16) throw new Error('Invalid manifest padding.');
      }
      if (c.pos + 40 > buf.length) throw new Error('Truncated manifest entry.');
      const offset = Number(buf.readBigUInt64LE(c.pos));
      c.pos += 8;
      const stored = Number(buf.readBigUInt64LE(c.pos));
      c.pos += 8;
      const plain = Number(buf.readBigUInt64LE(c.pos));
      c.pos += 8;
      c.pos += 16;
      members.push({ parts, offset, stored, plain });
    }
  };
  if (c.pos + 4 > buf.length) throw new Error('Incomplete manifest.');
  const regular = buf.readUInt32LE(c.pos);
  c.pos += 4;
  entries(regular);
  if (c.pos + 4 <= buf.length) {
    const roots = buf.readUInt32LE(c.pos);
    c.pos += 4;
    for (let r = 0; r < roots; r++) {
      const root = readText(buf, c);
      if (c.pos + 4 > buf.length) throw new Error('Truncated manifest tree.');
      const children = buf.readUInt32LE(c.pos);
      c.pos += 4;
      const before = members.length;
      entries(children);
      for (let i = before; i < members.length; i++) members[i].parts.unshift(root);
    }
  }
  return { title, members };
}

// FMF members are zstd in v8 and deflate/gzip (or plain) elsewhere; the stored
// version byte is unreliable across game builds, so sniff the payload instead.
function decompressSniffed(buf) {
  try {
    if (buf.length >= 4 && buf.readUInt32LE(0) === 0xfd2fb528) return zlib.zstdDecompressSync(buf);
    if (buf.length >= 2 && buf[0] === 0x78) return zlib.inflateSync(buf);
    if (buf.length >= 2 && buf[0] === 0x1f && buf[1] === 0x8b) return zlib.gunzipSync(buf);
  } catch {
    /* a false magic match falls through to the plain payload */
  }
  return buf;
}

function importShortlistFmf(file) {
  if (!Buffer.isBuffer(file) || file.length < 64) throw new Error('FMF file is too small.');
  if (file.subarray(0, 2).toString('hex') !== '0201' || file.subarray(2, 6).toString('ascii') !== 'afe.')
    throw new Error('Not an FMF shortlist archive.');
  const version = file[6];
  if (version !== 7 && version !== 8) throw new Error('FMF version ' + version + ' is not supported.');
  const marker = Buffer.from([2, 1, 0x66, 0x6d, 0x66, 0x2e, version, 0, 0]);
  const inner = file.lastIndexOf(marker);
  if (inner < 26) throw new Error('FMF manifest not found.');
  const manifest = parseManifest(decompressSniffed(file.subarray(inner + 9)));
  const slfEntry = manifest.members.find((m) => m.parts.at(-1) === '.slf');
  if (
    !slfEntry ||
    slfEntry.offset < 0 ||
    slfEntry.stored < 40 ||
    26 + slfEntry.offset + slfEntry.stored > inner
  )
    throw new Error('Shortlist payload (.slf) not found.');
  const start = 26 + slfEntry.offset;
  if (file.readUInt32LE(start) !== 16 || file.readUInt32LE(start + 4) !== 16)
    throw new Error('Invalid shortlist encryption header.');
  const key = file.subarray(start + 8, start + 24);
  const iv = file.subarray(start + 24, start + 40);
  const decipher = crypto.createDecipheriv('aes-128-ctr', key, iv);
  let payload = Buffer.concat([
    decipher.update(file.subarray(start + 40, start + slfEntry.stored)),
    decipher.final(),
  ]);
  payload = decompressSniffed(payload);
  if (payload.length < 18 || payload.subarray(0, 6).toString('hex') !== '0301666c732e')
    throw new Error('Invalid .slf payload.');
  let p = 13;
  const nameLength = payload.readUInt32LE(p);
  p += 4;
  if (nameLength > 4096 || p + nameLength + 4 > payload.length) throw new Error('Invalid shortlist name.');
  const name = payload.subarray(p, p + nameLength).toString('utf8');
  p += nameLength;
  const count = payload.readUInt32LE(p);
  p += 4;
  if (count > 500000 || p + count * 4 > payload.length) throw new Error('Invalid player count.');
  const ids = new Array(count);
  for (let i = 0; i < count; i++) ids[i] = payload.readUInt32LE(p + i * 4);
  return {
    name: name || manifest.title,
    ids: [...new Set(ids.filter((id) => id && id !== 0xffffffff))],
    version,
  };
}

// ---------- history ----------

function histSlug(manager) {
  const raw = String(manager || 'default');
  const s = raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  const hash = crypto.createHash('sha1').update(raw).digest('hex').slice(0, 8);
  return (s || 'default').slice(0, 60) + '-' + hash;
}
const histFile = (manager) => path.join(HIST_DIR, histSlug(manager) + '.json');
const histResetFile = (manager) => histFile(manager) + '.reset';

async function loadHist(manager) {
  const file = histFile(manager);
  if (histCacheFile === file && histCache) return histCache;
  let h = { manager: String(manager || 'default'), dates: [], players: {} };
  try {
    h = JSON.parse(await fs.promises.readFile(file, 'utf8'));
  } catch {
    /* no history yet */
  }
  histCache = h;
  histCacheFile = file;
  return h;
}

function lastPoint(entries, dates) {
  for (let i = dates.length - 1; i >= 0; i--) {
    const e = entries[dates[i]];
    if (e) return e;
  }
  return null;
}

function normalizeSnapshot(players) {
  if (!players) return {};
  if (Array.isArray(players)) {
    const out = {};
    for (const p of players) {
      if (!p) continue;
      const uid = p.id ?? p.uid;
      if (uid == null) continue;
      const tuple = [Number(p.ca ?? 0), Number(p.pa ?? 0), p.value == null ? null : Number(p.value)];
      if (!Number.isFinite(tuple[0]) || !Number.isFinite(tuple[1])) continue;
      if (tuple[2] !== null && !Number.isFinite(tuple[2])) continue;
      out[uid] = tuple;
    }
    return out;
  }
  return players;
}

function dayGap(a, b) {
  const ta = Date.parse(a + 'T00:00:00Z');
  const tb = Date.parse(b + 'T00:00:00Z');
  if (!Number.isFinite(ta) || !Number.isFinite(tb)) return Infinity;
  return Math.abs(ta - tb) / 86400000;
}

function snapshotDate(gameDate) {
  if (typeof gameDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(gameDate)) return null;
  return Number.isFinite(Date.parse(gameDate + 'T00:00:00Z')) ? gameDate : null;
}

async function mergeSnapshot(manager, gameDate, players) {
  const date = snapshotDate(gameDate);
  if (!date) throw new Error('gameDate must be a YYYY-MM-DD date');
  let resetThrough = '';
  try {
    resetThrough = (await fs.promises.readFile(histResetFile(manager), 'utf8')).trim();
  } catch {
    /* no reset */
  }
  if (resetThrough && date <= resetThrough) return { ok: true, dates: 0, added: 0, reset: true };

  const h = await loadHist(manager);
  const lastDate = h.dates.length ? h.dates[h.dates.length - 1] : null;
  if (lastDate && lastDate >= date) {
    // A rewind is usually an old save being loaded; wiping newer points would lose
    // data. Only treat it as an explicit re-snapshot when it is the same day (or a
    // single day back) — otherwise ignore the snapshot and keep what we have.
    if (lastDate !== date && dayGap(lastDate, date) > 1)
      return { ok: true, dates: h.dates.length, added: 0, ignored: true };
    const drop = new Set(h.dates.filter((d) => d >= date));
    h.dates = h.dates.filter((d) => d < date);
    for (const uid of Object.keys(h.players)) {
      const e = h.players[uid];
      for (const d of drop) delete e[d];
      if (!Object.keys(e).length) delete h.players[uid];
    }
  }

  let added = 0;
  for (const uid in players) {
    const [ca, pa, val] = players[uid];
    const entries = h.players[uid];
    const prev = entries ? lastPoint(entries, h.dates) : null;
    const valJump = prev ? Math.abs((val ?? 0) - (prev[2] ?? 0)) > Math.max(10000, (prev[2] ?? 0) * 0.025) : true;
    if (prev && prev[0] === ca && prev[1] === pa && !valJump) continue;
    (h.players[uid] || (h.players[uid] = {}))[date] = [ca, pa, val];
    added++;
  }
  h.dates.push(date);

  if (h.dates.length > HIST_MAX_DATES) {
    const cut = h.dates.length - HIST_MAX_DATES;
    const dropped = h.dates.slice(0, cut);
    const newBase = h.dates[cut];
    for (const uid of Object.keys(h.players)) {
      const e = h.players[uid];
      let base = null;
      for (const d of dropped) if (e[d]) { base = e[d]; delete e[d]; }
      if (base && !e[newBase]) e[newBase] = base;
      if (!Object.keys(e).length) delete h.players[uid];
    }
    h.dates = h.dates.slice(cut);
  }

  await writeJsonAtomicAsync(histFile(manager), h);
  if (resetThrough) {
    try {
      await fs.promises.unlink(histResetFile(manager));
    } catch {
      /* retry on a later snapshot */
    }
  }
  histCache = h;
  histCacheFile = histFile(manager);
  return { ok: true, dates: h.dates.length, added };
}

async function historyDeltas(manager, since) {
  const h = await loadHist(manager);
  const ref = String(since || '');
  const idx = new Map(h.dates.map((d, i) => [d, i]));
  const p = {};
  if (!ref) return { dates: h.dates, ref: null, p };
  for (const uid in h.players) {
    const e = h.players[uid];
    const keys = Object.keys(e).sort();
    if (!keys.length) continue;
    const firstIndex = idx.get(keys[0]) ?? null;
    let base = null;
    let baseKey = null;
    for (const k of keys) {
      if (k > ref) break;
      base = e[k];
      baseKey = k;
    }
    const baseIndex = baseKey == null ? null : idx.get(baseKey) ?? null;
    // Keep the baseline value, baseline index and first-seen index separate.
    // The renderer uses these for Value-before, Growth and the "new player" test.
    p[uid] = base
      ? [base[0], base[1], base[2], baseIndex, firstIndex]
      : [null, null, null, baseIndex, firstIndex];
  }
  return { dates: h.dates, ref, p };
}

// ---------- reader ----------

function readerExe() {
  const roots = app.isPackaged
    ? [path.join(process.resourcesPath, 'app.asar.unpacked'), path.join(process.resourcesPath, 'app.asar')]
    : [ROOT_DIR];
  const rels = [
    ['reader', 'dist', 'FM27MetaScout.Reader.exe'],
    ['reader', 'bin', 'Release', 'net6.0-windows', 'FM27MetaScout.Reader.exe'],
  ];
  for (const root of roots) {
    for (const rel of rels) {
      const p = path.join(root, ...rel);
      try {
        if (fs.statSync(p).isFile()) return p;
      } catch {
        /* not this candidate */
      }
    }
  }
  return null;
}

function stopScan() {
  if (!activeScan) return;
  const child = activeScan;
  activeScan = null;
  child.appStopped = true;
  try {
    child.kill();
  } catch {
    /* already gone */
  }
}

function writeStatus(obj) {
  writeJsonAtomic(statusPath(), obj, 'status.app.tmp');
}

const EXIT_MESSAGES = {
  2: 'Football Manager is not running. Start the game, open your save, then scan again.',
  3: 'Another scan is already running. Wait for it to finish, then try again.',
  4: 'Football Manager is running with elevated permissions, so its memory cannot be read. Start the game normally and try again.',
  64: 'The reader was started with an unknown mode. Reinstall the app.',
};

function refresh() {
  // An open dump stream keeps dump.json locked, which blocks the reader's
  // File.Move (it retries for ~15 s). Release it before starting a new scan.
  cancelDump();
  if (activeScan) return { started: false };
  const exe = readerExe();
  if (!exe) {
    writeStatus({ state: 'error', error: 'FM27 MetaScout reader is missing. Reinstall the app.' });
    return { started: false };
  }
  writeStatus({ state: 'scanning' });
  let child;
  try {
    child = spawn(exe, ['scan'], { windowsHide: true, stdio: 'ignore', cwd: path.dirname(exe) });
  } catch (e) {
    writeStatus({ state: 'error', error: 'Could not start the reader: ' + String(e.message || e) });
    return { started: false };
  }
  activeScan = child;
  let settled = false;
  const finishScan = () => {
    if (settled) return;
    settled = true;
    clearInterval(idleTimer);
    clearTimeout(hardTimer);
  };
  // Idle-based watchdog: the reader rewrites status.json while it works, so a
  // fresh mtime means progress. A scan that stops writing for 60 s is stuck.
  let lastMtime = 0;
  let lastTick = Date.now();
  const idleTimer = setInterval(() => {
    if (settled) return;
    if (child.appStopped) {
      finishScan();
      return;
    }
    let mtime = 0;
    try {
      mtime = fs.statSync(statusPath()).mtimeMs;
    } catch {
      /* status not written yet */
    }
    const now = Date.now();
    if (mtime !== lastMtime) {
      lastMtime = mtime;
      lastTick = now;
      return;
    }
    if (now - lastTick < SCAN_IDLE_MS) return;
    finishScan();
    if (activeScan === child) activeScan = null;
    try {
      child.kill();
    } catch {
      /* already gone */
    }
    writeStatus({
      state: 'error',
      error: 'The scan stalled and was stopped. Try again, or check diagnostics.',
    });
  }, 1000);
  const hardTimer = setTimeout(() => {
    if (settled) return;
    if (child.appStopped) {
      finishScan();
      return;
    }
    finishScan();
    if (activeScan === child) activeScan = null;
    try {
      child.kill();
    } catch {
      /* already gone */
    }
    writeStatus({
      state: 'error',
      error: 'The scan took longer than 5 minutes and was stopped. Try again.',
    });
  }, SCAN_HARD_CAP_MS);
  child.on('error', (e) => {
    finishScan();
    if (activeScan === child) activeScan = null;
    writeStatus({ state: 'error', error: 'Could not start the reader: ' + String(e.message || e) });
  });
  child.on('exit', (code) => {
    finishScan();
    if (activeScan === child) activeScan = null;
    // A scan we killed ourselves (clearData, window closed) must not leave an
    // error status behind.
    if (child.appStopped) return;
    if (code === 0) return;
    const st = readJson(statusPath(), null);
    if (st && st.state === 'error') return;
    writeStatus({
      state: 'error',
      error: EXIT_MESSAGES[code] || 'The scan stopped before finishing (exit code ' + code + ').',
    });
  });
  return { started: true };
}

function loadGameShortlist() {
  cancelDump();
  if (activeScan) return Promise.resolve({ ok: false, error: 'A reader operation is already running.' });
  const exe = readerExe();
  if (!exe) return Promise.resolve({ ok: false, error: 'FM27 MetaScout reader is missing. Reinstall the app.' });

  let child;
  try {
    child = spawn(exe, ['shortlist'], { windowsHide: true, stdio: 'ignore', cwd: path.dirname(exe) });
  } catch (e) {
    return Promise.resolve({ ok: false, error: 'Could not start the reader: ' + String(e.message || e) });
  }

  activeScan = child;
  return new Promise((resolve) => {
    let settled = false;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (activeScan === child) activeScan = null;
      resolve(result);
    };
    const timer = setTimeout(() => {
      child.appStopped = true;
      try {
        child.kill();
      } catch {
        /* already gone */
      }
      finish({ ok: false, error: 'The game shortlist read took longer than 5 minutes.' });
    }, SCAN_HARD_CAP_MS);

    child.on('error', (e) => {
      finish({ ok: false, error: 'Could not start the reader: ' + String(e.message || e) });
    });
    child.on('exit', (code) => {
      if (child.appStopped) {
        finish({ ok: false, error: 'The game shortlist read was cancelled.' });
        return;
      }
      const result = readJson(shortlistPath(), null);
      if (code === 0 && result?.state === 'done' && Array.isArray(result.gameShortlist)) {
        const ids = result.gameShortlist
          .map(Number)
          .filter((id) => Number.isSafeInteger(id) && id > 0);
        if (ids.length) {
          finish({
            ok: true,
            ids: [...new Set(ids)],
            gameVersion: result.gameVersion || null,
          });
          return;
        }
      }
      finish({
        ok: false,
        error: result?.error || `The reader could not read the game shortlist (exit code ${code ?? 'unknown'}).`,
      });
    });
  });
}

// ---------- IPC ----------

function registerIpc() {
  ipcMain.handle('status', () => {
    let dumpSize = null;
    try {
      dumpSize = fs.statSync(dumpPath()).size;
    } catch {
      /* no dump */
    }
    return {
      dataDir: DATA_DIR,
      hasDump: dumpSize !== null,
      dumpSize,
      reader: readJson(statusPath(), null),
    };
  });

  ipcMain.handle('loadDump', async (event) => {
    const id = ++dumpSeq;
    const sender = event.sender;
    // Announce the new generation before the cancelled stream's end event can
    // arrive, so the renderer can tell the two apart.
    sendTo(sender, 'dump:begin', id);
    // A new request supersedes any stream still open; the reader's File.Move
    // needs dump.json unlocked, and two overlapping streams corrupt each other.
    cancelDump();
    let total = 0;
    try {
      total = fs.statSync(dumpPath()).size;
    } catch {
      sendTo(sender, 'dump:end', false, id);
      return { ok: false, id };
    }
    const rs = fs.createReadStream(dumpPath(), { highWaterMark: CHUNK_SIZE });
    return new Promise((resolve) => {
      let received = 0;
      let inflight = 0;
      let done = false;
      const finish = (ok) => {
        if (done) return;
        done = true;
        acks.delete(id);
        if (activeDump && activeDump.rs === rs) activeDump = null;
        sendTo(sender, 'dump:end', ok, id);
        resolve({ ok, id });
      };
      acks.set(id, () => {
        if (inflight > 0) inflight--;
        if (inflight < DUMP_WINDOW && rs.isPaused()) rs.resume();
      });
      activeDump = { rs, id, cancel: () => finish(false) };
      rs.on('data', (chunk) => {
        if (done) return;
        // A crashed renderer never acks; without this the paused stream (and the
        // promise) would never settle.
        if (!sender || sender.isDestroyed()) {
          finish(false);
          return;
        }
        received += chunk.length;
        const buffer = chunk.buffer.slice(chunk.byteOffset, chunk.byteOffset + chunk.byteLength);
        inflight++;
        sendTo(sender, 'dump:chunk', buffer, received, total, id);
        if (inflight >= DUMP_WINDOW) rs.pause();
      });
      rs.on('error', () => finish(false));
      rs.on('close', () => finish(false));
      rs.on('end', () => finish(received === total));
    });
  });

  ipcMain.on('dump:ack', (_event, id) => {
    const ack = acks.get(id);
    if (ack) ack();
  });

  ipcMain.handle('refresh', () => refresh());
  ipcMain.handle('loadGameShortlist', () => loadGameShortlist());

  ipcMain.handle('fmStatus', () => new Promise((resolve) => {
    execFile('tasklist', ['/FI', 'IMAGENAME eq fm.exe', '/NH'], { windowsHide: true }, (err, out) => {
      resolve({ running: !err && /fm\.exe/i.test(out || '') });
    });
  }));

  ipcMain.handle('diagnostics', () => {
    const file = diagnosticsPath();
    let first = null;
    try {
      first = fs.statSync(file);
      const text = fs.readFileSync(file, 'utf8');
      const second = fs.statSync(file);
      // The reader may still be appending; one retry avoids a half-written file.
      if (first.size === second.size) return text;
    } catch {
      return '';
    }
    return new Promise((resolve) => {
      setTimeout(() => {
        try {
          resolve(fs.readFileSync(file, 'utf8'));
        } catch {
          resolve('');
        }
      }, 150);
    });
  });

  ipcMain.handle('clearData', async () => {
    // The reader would keep writing status/dump files over the ones we delete.
    stopScan();
    cancelDump();
    const removed = [];
    try {
      if (fs.existsSync(DATA_DIR)) {
        for (const name of fs.readdirSync(DATA_DIR)) {
          if (/^(dump|shortlist|status|diagnostics|scan-config)/i.test(name)) {
            try {
              fs.unlinkSync(path.join(DATA_DIR, name));
              removed.push(name);
            } catch (e) {
              if (e.code !== 'ENOENT') {
                return { ok: false, error: 'Could not remove ' + name + ': ' + String(e.message || e), removed };
              }
            }
          }
        }
      }
      fs.rmSync(HIST_DIR, { recursive: true, force: true });
    } catch (e) {
      return { ok: false, error: String(e.message || e), removed };
    }
    histCache = null;
    histCacheFile = null;
    return { ok: true, removed };
  });

  ipcMain.handle('scanConfig', () => {
    const cfg = readJson(configPath(), null);
    if (cfg && ['men', 'women', 'both'].includes(cfg.db)) return { db: cfg.db };
    // Legacy configs used a boolean includeWomen instead of db.
    if (cfg && cfg.includeWomen === true) return { db: 'both' };
    return { db: 'men' };
  });

  ipcMain.handle('setScanConfig', (_event, input) => {
    const db = ['men', 'women', 'both'].includes(input) ? input : 'men';
    if (!writeJsonAtomic(configPath(), { db })) throw new Error('Could not save the scan configuration.');
    return { db };
  });

  ipcMain.handle('exportFmf', async (_event, name, ids) => {
    const out = createShortlistFmf(name, ids);
    const result = await dialog.showSaveDialog({
      parent: mainWindow || undefined,
      title: 'Export shortlist',
      defaultPath: path.join(os.homedir(), 'Documents', out.name.replace(/[^a-z0-9 _.-]/gi, '_') + '.fmf'),
      filters: [{ name: 'FM shortlist', extensions: ['fmf'] }],
    });
    if (result.canceled || !result.filePath) return [];
    const tmp = result.filePath + '.tmp';
    try {
      fs.writeFileSync(tmp, out.data);
      fs.renameSync(tmp, result.filePath);
    } catch (e) {
      try {
        fs.unlinkSync(tmp);
      } catch {
        /* nothing to clean up */
      }
      throw e;
    }
    return Array.from(out.data);
  });

  ipcMain.handle('importFmf', async () => {
    const result = await dialog.showOpenDialog({
      parent: mainWindow || undefined,
      title: 'Import shortlist',
      properties: ['openFile'],
      filters: [{ name: 'FM shortlist', extensions: ['fmf'] }],
    });
    if (result.canceled || !result.filePaths.length) return { name: '', ids: [] };
    const file = result.filePaths[0];
    const size = fs.statSync(file).size;
    if (size > FMF_IMPORT_LIMIT)
      throw new Error('That FMF file is ' + Math.round(size / 1048576) + ' MB; shortlist files must be under 32 MB.');
    const out = importShortlistFmf(fs.readFileSync(file));
    return { name: out.name, ids: out.ids };
  });

  ipcMain.handle('historyAdd', (_event, manager, gameDate, players) => {
    if (!gameDate || !players) throw new Error('gameDate/players missing');
    return mergeSnapshot(manager, String(gameDate), normalizeSnapshot(players));
  });

  ipcMain.handle('historyDeltas', (_event, manager, since) => historyDeltas(manager, since));

  ipcMain.handle('historySeries', async (_event, uid, manager) => {
    const h = await loadHist(manager);
    return { dates: h.dates, entries: h.players[String(uid)] || {} };
  });

  ipcMain.handle('historyClear', async (_event, manager, gameDate) => {
    const file = histFile(manager);
    ensureDataDir();
    let deleted = false;
    try {
      await fs.promises.unlink(file);
      deleted = true;
    } catch (e) {
      if (e.code !== 'ENOENT') throw e;
    }
    // The marker is stale either way: without a date it would block the next
    // snapshot forever, and with a date it is rewritten just below.
    try {
      await fs.promises.unlink(histResetFile(manager));
    } catch (e) {
      if (e.code !== 'ENOENT') throw e;
    }
    if (gameDate) {
      const date = snapshotDate(String(gameDate));
      if (date) await fs.promises.writeFile(histResetFile(manager), date);
    }
    if (histCacheFile === file) {
      histCache = null;
      histCacheFile = null;
    }
    return { ok: true, deleted };
  });
}

// ---------- window ----------

function viteRunning() {
  return new Promise((resolve) => {
    const socket = net.createConnection({ host: '127.0.0.1', port: 5173 });
    let done = false;
    const finish = (ok) => {
      if (done) return;
      done = true;
      socket.destroy();
      resolve(ok);
    };
    socket.setTimeout(400);
    socket.on('connect', () => finish(true));
    socket.on('error', () => finish(false));
    socket.on('timeout', () => finish(false));
  });
}

const RENDERER_DIR = path.join(ROOT_DIR, 'dist', 'renderer');

// style-src keeps 'unsafe-inline' because views bind :style for table layout.
const cspFor = (devUrl) =>
  [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "font-src 'self' data:",
    devUrl ? `connect-src 'self' ${devUrl} ${devUrl.replace('http:', 'ws:')}` : "connect-src 'self'",
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'none'",
  ].join('; ');

async function createWindow() {
  const dev = !app.isPackaged && process.env.NODE_ENV !== 'production' && (await viteRunning());
  const devUrl = dev ? 'http://localhost:5173' : null;
  const appUrl = devUrl || pathToFileURL(path.join(RENDERER_DIR, 'index.html')).toString();
  // The renderer bundle lives here; nothing else on disk is served to the window.
  const rendererUrl = pathToFileURL(RENDERER_DIR + path.sep).toString();

  session.defaultSession.setPermissionRequestHandler((_w, _p, cb) => cb(false));

  session.defaultSession.webRequest.onBeforeRequest({ urls: ['<all_urls>'] }, (details, callback) => {
    const url = details.url;
    const ok =
      url === appUrl ||
      url.startsWith(rendererUrl) ||
      url.startsWith('data:') ||
      url.startsWith('blob:') ||
      url.startsWith('about:') ||
      (devUrl ? url.startsWith(devUrl) || url.startsWith(devUrl.replace('http:', 'ws:')) : false);
    callback({ cancel: !ok });
  });

  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    callback({
      responseHeaders: { ...details.responseHeaders, 'Content-Security-Policy': [cspFor(devUrl)] },
    });
  });

  const icon = path.join(ROOT_DIR, 'assets', 'icon.ico');
  Menu.setApplicationMenu(null);
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 900,
    minHeight: 600,
    title: 'FM27 MetaScout',
    icon: fs.existsSync(icon) ? icon : undefined,
    webPreferences: {
      preload: path.join(APP_DIR, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
    },
  });

  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (url !== appUrl && !url.startsWith(appUrl + '#') && !(devUrl && url.startsWith(devUrl + '/')))
      event.preventDefault();
  });
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));

  if (devUrl) mainWindow.loadURL(devUrl);
  else mainWindow.loadFile(path.join(RENDERER_DIR, 'index.html'));

  mainWindow.on('closed', () => {
    cancelDump();
    mainWindow = null;
  });
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  registerIpc();
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });
  app.whenReady().then(createWindow);
}

app.on('window-all-closed', () => {
  stopScan();
  cancelDump();
  app.quit();
});

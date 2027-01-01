import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { ensureDir, pathExists } from './paths.mjs';

export const STATE_SCHEMA_VERSION = 1;

export function createEmptyState(repository) {
  return {
    schemaVersion: STATE_SCHEMA_VERSION,
    repository,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    opencode: null,
    mcp: null,
    skills: {},
    collisions: [],
    backups: [],
  };
}

export function loadState(stateFile, repository) {
  if (!pathExists(stateFile)) return createEmptyState(repository);
  let raw;
  try {
    raw = fs.readFileSync(stateFile, 'utf8');
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('state bukan objek JSON');
    }
    return normalizeState(parsed, repository);
  } catch (error) {
    const corrupt = `${stateFile}.corrupt-${Date.now()}`;
    try {
      fs.renameSync(stateFile, corrupt);
      console.warn(`Peringatan: state tidak bisa dibaca (${error.message}); dipindahkan ke ${corrupt}.`);
    } catch {
      console.warn(`Peringatan: state tidak bisa dibaca (${error.message}); mulai dengan state baru.`);
    }
    return createEmptyState(repository);
  }
}

function normalizeState(state, repository) {
  return {
    schemaVersion: STATE_SCHEMA_VERSION,
    repository: state.repository || repository,
    createdAt: state.createdAt || new Date().toISOString(),
    updatedAt: state.updatedAt || new Date().toISOString(),
    opencode: state.opencode || null,
    mcp: state.mcp || null,
    skills: state.skills && typeof state.skills === 'object' ? state.skills : {},
    collisions: Array.isArray(state.collisions) ? state.collisions : [],
    backups: Array.isArray(state.backups) ? state.backups : [],
  };
}

export function saveState(stateFile, state) {
  ensureDir(path.dirname(stateFile));
  state.updatedAt = new Date().toISOString();
  const temporary = `${stateFile}.tmp-${process.pid}`;
  fs.writeFileSync(temporary, `${JSON.stringify(state, null, 2)}\n`, { mode: 0o600 });
  fs.renameSync(temporary, stateFile);
  if (process.platform !== 'win32') {
    try {
      fs.chmodSync(stateFile, 0o600);
    } catch {
      // Best effort; state contains no secrets, only paths.
    }
  }
}

export function timestampForBackup() {
  return new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
}

export function movePath(source, destination) {
  ensureDir(path.dirname(destination));
  try {
    fs.renameSync(source, destination);
  } catch (error) {
    if (error.code !== 'EXDEV') throw error;
    fs.cpSync(source, destination, { recursive: true, dereference: false, verbatimSymlinks: true });
    fs.rmSync(source, { recursive: true, force: true });
  }
}

export function removePath(target) {
  if (!pathExists(target)) return;
  const stat = fs.lstatSync(target);
  if (stat.isDirectory() && !stat.isSymbolicLink()) {
    fs.rmSync(target, { recursive: true, force: true });
  } else {
    fs.unlinkSync(target);
  }
}

export function createBackupManager(stateDir, state, stateFile) {
  let backupRootRel = null;
  let backupRoot = null;

  function ensureBackupRoot() {
    if (backupRoot) return;
    const baseName = timestampForBackup();
    backupRootRel = path.join('backups', baseName);
    backupRoot = path.join(stateDir, backupRootRel);
    let suffix = 1;
    while (pathExists(backupRoot)) {
      backupRootRel = path.join('backups', `${baseName}-${suffix}`);
      backupRoot = path.join(stateDir, backupRootRel);
      suffix += 1;
    }
    ensureDir(backupRoot);
    state.backups.push({ id: baseName, path: backupRootRel, createdAt: new Date().toISOString() });
    saveState(stateFile, state);
  }

  function backupExisting(absPath, meta = {}) {
    if (!pathExists(absPath)) return null;
    const existing = state.collisions.find((entry) => entry.path === absPath);
    if (existing) return existing;
    ensureBackupRoot();
    const hash = crypto.createHash('sha1').update(absPath).digest('hex').slice(0, 10);
    const relative = path.join('files', hash, path.basename(absPath));
    const dest = path.join(backupRoot, relative);
    movePath(absPath, dest);
    const record = {
      path: absPath,
      backup: path.join(backupRootRel, relative),
      kind: meta.kind || 'file',
      name: meta.name || path.basename(absPath),
      createdAt: new Date().toISOString(),
    };
    state.collisions.push(record);
    saveState(stateFile, state);
    return record;
  }

  function restoreCollision(record) {
    const backupAbs = path.join(stateDir, record.backup);
    if (!pathExists(backupAbs)) {
      return { restored: false, reason: 'backup tidak ditemukan' };
    }
    if (pathExists(record.path)) {
      return { restored: false, reason: 'path tujuan sudah terisi; backup dibiarkan' };
    }
    movePath(backupAbs, record.path);
    return { restored: true };
  }

  function restoreCollisions(filter = {}) {
    const results = [];
    for (const record of state.collisions) {
      if (filter.kind && record.kind !== filter.kind) continue;
      if (filter.name && record.name !== filter.name) continue;
      const result = restoreCollision(record);
      results.push({ record, ...result });
    }
    return results;
  }

  return {
    ensureBackupRoot,
    backupExisting,
    restoreCollision,
    restoreCollisions,
    getBackupRoot: () => backupRoot,
    getBackupRootRel: () => backupRootRel,
  };
}

import fs from 'node:fs';
import path from 'node:path';
import { ensureDir, opencodeConfigDir, pathExists } from './paths.mjs';
import { removePath, saveState } from './state.mjs';

function walkFiles(root, relativeDir) {
  const base = path.join(root, relativeDir);
  if (!pathExists(base)) return [];
  const files = [];
  const visit = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        visit(full);
      } else if (entry.isFile()) {
        files.push(path.relative(root, full).split(path.sep).join('/'));
      }
    }
  };
  visit(base);
  return files.sort();
}

export function listOpencodeSourceFiles(root) {
  const files = ['AGENTS.md', 'cli.json'];
  for (const dir of ['agents', 'commands']) {
    files.push(...walkFiles(root, dir));
  }
  return files;
}

export function installOpencode({
  root,
  env,
  state,
  stateFile,
  backup,
  refreshConfig,
}) {
  const configDir = opencodeConfigDir(env);
  ensureDir(configDir);
  const files = listOpencodeSourceFiles(root);
  const previous = state.opencode && state.opencode.configDir === configDir ? state.opencode : null;
  const previouslyOwned = new Set(previous ? previous.files : []);

  for (const relative of files) {
    const source = path.join(root, relative);
    if (!pathExists(source)) throw new Error(`File OpenCode sumber tidak ditemukan: ${relative}`);
    const destination = path.join(configDir, relative);
    if (pathExists(destination) && !previouslyOwned.has(relative)) {
      backup.backupExisting(destination, { kind: 'opencode', name: relative });
    }
    ensureDir(path.dirname(destination));
    fs.copyFileSync(source, destination);
  }

  const seedRelative = 'opencode.jsonc';
  const seedSource = path.join(root, seedRelative);
  const seedDestination = path.join(configDir, seedRelative);
  let seedCreated = false;
  let seedRefreshed = false;
  let seedCreatedByUs = previous?.seed?.createdByUs || false;

  if (!pathExists(seedDestination)) {
    fs.copyFileSync(seedSource, seedDestination);
    seedCreated = true;
    seedCreatedByUs = true;
  } else if (refreshConfig) {
    backup.ensureBackupRoot();
    const backupRoot = backup.getBackupRoot();
    const seedBackup = path.join(backupRoot, 'seed', seedRelative);
    ensureDir(path.dirname(seedBackup));
    fs.copyFileSync(seedDestination, seedBackup);
    fs.copyFileSync(seedSource, seedDestination);
    seedRefreshed = true;
  }

  state.opencode = {
    configDir,
    files,
    seed: {
      path: seedDestination,
      createdByUs: seedCreatedByUs,
      lastRefreshedAt: seedRefreshed ? new Date().toISOString() : previous?.seed?.lastRefreshedAt || null,
    },
    installedAt: new Date().toISOString(),
  };
  saveState(stateFile, state);
  return { configDir, files, seedCreated, seedRefreshed, seedKept: !seedCreated && !seedRefreshed };
}

export function removeOpencode({ state, backup, stateFile }) {
  const result = { removed: 0, restored: 0, skipped: [] };
  const info = state.opencode;
  if (!info) return result;
  const collisionPaths = new Set(
    state.collisions.filter((entry) => entry.kind === 'opencode').map((entry) => entry.path),
  );
  for (const relative of info.files) {
    const destination = path.join(info.configDir, relative);
    if (!pathExists(destination)) continue;
    if (collisionPaths.has(destination)) continue; // restored below
    removePath(destination);
    result.removed += 1;
  }
  for (const entry of [...state.collisions]) {
    if (entry.kind !== 'opencode') continue;
    if (pathExists(entry.path)) removePath(entry.path);
    const restored = backup.restoreCollision(entry);
    if (restored.restored) {
      result.restored += 1;
      state.collisions = state.collisions.filter((item) => item !== entry);
    } else {
      result.skipped.push({ path: entry.path, reason: restored.reason });
    }
  }
  for (const relativeDir of ['agents', 'commands']) {
    const dir = path.join(info.configDir, relativeDir);
    try {
      if (pathExists(dir) && fs.readdirSync(dir).length === 0) fs.rmdirSync(dir);
    } catch {
      // best effort
    }
  }
  state.opencode = null;
  saveState(stateFile, state);
  return result;
}

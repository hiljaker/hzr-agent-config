import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export function repoRoot() {
  const here = path.dirname(fileURLToPath(import.meta.url));
  return path.resolve(here, '..', '..');
}

export function homeDir(env = process.env) {
  return env.HOME || env.USERPROFILE || os.homedir();
}

export function configBase(env = process.env) {
  return env.XDG_CONFIG_HOME || path.join(homeDir(env), '.config');
}

export function opencodeConfigDir(env = process.env) {
  return env.OPENCODE_CONFIG_DIR || path.join(configBase(env), 'opencode');
}

export function stateDir(env = process.env) {
  return env.HZR_STATE_DIR || path.join(configBase(env), 'hzr-agent-config');
}

export function canonicalSkillsDir(env = process.env) {
  return path.join(homeDir(env), '.agents', 'skills');
}

export function pathExists(target) {
  try {
    fs.lstatSync(target);
    return true;
  } catch {
    return false;
  }
}

export function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

export function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

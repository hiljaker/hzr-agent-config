import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { getPathNode, parseJsonc, removeJsonProperty } from './jsonc.mjs';
import { opencodeConfigDir, homeDir, pathExists } from './paths.mjs';
import { runCommand, whichSync } from './proc.mjs';
import { saveState } from './state.mjs';

function tail(text, limit = 1600) {
  const clean = String(text).trim();
  if (clean.length <= limit) return clean;
  return clean.slice(clean.length - limit);
}

export function cbmBinDir(env = process.env) {
  const dataHome = env.XDG_DATA_HOME || path.join(homeDir(env), '.local', 'share');
  return path.join(dataHome, 'hzr-agent-config', 'bin');
}

export function findCbmBinary(env = process.env) {
  const found = whichSync('codebase-memory-mcp', env);
  if (found) return found;
  const home = homeDir(env);
  const binaryName = process.platform === 'win32' ? 'codebase-memory-mcp.exe' : 'codebase-memory-mcp';
  const managed = path.join(cbmBinDir(env), binaryName);
  if (pathExists(managed)) return managed;
  const candidates = [];
  if (process.platform === 'win32') {
    if (env.LOCALAPPDATA) {
      candidates.push(path.join(env.LOCALAPPDATA, 'Programs', 'codebase-memory-mcp', 'codebase-memory-mcp.exe'));
    }
    candidates.push(path.join(home, '.local', 'bin', 'codebase-memory-mcp.exe'));
  } else {
    candidates.push(path.join(home, '.local', 'bin', 'codebase-memory-mcp'));
  }
  for (const candidate of candidates) {
    if (pathExists(candidate)) return candidate;
  }
  return null;
}

export function findOpencodeConfigFile(env = process.env) {
  const dir = opencodeConfigDir(env);
  for (const name of ['opencode.jsonc', 'opencode.json']) {
    const candidate = path.join(dir, name);
    if (pathExists(candidate)) return candidate;
  }
  return null;
}

export function mcpKeys(name) {
  return [
    ['mcp', 'servers', name],
    ['mcp', name],
  ];
}

export function inspectMcpRegistration(file, name) {
  if (!file || !pathExists(file)) return { exists: false };
  const text = fs.readFileSync(file, 'utf8');
  try {
    const root = parseJsonc(text);
    for (const keys of mcpKeys(name)) {
      if (getPathNode(root, keys)) return { exists: true, path: keys };
    }
    return { exists: false };
  } catch (error) {
    return { exists: false, parseError: error.message };
  }
}

export function removeMcpEntryFromText(text, name) {
  let updated = text;
  let changed = false;
  for (const keys of mcpKeys(name)) {
    const result = removeJsonProperty(updated, keys);
    if (result.changed) {
      updated = result.text;
      changed = true;
    }
  }
  return { changed, text: updated };
}

export async function installCodebaseMemory({ env, name, mcpCatalog, state, stateFile, log }) {
  const warnings = [];
  const previous = state.mcp && state.mcp.name === name ? state.mcp : null;
  const existingBinary = findCbmBinary(env);
  let binaryPath = existingBinary;
  let installedByUs = false;
  let preExistingBinary = false;

  if (!binaryPath) {
    const installDir = cbmBinDir(env);
    const url = process.platform === 'win32'
      ? mcpCatalog.installScripts.win32
      : mcpCatalog.installScripts.posix;
    log(`Mengunduh installer resmi codebase-memory-mcp (--skip-config --dir=${installDir})...`);
    const response = await fetch(url);
    if (!response.ok) {
      throw new Error(`gagal mengunduh ${url}: HTTP ${response.status}`);
    }
    const script = await response.text();
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hzr-cbm-'));
    const scriptPath = path.join(tempDir, process.platform === 'win32' ? 'install.ps1' : 'install.sh');
    try {
      fs.mkdirSync(installDir, { recursive: true, mode: 0o755 });
      if (process.platform !== 'win32') {
        try {
          fs.chmodSync(installDir, 0o755);
          fs.chmodSync(path.dirname(installDir), 0o755);
        } catch (error) {
          warnings.push(`Gagal mengatur permission ${installDir}: ${error.message}`);
        }
      }
      fs.writeFileSync(scriptPath, script, { mode: 0o700 });
      const command = process.platform === 'win32' ? 'powershell.exe' : 'bash';
      const args = process.platform === 'win32'
        ? ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', scriptPath, '--skip-config', `--dir=${installDir}`]
        : [scriptPath, '--skip-config', `--dir=${installDir}`];
      const result = runCommand(command, args, { env });
      if (result.error || result.status !== 0) {
        const combined = `${result.stdout}\n${result.stderr}`;
        throw new Error(`installer codebase-memory-mcp gagal: ${result.error ? result.error.message : `exit ${result.status}`}\n${tail(combined)}`);
      }
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
    binaryPath = findCbmBinary(env);
    if (!binaryPath) {
      throw new Error(`codebase-memory-mcp terpasang tetapi binary tidak ditemukan di PATH, ${installDir}, ~/.local/bin, atau lokasi default Windows.`);
    }
    installedByUs = true;
    preExistingBinary = false;
  } else {
    log(`codebase-memory-mcp sudah ada: ${binaryPath} (tidak dipasang ulang).`);
    if (previous && previous.installedByUs && previous.binaryPath === existingBinary) {
      installedByUs = true;
      preExistingBinary = Boolean(previous.preExistingBinary);
    } else {
      installedByUs = false;
      preExistingBinary = true;
    }
  }

  let configFile = findOpencodeConfigFile(env);
  let registration = inspectMcpRegistration(configFile, name);
  if (registration.parseError) {
    warnings.push(`Config OpenCode tidak bisa diparse (${registration.parseError}); registrasi MCP dilewati.`);
  }
  let registeredByUs = false;
  if (registration.exists && previous && previous.registeredByUs && previous.configFile === configFile) {
    registeredByUs = true;
  }

  if (!registration.exists && !registration.parseError) {
    const opencode = whichSync('opencode', env);
    if (!opencode) {
      warnings.push(`opencode CLI tidak ditemukan. Setelah OpenCode terpasang, jalankan: opencode mcp add ${name} --global -- ${binaryPath}`);
    } else {
      const result = runCommand(opencode, ['mcp', 'add', name, '--global', '--', binaryPath], { env });
      if (result.error || result.status !== 0) {
        const combined = `${result.stdout}\n${result.stderr}`;
        warnings.push(`Registrasi MCP via opencode gagal: ${result.error ? result.error.message : `exit ${result.status}`}\n${tail(combined)}`);
      } else {
        configFile = findOpencodeConfigFile(env) || configFile;
        registration = inspectMcpRegistration(configFile, name);
        if (registration.exists) {
          registeredByUs = true;
        } else {
          warnings.push(`opencode mcp add selesai tetapi entri ${name} tidak ditemukan di config OpenCode.`);
        }
      }
    }
  }

  state.mcp = {
    name,
    binaryPath,
    preExistingBinary,
    installedByUs,
    registeredByUs,
    configFile,
    updatedAt: new Date().toISOString(),
  };
  saveState(stateFile, state);
  return { binaryPath, installedByUs, registeredByUs, warnings };
}

export function removeCodebaseMemory({ state, stateFile, env }) {
  const info = state.mcp;
  const result = { registrationRemoved: false, binaryRemoved: false, warnings: [] };
  if (!info) return result;

  if (info.registeredByUs) {
    const file = info.configFile || findOpencodeConfigFile(env);
    if (file && pathExists(file)) {
      try {
        const text = fs.readFileSync(file, 'utf8');
        const updated = removeMcpEntryFromText(text, info.name || 'codebase-memory-mcp');
        if (updated.changed) {
          fs.writeFileSync(file, updated.text);
          result.registrationRemoved = true;
        }
      } catch (error) {
        result.warnings.push(`Gagal menghapus entri MCP dari ${file}: ${error.message}. Hapus manual entri mcp.servers.${info.name}.`);
      }
    } else if (file) {
      result.warnings.push(`Config OpenCode tidak ditemukan di ${file}; entri MCP tidak dihapus.`);
    }
  }

  if (info.installedByUs && info.binaryPath && pathExists(info.binaryPath)) {
    try {
      fs.unlinkSync(info.binaryPath);
      result.binaryRemoved = true;
    } catch (error) {
      result.warnings.push(`Gagal menghapus binary ${info.binaryPath}: ${error.message}`);
    }
  }

  state.mcp = null;
  saveState(stateFile, state);
  return result;
}

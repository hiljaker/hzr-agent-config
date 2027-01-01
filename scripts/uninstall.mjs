#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { removeCodebaseMemory } from './lib/mcp.mjs';
import { removeOpencode } from './lib/opencode.mjs';
import { canonicalSkillsDir, pathExists, readJson, repoRoot, stateDir } from './lib/paths.mjs';
import { requireNode } from './lib/runtime.mjs';
import {
  removeLocalSkillTargets,
  removeSkillsCliOwned,
} from './lib/skills.mjs';
import {
  createBackupManager,
  loadState,
  saveState,
} from './lib/state.mjs';
import {
  confirmKey,
  failure,
  hasInteractiveTerminal,
  heading,
  info,
  success,
  warn,
} from './lib/ui.mjs';

function usage() {
  return [
    'Usage: uninstall.sh [--yes]',
    '',
    'Menghapus config OpenCode yang dipasang installer ini, skill eksternal yang',
    'tercatat di state, skill lokal e2e-devops, dan MCP codebase-memory-mcp bila',
    'dipasang oleh installer. Backup dan opencode.jsonc dipertahankan.',
    '',
    'Options:',
    '  --yes, -y   Lewati konfirmasi.',
    '  --help, -h  Tampilkan bantuan.',
  ].join('\n');
}

function parseUninstallArgs(argv) {
  const options = { yes: false, help: false };
  for (const arg of argv) {
    if (arg === '--yes' || arg === '-y') options.yes = true;
    else if (arg === '--help' || arg === '-h') options.help = true;
    else throw new Error(`Opsi tidak dikenal: ${arg}`);
  }
  return options;
}

async function main() {
  if (!requireNode()) return 1;
  let options;
  try {
    options = parseUninstallArgs(process.argv.slice(2));
  } catch (error) {
    failure(error.message);
    console.error(usage());
    return 1;
  }
  if (options.help) {
    console.log(usage());
    return 0;
  }
  if (!options.yes && !hasInteractiveTerminal()) {
    failure('Tidak ada terminal interaktif. Jalankan ulang dengan --yes.');
    return 1;
  }

  const root = repoRoot();
  const env = process.env;
  const manifest = readJson(path.join(root, 'manifest.json'));
  const stateDirPath = stateDir(env);
  const stateFile = path.join(stateDirPath, 'state.json');
  const state = loadState(stateFile, manifest.repository);

  const skillEntries = Object.entries(state.skills);
  if (!state.opencode && !state.mcp && skillEntries.length === 0) {
    info('Tidak ada state instalasi hzr-agent-config; tidak ada yang dihapus.');
    if (pathExists(stateFile)) fs.rmSync(stateFile, { force: true });
    return 0;
  }

  heading('Rencana uninstall');
  if (state.opencode) info(`  OpenCode : ${state.opencode.configDir} (${state.opencode.files.length} file terkelola)`);
  if (skillEntries.length > 0) {
    const external = skillEntries.filter(([, record]) => record.origin === 'skills-cli').length;
    const local = skillEntries.filter(([, record]) => record.origin === 'local').length;
    info(`  Skill    : ${external} eksternal (skills CLI), ${local} lokal`);
  }
  if (state.mcp) info(`  MCP      : ${state.mcp.name}`);
  info('  Dipertahankan: opencode.jsonc (seed), backup, dan file/skill lain di luar state.');

  if (!options.yes) {
    const proceed = await confirmKey('Lanjutkan uninstall? [enter/y = ya, q = batal]');
    if (!proceed) {
      info('Dibatalkan.');
      return 0;
    }
  }

  const backup = createBackupManager(stateDirPath, state, stateFile);
  const failures = [];
  const summary = {
    opencodeRemoved: 0,
    opencodeRestored: 0,
    skillsRemoved: 0,
    localRemoved: 0,
    restores: 0,
    skippedRestores: [],
    keptCanonical: [],
    mcp: null,
  };

  if (state.opencode) {
    try {
      const result = removeOpencode({ state, backup, stateFile });
      summary.opencodeRemoved = result.removed;
      summary.opencodeRestored = result.restored;
      for (const skipped of result.skipped) {
        summary.skippedRestores.push(skipped);
        warn(`Tidak memulihkan backup OpenCode ${skipped.path}: ${skipped.reason}`);
      }
    } catch (error) {
      failures.push(`OpenCode: ${error.message}`);
    }
  }

  const ownedSkills = { ...state.skills };
  const externalSkills = Object.fromEntries(
    Object.entries(ownedSkills).filter(([, record]) => record.origin === 'skills-cli'),
  );
  const failedNames = new Set();
  if (Object.keys(externalSkills).length > 0) {
    info('\nMenghapus skill eksternal lewat skills CLI ...');
    const failuresList = removeSkillsCliOwned({
      skills: externalSkills,
      version: manifest.skillsCliVersion,
      env,
    });
    for (const item of failuresList) {
      failures.push(`skills remove (${item.names.length} skill): ${item.error}`);
      for (const name of item.names) failedNames.add(name);
    }
    for (const name of Object.keys(externalSkills)) {
      if (failedNames.has(name)) continue;
      delete state.skills[name];
      summary.skillsRemoved += 1;
      const canonical = path.join(canonicalSkillsDir(env), name);
      if (pathExists(canonical)) summary.keptCanonical.push(name);
    }
  }

  const canonicalDir = canonicalSkillsDir(env);
  for (const [name, record] of Object.entries(ownedSkills)) {
    if (record.origin !== 'local') continue;
    const canonicalTarget = path.join(canonicalDir, name);
    const result = removeLocalSkillTargets(record, canonicalTarget);
    summary.localRemoved += result.removed.length;
    for (const skipped of result.skipped) {
      failures.push(`skill lokal ${name}: ${skipped.target}: ${skipped.error}`);
    }
    if (result.skipped.length === 0) delete state.skills[name];
  }

  // Restore skills that existed before the installer overwrote them.
  for (const entry of [...state.collisions]) {
    if (entry.kind !== 'skill') continue;
    if (pathExists(entry.path)) {
      summary.skippedRestores.push({ path: entry.path, reason: 'path masih terisi setelah skill dihapus' });
      warn(`Backup ${entry.path} tidak dipulihkan otomatis karena path masih terisi; backup ada di ${entry.backup}.`);
      continue;
    }
    const restored = backup.restoreCollision(entry);
    if (restored.restored) {
      summary.restores += 1;
      state.collisions = state.collisions.filter((item) => item !== entry);
    } else {
      summary.skippedRestores.push({ path: entry.path, reason: restored.reason });
      warn(`Gagal memulihkan ${entry.path}: ${restored.reason}`);
    }
  }

  if (state.mcp) {
    try {
      const result = removeCodebaseMemory({ state, stateFile, env });
      summary.mcp = result;
      for (const warning of result.warnings) warn(warning);
      if (result.warnings.length > 0) failures.push('MCP: sebagian pembersihan gagal (lihat peringatan).');
    } catch (error) {
      failures.push(`MCP: ${error.message}`);
    }
  }

  heading('Selesai');
  info(`  File OpenCode dihapus : ${summary.opencodeRemoved}`);
  info(`  File OpenCode dipulihkan dari backup : ${summary.opencodeRestored}`);
  info(`  Skill eksternal dihapus : ${summary.skillsRemoved}`);
  info(`  Target skill lokal dihapus : ${summary.localRemoved}`);
  info(`  Backup skill dipulihkan : ${summary.restores}`);
  if (summary.keptCanonical.length > 0) {
    info(`  Skill yang masih dipakai agent lain (kanonik dipertahankan): ${summary.keptCanonical.length}`);
  }
  if (summary.mcp) {
    info(`  MCP registrasi dihapus : ${summary.mcp.registrationRemoved ? 'ya' : 'tidak'}`);
    info(`  MCP binary dihapus : ${summary.mcp.binaryRemoved ? 'ya' : 'tidak'}`);
  }

  if (failures.length > 0) {
    saveState(stateFile, state);
    for (const message of failures) failure(message);
    failure('Sebagian uninstall gagal; state disimpan agar bisa dijalankan ulang.');
    return 1;
  }

  if (pathExists(stateFile)) fs.rmSync(stateFile, { force: true });
  if (!backup.getBackupRoot()) info('  Tidak ada backup baru yang dibuat saat uninstall.');
  success('Uninstall selesai.');
  return 0;
}

main()
  .then((code) => {
    process.exitCode = code;
  })
  .catch((error) => {
    failure(error.stack || error.message);
    process.exitCode = 1;
  });

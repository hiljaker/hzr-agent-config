import fs from 'node:fs';
import path from 'node:path';
import {
  isUniversalAgent,
  resolveSkillsDir,
} from './agents.mjs';
import {
  parseSkillListOutput,
  selectSkillNames,
  stripAnsi,
} from './catalog.mjs';
import {
  canonicalSkillsDir,
  ensureDir,
  pathExists,
} from './paths.mjs';
import {
  runNpx,
  skillsCliArgs,
} from './proc.mjs';
import {
  removePath,
  saveState,
} from './state.mjs';

const REMOVE_BATCH_SIZE = 40;

function unique(values) {
  return [...new Set(values)];
}

function tail(text, limit = 1600) {
  const clean = stripAnsi(text).trim();
  if (clean.length <= limit) return clean;
  return clean.slice(clean.length - limit);
}

export function resolveSkillsCliSource(source, { version, env }) {
  const result = runNpx(
    skillsCliArgs(version, ['add', source.source, '--list', '--no-telemetry']),
    { env },
  );
  const combined = `${result.stdout}\n${result.stderr}`;
  if (result.error || result.status !== 0) {
    return {
      error: `gagal membaca daftar skill ${source.source}: ${result.error ? result.error.message : `exit ${result.status}`}\n${tail(combined)}`,
    };
  }
  const allNames = parseSkillListOutput(combined);
  if (allNames.length === 0) {
    return {
      error: `tidak menemukan daftar skill pada output ${source.source}.\n${tail(combined)}`,
    };
  }
  const names = selectSkillNames(allNames, source.selector);
  if (names.length === 0) {
    return {
      error: `selector "${source.selector}" tidak cocok dengan skill apa pun di ${source.source}. Tersedia: ${allNames.join(', ')}`,
    };
  }
  return {
    names,
    available: allNames,
    warning: names.length !== source.expected
      ? `${source.source}: jumlah skill berubah (katalog ${source.expected}, aktual ${names.length}).`
      : null,
  };
}

export function resolveSelectedSources(sources, { version, env, onProgress }) {
  const resolved = new Map();
  const errors = [];
  const warnings = [];
  for (const source of sources) {
    if (source.kind !== 'skills-cli') continue;
    if (onProgress) onProgress(source);
    const result = resolveSkillsCliSource(source, { version, env });
    if (result.error) {
      errors.push({ sourceId: source.id, message: result.error });
      continue;
    }
    resolved.set(source.id, result.names);
    if (result.warning) warnings.push(result.warning);
  }
  return { resolved, errors, warnings };
}

function skillTargetPaths(name, agents, env) {
  const targets = [path.join(canonicalSkillsDir(env), name)];
  for (const agent of agents) {
    if (isUniversalAgent(agent)) continue;
    targets.push(path.join(resolveSkillsDir(agent, env), name));
  }
  return unique(targets);
}

function isOwnedTarget(state, name, targetPath) {
  const record = state.skills[name];
  return Boolean(record && Array.isArray(record.targets) && record.targets.includes(targetPath));
}

function backupSkillCollisions({ names, agents, env, backup, state }) {
  for (const name of names) {
    for (const target of skillTargetPaths(name, agents, env)) {
      if (!pathExists(target)) continue;
      if (isOwnedTarget(state, name, target)) continue;
      backup.backupExisting(target, { kind: 'skill', name });
    }
  }
}

function restoreCollisionsForNames({ backup, state, stateFile, names }) {
  const nameSet = new Set(names);
  const restoredPaths = [];
  for (const entry of [...state.collisions]) {
    if (entry.kind !== 'skill' || !nameSet.has(entry.name)) continue;
    if (pathExists(entry.path)) continue;
    const result = backup.restoreCollision(entry);
    if (result.restored) {
      restoredPaths.push(entry.path);
      state.collisions = state.collisions.filter((item) => item !== entry);
    }
  }
  if (restoredPaths.length > 0) saveState(stateFile, state);
  return restoredPaths;
}

export function ensureTargetLink(canonicalTarget, targetPath) {
  if (pathExists(targetPath)) return true;
  ensureDir(path.dirname(targetPath));
  try {
    fs.symlinkSync(
      canonicalTarget,
      targetPath,
      process.platform === 'win32' ? 'junction' : 'dir',
    );
    return true;
  } catch {
    try {
      fs.cpSync(canonicalTarget, targetPath, { recursive: true });
      return true;
    } catch {
      return false;
    }
  }
}

function mergeOwnership(state, name, sourceId, origin, agentIds, targets) {
  const previous = state.skills[name];
  state.skills[name] = {
    sourceId,
    origin,
    agents: unique([...(previous?.agents || []), ...agentIds]).sort(),
    targets: unique([...(previous?.targets || []), ...targets]).sort(),
    updatedAt: new Date().toISOString(),
  };
}

export function installSkillsCliGroup({
  source,
  names,
  agents,
  version,
  env,
  skipAudit,
  backup,
  state,
  stateFile,
}) {
  const canonicalDir = canonicalSkillsDir(env);
  backupSkillCollisions({ names, agents, env, backup, state });

  const args = [
    'add',
    source.source,
    '--skill',
    source.selector,
    '-g',
    '-y',
  ];
  for (const agent of agents) {
    args.push('-a', agent.id);
  }
  args.push('--no-telemetry');
  if (skipAudit) args.push('--bypass-audit');

  const result = runNpx(skillsCliArgs(version, args), { env });
  const combined = `${result.stdout}\n${result.stderr}`;
  if (result.error || result.status !== 0) {
    restoreCollisionsForNames({ backup, state, stateFile, names });
    return {
      ok: false,
      installed: [],
      error: `${source.source}: ${result.error ? result.error.message : `exit ${result.status}`}\n${tail(combined)}`,
    };
  }

  const installed = [];
  const missing = [];
  for (const name of names) {
    const canonicalTarget = path.join(canonicalDir, name);
    const nonUniversalTargets = agents
      .filter((agent) => !isUniversalAgent(agent))
      .map((agent) => ({ agent, target: path.join(resolveSkillsDir(agent, env), name) }));
    const candidateTargets = [canonicalTarget, ...nonUniversalTargets.map((item) => item.target)];
    let existingTargets = candidateTargets.filter((target) => pathExists(path.join(target, 'SKILL.md')));
    if (existingTargets.length === 0) {
      missing.push(name);
      continue;
    }

    const hasCanonical = pathExists(path.join(canonicalTarget, 'SKILL.md'));
    if (hasCanonical) {
      for (const { target } of nonUniversalTargets) {
        if (!pathExists(target)) ensureTargetLink(canonicalTarget, target);
      }
    } else if (agents.some((agent) => isUniversalAgent(agent))) {
      // Some skills CLI versions install only into the non-universal agent
      // directory when no universal agent was requested. Promote the skill to
      // the canonical store so universal agents can see it too.
      const sourceTarget = existingTargets[0];
      ensureDir(canonicalDir);
      if (pathExists(canonicalTarget)) removePath(canonicalTarget);
      fs.cpSync(sourceTarget, canonicalTarget, { recursive: true, dereference: false });
      for (const { target } of nonUniversalTargets) {
        if (!pathExists(target)) ensureTargetLink(canonicalTarget, target);
      }
    }

    const targets = candidateTargets.filter((target) => pathExists(path.join(target, 'SKILL.md')));
    if (targets.length === 0) {
      missing.push(name);
      continue;
    }
    for (const { agent, target } of nonUniversalTargets) {
      if (!pathExists(path.join(target, 'SKILL.md'))) {
        missing.push(`${name} (${agent.id})`);
      }
    }
    mergeOwnership(state, name, source.id, 'skills-cli', agents.map((agent) => agent.id), targets);
    installed.push(name);
  }
  saveState(stateFile, state);
  return {
    ok: missing.length === 0,
    installed,
    missing,
    error: missing.length > 0 ? `skill tidak ditemukan setelah install: ${missing.join(', ')}` : null,
  };
}

export function installLocalSkill({
  source,
  root,
  agents,
  env,
  backup,
  state,
  stateFile,
}) {
  const name = source.selector;
  const sourceDir = path.join(root, source.path);
  if (!pathExists(path.join(sourceDir, 'SKILL.md'))) {
    return { ok: false, error: `Skill lokal tidak ditemukan: ${source.path}` };
  }
  backupSkillCollisions({ names: [name], agents, env, backup, state });

  const canonicalTarget = path.join(canonicalSkillsDir(env), name);
  ensureDir(path.dirname(canonicalTarget));
  if (pathExists(canonicalTarget)) removePath(canonicalTarget);
  fs.cpSync(sourceDir, canonicalTarget, { recursive: true, dereference: false });

  const targets = [canonicalTarget];
  for (const agent of agents) {
    if (isUniversalAgent(agent)) continue;
    const target = path.join(resolveSkillsDir(agent, env), name);
    if (pathExists(target)) removePath(target);
    if (ensureTargetLink(canonicalTarget, target)) targets.push(target);
  }
  mergeOwnership(state, name, source.id, 'local', agents.map((agent) => agent.id), targets);
  saveState(stateFile, state);
  return { ok: true, installed: [name], targets };
}

export function removeSkillsCliOwned({ skills, version, env }) {
  const groups = new Map();
  for (const [name, record] of Object.entries(skills)) {
    if (record.origin !== 'skills-cli') continue;
    const key = [...record.agents].sort().join(',');
    if (!groups.has(key)) groups.set(key, { agents: [...record.agents].sort(), names: [] });
    groups.get(key).names.push(name);
  }
  const failures = [];
  for (const group of groups.values()) {
    for (let offset = 0; offset < group.names.length; offset += REMOVE_BATCH_SIZE) {
      const batch = group.names.slice(offset, offset + REMOVE_BATCH_SIZE);
      const args = ['remove', ...batch, '-g', '-y'];
      for (const agent of group.agents) args.push('-a', agent);
      const result = runNpx(skillsCliArgs(version, args), { env });
      if (result.error || result.status !== 0) {
        const combined = `${result.stdout}\n${result.stderr}`;
        failures.push({
          names: batch,
          error: result.error ? result.error.message : `exit ${result.status}: ${tail(combined, 600)}`,
        });
      }
    }
  }
  return failures;
}

export function removeLocalSkillTargets(record, canonicalTarget) {
  const removed = [];
  const skipped = [];
  // Remove agent links first so no dangling links are left behind.
  const targets = [...record.targets.filter((target) => target !== canonicalTarget), canonicalTarget];
  for (const target of targets) {
    if (!pathExists(target)) continue;
    try {
      removePath(target);
      removed.push(target);
    } catch (error) {
      skipped.push({ target, error: error.message });
    }
  }
  return { removed, skipped };
}

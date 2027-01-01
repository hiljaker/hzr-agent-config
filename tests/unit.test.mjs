import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { parseArgs } from '../scripts/lib/args.mjs';
import {
  isAgentDetected,
  loadAgents,
  resolveSkillsDir,
} from '../scripts/lib/agents.mjs';
import {
  loadSources,
  matchesSelector,
  parseSkillListOutput,
  selectSkillNames,
  validateCatalog,
} from '../scripts/lib/catalog.mjs';
import {
  getPathNode,
  parseJsonc,
  removeJsonProperty,
} from '../scripts/lib/jsonc.mjs';
import { cbmBinDir, removeMcpEntryFromText } from '../scripts/lib/mcp.mjs';
import {
  canonicalSkillsDir,
  repoRoot,
  stateDir,
} from '../scripts/lib/paths.mjs';
import {
  createBackupManager,
  loadState,
  saveState,
} from '../scripts/lib/state.mjs';
import { isNodeVersionOk } from '../scripts/lib/runtime.mjs';

test('parseArgs parses flags, repeated lists and equals values', () => {
  const options = parseArgs([
    '--agents', 'opencode,claude-code',
    '--exclude=golang',
    '--exclude', 'docker',
    '--yes',
    '--dry-run',
    '--no-mcp',
    '--refresh-config',
    '--skip-audit',
  ]);
  assert.deepEqual(options.agents, ['opencode', 'claude-code']);
  assert.deepEqual(options.exclude, ['golang', 'docker']);
  assert.equal(options.yes, true);
  assert.equal(options.dryRun, true);
  assert.equal(options.mcp, false);
  assert.equal(options.refreshConfig, true);
  assert.equal(options.skipAudit, true);
  assert.equal(options.list, false);
});

test('parseArgs rejects unknown flags and missing values', () => {
  assert.throws(() => parseArgs(['--nope']), /tidak dikenal/);
  assert.throws(() => parseArgs(['--agents']), /membutuhkan nilai/);
  assert.throws(() => parseArgs(['positional']), /posisi/);
  assert.throws(() => parseArgs(['--yes=1']), /tidak menerima nilai/);
});

test('selectors support exact names, star and prefix glob', () => {
  assert.equal(matchesSelector('nestjs-code-audit', 'nestjs-*'), true);
  assert.equal(matchesSelector('update-docs', 'nestjs-*'), false);
  assert.equal(matchesSelector('security-audit', 'security-audit'), true);
  assert.equal(matchesSelector('security-audit', 'security'), false);
  assert.deepEqual(
    selectSkillNames(['nestjs-a', 'nestjs-b', 'update-docs'], 'nestjs-*'),
    ['nestjs-a', 'nestjs-b'],
  );
});

test('parseSkillListOutput reads names and ignores descriptions', () => {
  const sample = [
    '│',
    '◇  Available Skills',
    '│',
    '│    nestjs-architecture-principles',
    '│',
    '│      Designs and reviews NestJS application architecture.',
    '│      More description text without being a skill.',
    '│',
    '│    nestjs-code-audit',
    '│',
    '│      Audits an existing repository.',
    '│',
    '└  Use --skill <name> to install specific skills',
    '',
  ].join('\n');
  assert.deepEqual(parseSkillListOutput(sample), [
    'nestjs-architecture-principles',
    'nestjs-code-audit',
  ]);
});

test('parseSkillListOutput strips ANSI codes', () => {
  const sample = '◇ Available Skills\n│    \x1b[36msecurity-audit\x1b[0m\n└ Use --skill\n';
  assert.deepEqual(parseSkillListOutput(sample), ['security-audit']);
});

test('catalog is valid and totals 160 skills', () => {
  const root = repoRoot();
  const { errors, sources } = validateCatalog(root);
  assert.deepEqual(errors, []);
  const total = sources.reduce((sum, source) => sum + source.expected, 0);
  assert.equal(total, 160);
  const ids = loadSources(root).map((source) => source.id);
  assert.deepEqual(ids, [
    'security', 'react', 'tanstack', 'nestjs', 'golang', 'docker',
    'bughunter', 'impeccable', 'docs', 'copywriting', 'e2e-devops',
  ]);
});

test('agent detection and skills directories honor env overrides', () => {
  const agents = loadAgents(repoRoot());
  const opencode = agents.find((agent) => agent.id === 'opencode');
  const claude = agents.find((agent) => agent.id === 'claude-code');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hzr-agents-'));
  try {
    const env = { HOME: tmp };
    assert.equal(isAgentDetected(opencode, env), false);
    fs.mkdirSync(path.join(tmp, '.config', 'opencode'), { recursive: true });
    assert.equal(isAgentDetected(opencode, env), true);
    assert.equal(resolveSkillsDir(opencode, env), canonicalSkillsDir(env));

    const custom = path.join(tmp, 'custom-claude');
    assert.equal(resolveSkillsDir(claude, { HOME: tmp }), path.join(tmp, '.claude', 'skills'));
    assert.equal(resolveSkillsDir(claude, { HOME: tmp, CLAUDE_CONFIG_DIR: custom }), path.join(custom, 'skills'));
    assert.equal(isAgentDetected(claude, { HOME: tmp, CLAUDE_CONFIG_DIR: custom }), false);
    fs.mkdirSync(custom);
    assert.equal(isAgentDetected(claude, { HOME: tmp, CLAUDE_CONFIG_DIR: custom }), true);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('stateDir honors HZR_STATE_DIR and XDG_CONFIG_HOME', () => {
  assert.equal(stateDir({ HOME: '/h' }), path.join('/h', '.config', 'hzr-agent-config'));
  assert.equal(stateDir({ HOME: '/h', XDG_CONFIG_HOME: '/x' }), path.join('/x', 'hzr-agent-config'));
  assert.equal(stateDir({ HOME: '/h', HZR_STATE_DIR: '/s' }), '/s');
});

test('JSONC parser handles comments and trailing commas', () => {
  const text = `{
    // comment
    "$schema": "https://opencode.ai/config.json",
    "mcp": {
      "servers": {
        "a": { "type": "local" },
        "b": { "type": "remote", },
      },
    },
  }`;
  const root = parseJsonc(text);
  assert.ok(getPathNode(root, ['mcp', 'servers', 'a']));
  assert.equal(getPathNode(root, ['mcp', 'servers', 'missing']), null);
});

test('removeJsonProperty removes first, middle, last and only members', () => {
  const first = '{\n  "a": 1,\n  "b": 2\n}\n';
  assert.equal(removeJsonProperty(first, ['a']).text, '{\n  "b": 2\n}\n');

  const middle = '{\n  "a": 1,\n  "b": 2,\n  "c": 3\n}\n';
  assert.equal(removeJsonProperty(middle, ['b']).text, '{\n  "a": 1,\n  "c": 3\n}\n');

  const last = '{\n  "a": 1,\n  "b": 2\n}\n';
  assert.equal(removeJsonProperty(last, ['b']).text, '{\n  "a": 1\n}\n');

  const only = '{\n  "a": 1\n}\n';
  assert.equal(removeJsonProperty(only, ['a']).text, '{\n\n}\n');

  const nested = `{
  "mcp": {
    "servers": {
      "codebase-memory-mcp": { "type": "local" },
      "other": { "type": "remote" }
    }
  }
}`;
  const result = removeJsonProperty(nested, ['mcp', 'servers', 'codebase-memory-mcp']);
  assert.equal(result.changed, true);
  assert.ok(result.text.includes('"other"'));
  assert.ok(!result.text.includes('codebase-memory-mcp'));
  const other = getPathNode(parseJsonc(result.text), ['mcp', 'servers', 'other']);
  assert.equal(other.members.find((member) => member.key === 'type').value.value, 'remote');
});

test('removeJsonProperty preserves surrounding comments', () => {
  const text = `{
  // keep me
  "mcp": {
    "servers": {
      // remove this one
      "cbm": { "type": "local" }, // trailing note
      "other": { "type": "remote" }
    }
  }
}`;
  const result = removeJsonProperty(text, ['mcp', 'servers', 'cbm']);
  assert.equal(result.changed, true);
  assert.ok(result.text.includes('// keep me'));
  assert.ok(result.text.includes('"other"'));
  const other = getPathNode(parseJsonc(result.text), ['mcp', 'servers', 'other']);
  assert.equal(other.members.find((member) => member.key === 'type').value.value, 'remote');
});

test('removeMcpEntryFromText handles mcp.servers and legacy mcp.<name>', () => {
  const v2 = '{\n  "mcp": {\n    "servers": {\n      "codebase-memory-mcp": { "type": "local" }\n    }\n  }\n}\n';
  const removed = removeMcpEntryFromText(v2, 'codebase-memory-mcp');
  assert.equal(removed.changed, true);
  assert.equal(getPathNode(parseJsonc(removed.text), ['mcp', 'servers', 'codebase-memory-mcp']), null);

  const v1 = '{\n  "mcp": {\n    "codebase-memory-mcp": { "type": "local" },\n    "other": {}\n  }\n}\n';
  const removedV1 = removeMcpEntryFromText(v1, 'codebase-memory-mcp');
  assert.equal(removedV1.changed, true);
  assert.equal(getPathNode(parseJsonc(removedV1.text), ['mcp', 'codebase-memory-mcp']), null);
  assert.ok(getPathNode(parseJsonc(removedV1.text), ['mcp', 'other']));
});

test('backup manager moves collisions, records state and restores them', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hzr-state-'));
  try {
    const env = { HOME: tmp };
    const dir = stateDir(env);
    const file = path.join(dir, 'state.json');
    const state = loadState(file, 'test/repo');
    const backup = createBackupManager(dir, state, file, 'test/repo');
    const victim = path.join(tmp, 'skills', 'foo');
    fs.mkdirSync(victim, { recursive: true });
    fs.writeFileSync(path.join(victim, 'SKILL.md'), 'old');
    const record = backup.backupExisting(victim, { kind: 'skill', name: 'foo' });
    assert.ok(record);
    assert.equal(fs.existsSync(victim), false);
    assert.equal(fs.existsSync(path.join(dir, record.backup)), true);
    assert.equal(state.collisions.length, 1);
    // Calling again for an already moved path is a no-op.
    assert.equal(backup.backupExisting(victim, { kind: 'skill', name: 'foo' }), null);
    // Restore refuses to overwrite an occupied path.
    fs.mkdirSync(victim, { recursive: true });
    assert.equal(backup.restoreCollision(record).restored, false);
    fs.rmSync(victim, { recursive: true, force: true });
    const restored = backup.restoreCollision(record);
    assert.deepEqual(restored, { restored: true });
    assert.equal(fs.readFileSync(path.join(victim, 'SKILL.md'), 'utf8'), 'old');
    // State roundtrip
    saveState(file, state);
    const loaded = loadState(file, 'test/repo');
    assert.equal(loaded.schemaVersion, 1);
    assert.equal(loaded.collisions.length, 1);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('cbmBinDir uses dedicated data dir and honors XDG_DATA_HOME', () => {
  assert.equal(
    cbmBinDir({ HOME: '/h' }),
    path.join('/h', '.local', 'share', 'hzr-agent-config', 'bin'),
  );
  assert.equal(
    cbmBinDir({ HOME: '/h', XDG_DATA_HOME: '/x' }),
    path.join('/x', 'hzr-agent-config', 'bin'),
  );
});

test('node version gate accepts 22.20+ and rejects older', () => {
  assert.equal(isNodeVersionOk('22.20.0'), true);
  assert.equal(isNodeVersionOk('22.19.9'), false);
  assert.equal(isNodeVersionOk('20.11.0'), false);
  assert.equal(isNodeVersionOk('24.1.0'), true);
});

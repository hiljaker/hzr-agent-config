#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { validateCatalog } from './lib/catalog.mjs';
import { opencodeConfigDir, pathExists, readJson, repoRoot, stateDir } from './lib/paths.mjs';
import { whichSync, runCommand } from './lib/proc.mjs';
import { isNodeVersionOk } from './lib/runtime.mjs';

const root = repoRoot();
let failed = 0;
let passed = 0;

function pass(message) {
  passed += 1;
  console.log(`PASS  ${message}`);
}

function fail(message) {
  failed += 1;
  console.log(`FAIL  ${message}`);
}

function check(condition, passMessage, failMessage) {
  if (condition) pass(passMessage);
  else fail(failMessage);
}

function exists(relative) {
  return pathExists(path.join(root, relative));
}

function read(relative) {
  return fs.readFileSync(path.join(root, relative), 'utf8').replace(/\r\n/g, '\n');
}

function walk(dirPath) {
  const result = [];
  if (!pathExists(dirPath)) return result;
  for (const entry of fs.readdirSync(dirPath, { withFileTypes: true })) {
    const full = path.join(dirPath, entry.name);
    if (entry.isDirectory()) result.push(...walk(full));
    else result.push(full);
  }
  return result;
}

// Repository structure
for (const file of [
  'manifest.json',
  'README.md',
  'AGENTS.md',
  'cli.json',
  'opencode.jsonc',
  'install.sh',
  'install.ps1',
  'uninstall.sh',
  'uninstall.ps1',
  'doctor.sh',
  'doctor.ps1',
  'catalog/agents.json',
  'catalog/sources.json',
  'catalog/mcp.json',
  'scripts/install.mjs',
  'scripts/uninstall.mjs',
  'scripts/doctor.mjs',
]) {
  check(exists(file), `${file} ada`, `${file} hilang`);
}
for (const dir of ['agents', 'commands', 'skills', 'scripts/lib', 'docs']) {
  check(pathExists(path.join(root, dir)), `${dir}/ ada`, `${dir}/ hilang`);
}

// Manifest/catalog
let manifest = null;
try {
  manifest = readJson(path.join(root, 'manifest.json'));
  check(Boolean(manifest.node), 'manifest.node terisi', 'manifest.node kosong');
  check(Boolean(manifest.skillsCliVersion), 'manifest.skillsCliVersion terisi', 'manifest.skillsCliVersion kosong');
} catch (error) {
  fail(`manifest.json tidak valid: ${error.message}`);
}

let catalog = { errors: [], sources: [], agents: [] };
try {
  catalog = validateCatalog(root);
  if (catalog.errors.length === 0) pass('katalog sources/agents konsisten');
  else for (const error of catalog.errors) fail(error);
} catch (error) {
  fail(`katalog tidak bisa dibaca: ${error.message}`);
}

if (catalog.sources.length > 0) {
  const total = catalog.sources.reduce((sum, source) => sum + source.expected, 0);
  console.log(`INFO  katalog: ${catalog.sources.length} sumber, ${total} skill`);
}

// Only our own skill is allowed under skills/
const skillDirs = pathExists(path.join(root, 'skills'))
  ? fs.readdirSync(path.join(root, 'skills'), { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name)
  : [];
check(
  skillDirs.length === 1 && skillDirs[0] === 'e2e-devops',
  'skills/ hanya berisi skill milik sendiri (e2e-devops)',
  `skills/ memuat direktori tak terduga (artefak pihak ketiga?): ${skillDirs.join(', ') || '(kosong)'}`,
);

const ownSkill = path.join(root, 'skills', 'e2e-devops', 'SKILL.md');
if (pathExists(ownSkill)) {
  const text = read('skills/e2e-devops/SKILL.md');
  check(text.startsWith('---\n'), 'skills/e2e-devops/SKILL.md punya frontmatter', 'skills/e2e-devops/SKILL.md tanpa frontmatter');
  check(/^name:\s*e2e-devops\s*$/m.test(text), 'skill e2e-devops: name benar', 'skill e2e-devops: name tidak cocok');
  check(/^description:\s*\S/m.test(text), 'skill e2e-devops: description ada', 'skill e2e-devops: description hilang');
} else {
  fail('skills/e2e-devops/SKILL.md hilang');
}

// Agent frontmatter
const agentFiles = pathExists(path.join(root, 'agents')) ? fs.readdirSync(path.join(root, 'agents')).filter((name) => name.endsWith('.md')) : [];
const primaryAgents = new Set();
for (const name of agentFiles) {
  const text = read(path.join('agents', name));
  const isFrontmatter = text.startsWith('---\n');
  const hasMode = /^mode:\s*(primary|subagent)\s*$/m.test(text);
  const mode = (text.match(/^mode:\s*(primary|subagent)\s*$/m) || [])[1];
  const hasPermissions = /^permissions:\s*$/m.test(text);
  const hasLegacyPermission = /^permission:\s*$/m.test(text);
  check(isFrontmatter && hasMode && hasPermissions && !hasLegacyPermission, `agent ${name}: frontmatter V2 valid`, `agent ${name}: frontmatter V2 tidak valid`);
  if (mode === 'primary') primaryAgents.add(name.replace(/\.md$/, ''));
}
const requiredAgents = ['build', 'plan', 'ask', 'review', 'audit', 'research', 'debugger'];
for (const agent of requiredAgents) {
  check(agentFiles.includes(`${agent}.md`), `agent ${agent} ada`, `agent ${agent} hilang`);
}

// Commands reference primary agents
const commandFiles = pathExists(path.join(root, 'commands')) ? fs.readdirSync(path.join(root, 'commands')).filter((name) => name.endsWith('.md')) : [];
for (const name of commandFiles) {
  const text = read(path.join('commands', name));
  const match = text.match(/^agent:\s*([a-z0-9-]+)\s*$/m);
  if (!match) {
    fail(`command ${name}: agent tidak disebut`);
    continue;
  }
  check(primaryAgents.has(match[1]), `command ${name} -> agent primary ${match[1]}`, `command ${name} -> agent tidak valid/non-primary: ${match[1]}`);
}

// syntax checks
function checkSyntax(command, args) {
  const isExecutablePath = command.includes('/') || command.includes('\\');
  const available = isExecutablePath
    ? pathExists(command)
    : Boolean(whichSync(command, process.env));
  if (!available) {
    console.log(`INFO  ${command} tidak tersedia; cek sintaks ${args[args.length - 1]} dilewati`);
    return false;
  }
  const result = runCommand(command, args);
  if (result.error) {
    console.log(`INFO  ${command} gagal dijalankan: ${result.error.message}`);
  }
  return result.status === 0;
}

for (const file of walk(path.join(root, 'scripts')).filter((item) => item.endsWith('.mjs'))) {
  const relative = path.relative(root, file);
  check(checkSyntax(process.execPath, ['--check', file]), `syntax ${relative}`, `syntax error: ${relative}`);
}
for (const file of ['install.sh', 'uninstall.sh', 'doctor.sh']) {
  if (!exists(file)) continue;
  if (!whichSync('bash', process.env)) {
    console.log(`INFO  bash tidak tersedia; cek sintaks ${file} dilewati`);
    continue;
  }
  check(checkSyntax('bash', ['-n', path.join(root, file)]), `syntax ${file}`, `syntax error: ${file}`);
}

// Runtime info
console.log('INFO  runtime:');
console.log(`      node        : ${process.versions.node}${isNodeVersionOk() ? '' : ' (butuh >= 22.20)'}`);
console.log(`      npx         : ${whichSync('npx', process.env) || (process.platform === 'win32' ? whichSync('npx.cmd', process.env) : null) || 'tidak ditemukan'}`);
console.log(`      git         : ${whichSync('git', process.env) || 'tidak ditemukan'}`);
console.log(`      opencode    : ${whichSync('opencode', process.env) || 'tidak ditemukan'}`);
const configDir = opencodeConfigDir(process.env);
console.log(`      OpenCode dir: ${configDir} (${pathExists(configDir) ? 'ada' : 'belum ada'})`);
const stateFile = path.join(stateDir(process.env), 'state.json');
console.log(`      state       : ${stateFile} (${pathExists(stateFile) ? 'ada' : 'belum ada'})`);

if (!isNodeVersionOk()) {
  fail(`Node.js ${process.versions.node} di bawah minimal 22.20.0`);
}
console.log(`\nRingkasan: ${passed} PASS, ${failed} FAIL.`);
if (failed > 0) process.exitCode = 1;
else console.log('Doctor check completed successfully.');

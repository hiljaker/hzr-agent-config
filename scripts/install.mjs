#!/usr/bin/env node
import path from 'node:path';
import { parseArgs, usage } from './lib/args.mjs';
import {
  detectAgents,
  describeAgentDetection,
  findAgent,
  loadAgents,
} from './lib/agents.mjs';
import {
  loadMcpCatalog,
  loadSources,
} from './lib/catalog.mjs';
import {
  installCodebaseMemory,
} from './lib/mcp.mjs';
import { installOpencode } from './lib/opencode.mjs';
import { repoRoot, stateDir, pathExists, readJson } from './lib/paths.mjs';
import { whichSync } from './lib/proc.mjs';
import { requireNode } from './lib/runtime.mjs';
import {
  installLocalSkill,
  installSkillsCliGroup,
  resolveSelectedSources,
} from './lib/skills.mjs';
import {
  createBackupManager,
  loadState,
  saveState,
} from './lib/state.mjs';
import {
  confirmKey,
  dim,
  failure,
  hasInteractiveTerminal,
  heading,
  info,
  runChecklist,
  success,
  warn,
} from './lib/ui.mjs';

function loadRepository(root) {
  const manifest = readJson(path.join(root, 'manifest.json'));
  return {
    slug: manifest.repository,
    skillsCliVersion: manifest.skillsCliVersion,
  };
}

function printList({ agents, sources, mcpCatalog, env, stateFile, options, skillsExists, gitExists }) {
  const detectedIds = new Set(detectAgents(agents, env).map((agent) => agent.id));
  heading('Agent target');
  for (const agent of agents) {
    const detection = describeAgentDetection(agent, env);
    const status = detection.detected ? 'terdeteksi' : 'tidak terdeteksi';
    const mode = agent.fullConfig ? 'config penuh + skills' : 'skills saja';
    info(`  [${detection.detected ? 'x' : ' '}] ${agent.id.padEnd(16)} ${agent.label.padEnd(22)} ${mode.padEnd(22)} ${dim(status)}`);
  }
  heading('Sumber skill');
  let total = 0;
  for (const source of sources) {
    total += source.expected;
    const excluded = options.exclude.includes(source.id) ? ' (dikecualikan)' : '';
    info(`  ${source.id.padEnd(12)} ${String(source.expected).padStart(3)}  ${source.label}${excluded}`);
    info(`  ${' '.repeat(16)} ${dim(source.description)}`);
  }
  info(`  Total katalog: ${total} skill`);
  heading('MCP');
  info(`  ${mcpCatalog.id}: ${mcpCatalog.description} (opsional, default aktif bila OpenCode dipilih)`);
  heading('Lingkungan');
  info(`  Agent terdeteksi : ${detectedIds.size > 0 ? [...detectedIds].join(', ') : '(tidak ada)'}`);
  info(`  npx             : ${whichSync('npx', env) || (process.platform === 'win32' && whichSync('npx.cmd', env)) ? 'tersedia' : 'TIDAK ditemukan'}`);
  info(`  git             : ${gitExists ? 'tersedia' : 'TIDAK ditemukan'}`);
  info(`  node            : ${process.versions.node}`);
  info(`  state           : ${stateFile} (${pathExists(stateFile) ? 'ada' : 'belum ada'})`);
}

async function main() {
  if (!requireNode()) return 1;
  const root = repoRoot();
  const env = process.env;
  const { slug: repository, skillsCliVersion } = loadRepository(root);
  const agents = loadAgents(root);
  const sources = loadSources(root);
  const mcpCatalog = loadMcpCatalog(root);
  const stateDirPath = stateDir(env);
  const stateFile = path.join(stateDirPath, 'state.json');

  let options;
  try {
    options = parseArgs(process.argv.slice(2));
  } catch (error) {
    failure(error.message);
    console.error(usage());
    return 1;
  }

  if (options.help) {
    console.log(usage());
    return 0;
  }

  const knownGroups = new Set(sources.map((source) => source.id));
  for (const group of options.exclude) {
    if (!knownGroups.has(group)) {
      failure(`Grup skill tidak dikenal di --exclude: ${group}. Pilihan: ${[...knownGroups].join(', ')}`);
      return 1;
    }
  }

  if (options.list) {
    const gitExists = Boolean(whichSync('git', env));
    printList({ agents, sources, mcpCatalog, env, stateFile, options, gitExists });
    return 0;
  }

  if (!options.yes && !hasInteractiveTerminal()) {
    failure('Tidak ada terminal interaktif untuk checklist.');
    failure('Gunakan mode non-interaktif, mis.: --agents opencode --yes (tambahkan --dry-run untuk melihat rencana).');
    return 1;
  }

  // --- Agent selection -----------------------------------------------------
  let selectedAgents;
  if (options.agents) {
    const ids = [...new Set(options.agents)];
    selectedAgents = [];
    for (const id of ids) {
      const agent = findAgent(agents, id);
      if (!agent) {
        failure(`Agent tidak dikenal: ${id}. Pilihan: ${agents.map((item) => item.id).join(', ')}`);
        return 1;
      }
      selectedAgents.push(agent);
    }
  } else if (options.yes) {
    selectedAgents = detectAgents(agents, env);
    if (selectedAgents.length === 0) {
      failure('Tidak ada folder config agent yang terdeteksi. Pilih agent dengan --agents, mis. --agents opencode --yes.');
      return 1;
    }
  } else {
    const choices = await runChecklist({
      title: 'Pilih agent target',
      subtitle: 'Agent yang terdeteksi otomatis tercentang. OpenCode mendapat config penuh; agent lain hanya skills.',
      items: agents.map((agent) => {
        const detection = describeAgentDetection(agent, env);
        return {
          label: `${agent.id} — ${agent.label}`,
          hint: agent.fullConfig ? 'config penuh + skills' : 'skills saja',
          checked: detection.detected,
        };
      }),
    });
    if (choices === null) {
      info('Dibatalkan.');
      return 0;
    }
    selectedAgents = agents.filter((agent, index) => choices[index]);
    if (selectedAgents.length === 0) {
      failure('Pilih minimal satu agent.');
      return 1;
    }
  }

  // --- Skill group selection ----------------------------------------------
  let selectedSourceIds;
  if (options.yes) {
    selectedSourceIds = sources
      .filter((source) => !options.exclude.includes(source.id))
      .map((source) => source.id);
  } else {
    const excluded = new Set(options.exclude);
    const choices = await runChecklist({
      title: 'Pilih grup skill',
      subtitle: 'Semua tercentang default. Spasi untuk melepas grup yang tidak diinginkan.',
      items: sources.map((source) => ({
        label: `${source.id} — ${source.label}`,
        hint: `${source.expected} skill${excluded.has(source.id) ? ', dikecualikan' : ''}`,
        checked: !excluded.has(source.id),
      })),
    });
    if (choices === null) {
      info('Dibatalkan.');
      return 0;
    }
    selectedSourceIds = sources.filter((source, index) => choices[index]).map((source) => source.id);
  }
  const selectedSources = sources.filter((source) => selectedSourceIds.includes(source.id));

  // --- MCP selection --------------------------------------------------------
  const hasOpencode = selectedAgents.some((agent) => agent.fullConfig);
  let wantMcp = false;
  if (hasOpencode) {
    if (options.mcp !== null) {
      wantMcp = options.mcp;
    } else if (options.yes) {
      wantMcp = true;
    } else {
      const choices = await runChecklist({
        title: 'MCP server (OpenCode)',
        subtitle: 'Opsional. Binary dipasang dengan --skip-config lalu didaftarkan ke OpenCode.',
        items: [{ label: mcpCatalog.id, hint: 'codebase-memory-mcp', checked: true }],
      });
      if (choices === null) {
        info('Dibatalkan.');
        return 0;
      }
      wantMcp = choices[0];
    }
  } else if (options.mcp === true) {
    warn('--with-mcp diabaikan karena OpenCode tidak dipilih.');
  }

  // --- Summary --------------------------------------------------------------
  const selectedSkillCount = selectedSources.reduce((sum, source) => sum + source.expected, 0);
  heading('Rencana instalasi');
  info(`  Agent target : ${selectedAgents.map((agent) => `${agent.id}${agent.fullConfig ? ' (penuh)' : ' (skills)'}`).join(', ')}`);
  if (hasOpencode) {
    info('  OpenCode     : AGENTS.md, cli.json, agents/*.md, commands/*.md, seed opencode.jsonc');
  }
  if (selectedSources.length === 0) {
    info('  Skill        : (tidak ada grup dipilih)');
  } else {
    info(`  Skill        : ${selectedSources.length} grup, total katalog ${selectedSkillCount} skill`);
    for (const source of selectedSources) {
      info(`                 - ${source.id}: ${source.expected} skill (${source.kind === 'local' ? 'lokal' : source.source})`);
    }
  }
  info(`  MCP          : ${wantMcp ? `${mcpCatalog.id} (binary + registrasi OpenCode)` : 'tidak dipasang'}`);

  if (options.dryRun) {
    info('\nDry run: tidak ada file yang ditulis dan tidak ada unduhan dilakukan.');
    return 0;
  }

  if (!options.yes) {
    const proceed = await confirmKey('Lanjutkan instalasi? [enter/y = ya, q = batal]');
    if (!proceed) {
      info('Dibatalkan.');
      return 0;
    }
  }

  // --- Preflight prerequisites ---------------------------------------------
  const hasExternalSkills = selectedSources.some((source) => source.kind === 'skills-cli');
  if (hasExternalSkills) {
    const npxPath = whichSync('npx', env) || (process.platform === 'win32' ? whichSync('npx.cmd', env) : null);
    const gitPath = whichSync('git', env);
    if (!npxPath) {
      failure('npx tidak ditemukan. Pasang Node.js 22.20+ (termasuk npm/npx) lalu coba lagi.');
      return 1;
    }
    if (!gitPath) {
      failure('git tidak ditemukan. skills CLI membutuhkan git untuk mengambil repo sumber.');
      return 1;
    }
  }

  let resolved = new Map();
  if (hasExternalSkills) {
    info('\nMengambil daftar skill dari sumber (belum ada yang ditulis)...');
    const resolution = resolveSelectedSources(selectedSources, {
      version: skillsCliVersion,
      env,
      onProgress: (source) => info(`  - ${source.id}: ${source.source} ...`),
    });
    for (const warning of resolution.warnings) warn(warning);
    if (resolution.errors.length > 0) {
      for (const error of resolution.errors) failure(error.message);
      failure('Preflight gagal; tidak ada perubahan yang ditulis.');
      return 1;
    }
    resolved = resolution.resolved;
  }

  for (const source of selectedSources) {
    if (source.kind === 'local' && !pathExists(path.join(root, source.path, 'SKILL.md'))) {
      failure(`Skill lokal tidak ditemukan: ${source.path}/SKILL.md`);
      return 1;
    }
  }

  // --- Install --------------------------------------------------------------
  const state = loadState(stateFile, repository);
  const backup = createBackupManager(stateDirPath, state, stateFile);
  const failures = [];
  const summary = { opencode: null, skills: [], mcp: null };

  if (hasOpencode) {
    try {
      const result = installOpencode({
        root,
        env,
        state,
        stateFile,
        backup,
        refreshConfig: options.refreshConfig,
      });
      summary.opencode = result;
      success(`Config OpenCode ditulis ke ${result.configDir} (${result.files.length} file).`);
      if (result.seedCreated) info('  opencode.jsonc dibuat dari seed.');
      else if (result.seedRefreshed) info('  opencode.jsonc di-refresh dari seed (backup lama tersimpan).');
      else info('  opencode.jsonc yang ada dipertahankan.');
    } catch (error) {
      failures.push({ area: 'opencode', message: error.message });
      failure(`Config OpenCode gagal: ${error.message}`);
    }
  }

  for (const source of selectedSources) {
    if (source.kind === 'skills-cli') {
      const names = resolved.get(source.id) || [];
      info(`\nMemasang ${source.id}: ${names.length} skill dari ${source.source} ...`);
      try {
        const result = installSkillsCliGroup({
          source,
          names,
          agents: selectedAgents,
          version: skillsCliVersion,
          env,
          skipAudit: options.skipAudit,
          backup,
          state,
          stateFile,
        });
        summary.skills.push({ id: source.id, ...result });
        if (result.ok) {
          success(`${source.id}: ${result.installed.length} skill terpasang.`);
        } else {
          failures.push({ area: source.id, message: result.error || 'hasil tidak lengkap' });
          failure(`${source.id}: ${result.error || 'hasil tidak lengkap'}`);
        }
      } catch (error) {
        failures.push({ area: source.id, message: error.message });
        failure(`${source.id}: ${error.message}`);
      }
    } else if (source.kind === 'local') {
      info(`\nMemasang ${source.id} (skill lokal) ...`);
      try {
        const result = installLocalSkill({
          source,
          root,
          agents: selectedAgents,
          env,
          backup,
          state,
          stateFile,
        });
        summary.skills.push({ id: source.id, ...result });
        if (result.ok) success(`${source.id}: skill lokal terpasang.`);
        else {
          failures.push({ area: source.id, message: result.error });
          failure(`${source.id}: ${result.error}`);
        }
      } catch (error) {
        failures.push({ area: source.id, message: error.message });
        failure(`${source.id}: ${error.message}`);
      }
    }
  }

  if (wantMcp) {
    info(`\nMemasang ${mcpCatalog.id} ...`);
    try {
      const result = await installCodebaseMemory({
        env,
        name: mcpCatalog.id,
        mcpCatalog,
        state,
        stateFile,
        log: (message) => info(`  ${message}`),
      });
      summary.mcp = result;
      for (const warning of result.warnings) warn(warning);
      success(`${mcpCatalog.id}: binary ${result.binaryPath}.`);
      info(`  binary baru dipasang: ${result.installedByUs ? 'ya' : 'tidak (sudah ada)'}; registrasi MCP oleh installer: ${result.registeredByUs ? 'ya' : 'tidak'}`);
    } catch (error) {
      failures.push({ area: mcpCatalog.id, message: error.message });
      failure(`${mcpCatalog.id}: ${error.message}`);
    }
  }

  saveState(stateFile, state);
  const backupRoot = backup.getBackupRoot();
  heading('Selesai');
  info(`  State   : ${stateFile}`);
  if (backupRoot) info(`  Backup  : ${backupRoot}`);
  info(`  Agent   : ${selectedAgents.map((agent) => agent.id).join(', ')}`);
  info(`  Skill   : ${summary.skills.filter((item) => item.ok).reduce((sum, item) => sum + (item.installed?.length || 0), 0)} terpasang dari ${selectedSources.length} grup`);
  if (failures.length > 0) {
    failure(`${failures.length} bagian gagal:`);
    for (const item of failures) failure(`  - ${item.area}: ${item.message}`);
  }
  info('\nBerikutnya: buka OpenCode dan jalankan /reload bila perlu; autentikasi provider lewat /connect jika belum.');
  return failures.length > 0 ? 1 : 0;
}

main()
  .then((code) => {
    process.exitCode = code;
  })
  .catch((error) => {
    failure(error.stack || error.message);
    process.exitCode = 1;
  });

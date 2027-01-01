const VALUE_FLAGS = new Map([
  ['--agents', 'agents'],
  ['--exclude', 'exclude'],
]);

const BOOLEAN_FLAGS = new Map([
  ['--yes', ['yes', true]],
  ['-y', ['yes', true]],
  ['--dry-run', ['dryRun', true]],
  ['--list', ['list', true]],
  ['--no-mcp', ['mcp', false]],
  ['--with-mcp', ['mcp', true]],
  ['--refresh-config', ['refreshConfig', true]],
  ['--skip-audit', ['skipAudit', true]],
  ['--help', ['help', true]],
  ['-h', ['help', true]],
]);

export function parseArgs(argv) {
  const options = {
    agents: null,
    exclude: [],
    yes: false,
    dryRun: false,
    list: false,
    mcp: null,
    refreshConfig: false,
    skipAudit: false,
    help: false,
  };

  const appendList = (target, raw) => {
    for (const part of String(raw).split(',')) {
      const value = part.trim();
      if (value) target.push(value);
    }
  };

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    const equalsIndex = arg.indexOf('=');
    const flag = equalsIndex === -1 ? arg : arg.slice(0, equalsIndex);
    const inlineValue = equalsIndex === -1 ? null : arg.slice(equalsIndex + 1);

    if (VALUE_FLAGS.has(flag)) {
      const key = VALUE_FLAGS.get(flag);
      let value = inlineValue;
      if (value === null) {
        index += 1;
        if (index >= argv.length) throw new Error(`${flag} membutuhkan nilai.`);
        value = argv[index];
      }
      if (key === 'agents') {
        if (!options.agents) options.agents = [];
        appendList(options.agents, value);
      } else {
        appendList(options.exclude, value);
      }
      continue;
    }

    if (BOOLEAN_FLAGS.has(flag)) {
      if (inlineValue !== null) throw new Error(`${flag} tidak menerima nilai.`);
      const [key, value] = BOOLEAN_FLAGS.get(flag);
      options[key] = value;
      continue;
    }

    if (arg.startsWith('-')) {
      throw new Error(`Opsi tidak dikenal: ${arg}`);
    }
    throw new Error(`Argumen posisi tidak didukung: ${arg}`);
  }

  return options;
}

export function usage() {
  return [
    'Usage: install.sh [options]',
    '',
    'Options:',
    '  --agents LIST       Agent target, pisahkan koma (mis. opencode,claude-code).',
    '  --exclude LIST      Grup skill yang tidak dipasang (mis. golang,docker).',
    '  --yes, -y           Non-interaktif: pakai default (semua agent terdeteksi, semua grup skill).',
    '  --dry-run           Tampilkan rencana tanpa menulis atau mengunduh apa pun.',
    '  --list              Tampilkan agent terdeteksi dan katalog.',
    '  --no-mcp            Jangan pasang codebase-memory-mcp.',
    '  --with-mcp          Paksa pasang codebase-memory-mcp bila OpenCode dipilih.',
    '  --refresh-config    Backup dan ganti opencode.jsonc dengan seed repo.',
    '  --skip-audit        Lewati audit keamanan skills.sh (--bypass-audit).',
    '  --help, -h          Tampilkan bantuan ini.',
    '',
    'Environment:',
    '  HZR_STATE_DIR       Lokasi state dan backup (default: ~/.config/hzr-agent-config).',
    '  OPENCODE_CONFIG_DIR Direktori config OpenCode (default: ~/.config/opencode).',
    '  XDG_CONFIG_HOME     Basis direktori config.',
  ].join('\n');
}

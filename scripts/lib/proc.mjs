import { spawnSync } from 'node:child_process';

export function runCommand(command, args, options = {}) {
  const {
    env = process.env,
    cwd,
    inherit = false,
    timeout,
    shell = false,
    input,
  } = options;
  const result = spawnSync(command, args, {
    env,
    cwd,
    shell,
    input,
    timeout: timeout || undefined,
    stdio: inherit ? 'inherit' : ['ignore', 'pipe', 'pipe'],
    encoding: 'utf8',
    windowsHide: true,
  });
  return {
    status: result.status,
    signal: result.signal,
    error: result.error || null,
    stdout: result.stdout || '',
    stderr: result.stderr || '',
  };
}

export function whichSync(command, env = process.env) {
  const finder = process.platform === 'win32' ? 'where' : 'which';
  const result = runCommand(finder, [command], { env });
  if (result.status !== 0) return null;
  const first = result.stdout.split(/\r?\n/).map((line) => line.trim()).find(Boolean);
  return first || null;
}

export function commandExists(command, env = process.env) {
  return Boolean(whichSync(command, env));
}

export function skillsCliEnv(env = process.env) {
  return {
    ...env,
    DISABLE_TELEMETRY: '1',
    DO_NOT_TRACK: '1',
    npm_config_update_notifier: 'false',
    npm_config_fund: 'false',
    npm_config_audit: 'false',
  };
}

export function npxCommand(env = process.env) {
  const command = process.platform === 'win32' ? 'npx.cmd' : 'npx';
  return { command, env: skillsCliEnv(env) };
}

export function runNpx(args, options = {}) {
  const { env = process.env, inherit = false, cwd, timeout } = options;
  const { command, env: mergedEnv } = npxCommand(env);
  return runCommand(command, args, {
    env: mergedEnv,
    cwd,
    inherit,
    timeout,
    shell: process.platform === 'win32',
  });
}

export function skillsCliArgs(version, rest) {
  return ['-y', `skills@${version}`, ...rest];
}

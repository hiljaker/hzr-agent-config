import path from 'node:path';
import { readJson } from './paths.mjs';

export function loadSources(root) {
  const sources = readJson(path.join(root, 'catalog', 'sources.json'));
  if (!Array.isArray(sources) || sources.length === 0) {
    throw new Error('catalog/sources.json tidak berisi daftar sumber.');
  }
  return sources;
}

export function loadMcpCatalog(root) {
  return readJson(path.join(root, 'catalog', 'mcp.json'));
}

export function selectorToRegExp(selector) {
  if (selector === '*') return /^.*$/;
  const escaped = selector.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
  return new RegExp(`^${escaped}$`);
}

export function matchesSelector(name, selector) {
  return selectorToRegExp(selector).test(name);
}

export function selectSkillNames(allNames, selector) {
  return allNames.filter((name) => matchesSelector(name, selector));
}

const ANSI_PATTERN = /\x1b\[[0-9;?]*[a-zA-Z]/g;

export function stripAnsi(text) {
  return String(text).replace(ANSI_PATTERN, '');
}

/**
 * Parse output of `npx skills add <source> --list`.
 * The CLI prints an "Available Skills" block where skill names are box lines
 * with four leading spaces and descriptions are indented further.
 */
export function parseSkillListOutput(output) {
  const lines = stripAnsi(output).split(/\r?\n/);
  const names = [];
  let inSkills = false;
  for (const line of lines) {
    if (line.includes('Available Skills')) {
      inSkills = true;
      continue;
    }
    if (!inSkills) continue;
    if (line.includes('Use --skill') || /^[└╰]/.test(line.trim())) break;
    const match = line.match(/^[│|]\s{4}([a-z0-9][a-z0-9._-]*)\s*$/);
    if (match && !names.includes(match[1])) {
      names.push(match[1]);
    }
  }
  return names;
}

export function validateCatalog(root) {
  const errors = [];
  const sources = loadSources(root);
  const agents = readJson(path.join(root, 'catalog', 'agents.json'));
  const ids = new Set();
  for (const source of sources) {
    if (!source.id || ids.has(source.id)) errors.push(`source id duplikat/kosong: ${source.id}`);
    ids.add(source.id);
    if (!['skills-cli', 'local'].includes(source.kind)) {
      errors.push(`source ${source.id}: kind tidak valid (${source.kind})`);
    }
    if (!Number.isInteger(source.expected) || source.expected < 1) {
      errors.push(`source ${source.id}: expected harus bilangan bulat >= 1`);
    }
    if (!source.selector) errors.push(`source ${source.id}: selector kosong`);
    if (source.kind === 'skills-cli' && !source.source) {
      errors.push(`source ${source.id}: source repo kosong`);
    }
    if (source.kind === 'local' && !source.path) {
      errors.push(`source ${source.id}: path lokal kosong`);
    }
  }
  const agentIds = new Set();
  for (const agent of agents) {
    if (!agent.id || agentIds.has(agent.id)) errors.push(`agent id duplikat/kosong: ${agent.id}`);
    agentIds.add(agent.id);
    if (!Array.isArray(agent.detect) || agent.detect.length === 0) {
      errors.push(`agent ${agent.id}: detect kosong`);
    }
  }
  return { errors, sources, agents };
}

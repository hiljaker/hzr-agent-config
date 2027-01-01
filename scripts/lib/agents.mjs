import path from 'node:path';
import { canonicalSkillsDir, homeDir, pathExists, readJson } from './paths.mjs';

export function loadAgents(root) {
  const agents = readJson(path.join(root, 'catalog', 'agents.json'));
  if (!Array.isArray(agents) || agents.length === 0) {
    throw new Error('catalog/agents.json tidak berisi daftar agent.');
  }
  return agents;
}

export function findAgent(agents, id) {
  return agents.find((agent) => agent.id === id) || null;
}

function expandDetectEntry(entry, env) {
  if (entry.env) {
    const value = env[entry.env];
    if (!value) return null;
    return entry.append ? path.join(value, entry.append) : value;
  }
  if (entry.home) {
    return path.join(homeDir(env), entry.home);
  }
  return null;
}

export function detectPaths(agent, env = process.env) {
  const paths = [];
  for (const entry of agent.detect || []) {
    const expanded = expandDetectEntry(entry, env);
    if (expanded) paths.push(expanded);
  }
  return paths;
}

export function isAgentDetected(agent, env = process.env) {
  return detectPaths(agent, env).some((candidate) => pathExists(candidate));
}

export function detectAgents(agents, env = process.env) {
  return agents.filter((agent) => isAgentDetected(agent, env));
}

export function isUniversalAgent(agent) {
  return agent.skillsDir === 'canonical';
}

export function resolveSkillsDir(agent, env = process.env) {
  if (agent.skillsDir === 'canonical') {
    return canonicalSkillsDir(env);
  }
  if (agent.skillsDir && agent.skillsDir.env) {
    const value = env[agent.skillsDir.env];
    if (value) {
      return path.join(value, agent.skillsDir.append || '');
    }
    if (agent.skillsDir.fallbackHome) {
      return path.join(homeDir(env), agent.skillsDir.fallbackHome);
    }
    throw new Error(`Tidak bisa menentukan skillsDir untuk agent ${agent.id}.`);
  }
  if (agent.skillsDir && agent.skillsDir.home) {
    return path.join(homeDir(env), agent.skillsDir.home);
  }
  throw new Error(`skillsDir untuk agent ${agent.id} tidak valid.`);
}

export function describeAgentDetection(agent, env = process.env) {
  const paths = detectPaths(agent, env);
  const detected = paths.some((candidate) => pathExists(candidate));
  return { detected, paths };
}

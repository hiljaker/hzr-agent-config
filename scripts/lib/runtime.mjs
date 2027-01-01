import { failure } from './ui.mjs';

export const MIN_NODE = { major: 22, minor: 20 };

export function isNodeVersionOk(version = process.versions.node) {
  const [major, minor] = version.split('.').map(Number);
  if (major > MIN_NODE.major) return true;
  if (major < MIN_NODE.major) return false;
  return minor >= MIN_NODE.minor;
}

export function requireNode() {
  if (isNodeVersionOk()) return true;
  failure(`Node.js ${MIN_NODE.major}.${MIN_NODE.minor}+ dibutuhkan (terpasang: ${process.versions.node}).`);
  failure('Pasang Node.js versi baru (mis. lewat nvm, fnm, atau nodejs.org), lalu jalankan ulang.');
  return false;
}

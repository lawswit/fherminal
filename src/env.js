import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

// Resolve .env.local next to the project (dev), next to the packaged
// binary, or in the current working directory — whichever exists first.
function candidatePaths() {
  const paths = [];
  try {
    const here = dirname(fileURLToPath(import.meta.url));
    paths.push(join(here, '.env.local')); // script bundle: fherminal.mjs + .env.local side by side
    paths.push(join(here, '..', '.env.local')); // source tree: src/env.js -> project root
  } catch { /* bundled CJS/SEA */ }
  try { paths.push(join(dirname(process.execPath), '.env.local')); } catch { /* ignore */ }
  paths.push(join(process.cwd(), '.env.local'));
  return paths;
}

/**
 * Parse .env content: KEY=value, optional `export ` prefix, optional
 * surrounding single/double quotes, optional trailing comment on
 * unquoted values, CRLF tolerant. Values are never logged here.
 */
export function parseEnvContent(content) {
  const out = {};
  for (const rawLine of String(content).split(/\r?\n/)) {
    const m = rawLine.match(/^\s*(?:export\s+)?([A-Z0-9_]+)\s*=\s*(.*)$/);
    if (!m) continue;
    let value = m[2].trim();
    const quoted = value.match(/^(['"])(.*)\1$/);
    if (quoted) value = quoted[2];
    else value = value.replace(/\s+#.*$/, '').trim();
    out[m[1]] = value;
  }
  return out;
}

export function loadEnvLocal() {
  const path = candidatePaths().find((p) => existsSync(p));
  if (!path) return {};
  const out = parseEnvContent(readFileSync(path, 'utf8'));
  for (const [key, value] of Object.entries(out)) {
    if (!process.env[key]) process.env[key] = value;
  }
  return out;
}

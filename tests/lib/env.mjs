// Test configuration: public values from js/config.js, secrets from _dev/.env (never committed).
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

export function loadEnv() {
  const env = {};
  const cfg = readFileSync(join(ROOT, 'js', 'config.js'), 'utf8');
  for (const key of ['SUPABASE_URL', 'SUPABASE_PUBLISHABLE_KEY']) {
    const m = cfg.match(new RegExp(key + `\\s*=\\s*['"]([^'"]*)['"]`));
    env[key] = m ? m[1] : '';
  }
  const f = join(ROOT, '_dev', '.env');
  if (existsSync(f)) {
    for (const line of readFileSync(f, 'utf8').split(/\r?\n/)) {
      const i = line.indexOf('=');
      if (i > 0 && !line.trim().startsWith('#')) env[line.slice(0, i).trim()] = line.slice(i + 1).trim();
    }
  }
  for (const [k, v] of Object.entries(process.env)) if (k.startsWith('SARA_')) env[k] = v;
  return env;
}

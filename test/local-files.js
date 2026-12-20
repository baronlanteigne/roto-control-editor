import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Files ROTO-SETUP made: [{ name, text }]. Those in test/files/ (their names replaced), and any put in test/local/
 * (git-ignored: your own).
 */
export function setupFiles() {
  return ['files', 'local'].flatMap((dir) => {
    const root = fileURLToPath(new URL(`./${dir}/`, import.meta.url));
    if (dir === 'local' && !existsSync(root)) return [];
    return readdirSync(root, { recursive: true }).map(String).filter((f) => f.endsWith('.json'))
      .map((f) => ({ name: f, text: readFileSync(join(root, f), 'utf8') }));
  });
}

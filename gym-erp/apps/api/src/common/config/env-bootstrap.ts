import * as fs from 'node:fs';
import * as path from 'node:path';

/**
 * Loads apps/api/.env.local and apps/api/.env into process.env BEFORE @gym-erp/database
 * is imported so Prisma's package-level dotenv loader cannot clobber apps/api DATABASE_URL
 * with packages/database/.env. Existing shell environment variables still take precedence.
 */
function loadApiEnvEarly(): void {
  const candidates = [
    path.resolve(process.cwd(), '.env.local'),
    path.resolve(process.cwd(), '.env'),
    path.resolve(__dirname, '../../../.env.local'),
    path.resolve(__dirname, '../../../.env'),
  ];

  const seen = new Set<string>();
  const shellKeys = new Set(Object.keys(process.env));

  for (const filePath of candidates) {
    if (seen.has(filePath) || !fs.existsSync(filePath)) {
      continue;
    }
    seen.add(filePath);

    const content = fs.readFileSync(filePath, 'utf8');
    for (const rawLine of content.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith('#')) continue;
      const eqIdx = line.indexOf('=');
      if (eqIdx <= 0) continue;

      const key = line.slice(0, eqIdx).trim();
      let val = line.slice(eqIdx + 1).trim();
      if (
        (val.startsWith('"') && val.endsWith('"')) ||
        (val.startsWith("'") && val.endsWith("'"))
      ) {
        val = val.slice(1, -1);
      }

      if (!shellKeys.has(key) && process.env[key] === undefined) {
        process.env[key] = val;
      }
    }
  }
}

loadApiEnvEarly();


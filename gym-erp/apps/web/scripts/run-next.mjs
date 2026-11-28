import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

for (const envFile of ['.env.local', '.env']) {
  const fullPath = path.resolve(process.cwd(), envFile);
  if (fs.existsSync(fullPath)) {
    process.loadEnvFile(fullPath);
  }
}

const command = process.argv[2];

if (command === 'dev' || command === 'start') {
  const port = process.env.PORT?.trim();
  if (!port) {
    console.error('PORT environment variable is required (set it in .env.local or your shell).');
    process.exit(1);
  }
  const res = spawnSync('next', [command, '-p', port], { stdio: 'inherit' });
  process.exit(res.status ?? 1);
}

if (command === 'api:types') {
  const swaggerUrl =
    process.env.API_SWAGGER_URL?.trim() ||
    (process.env.API_INTERNAL_URL?.trim()
      ? `${process.env.API_INTERNAL_URL.trim().replace(/\/$/, '')}/api/docs-json`
      : '');
  if (!swaggerUrl) {
    console.error('API_SWAGGER_URL or API_INTERNAL_URL environment variable is required.');
    process.exit(1);
  }
  const res = spawnSync('openapi-typescript', [swaggerUrl, '-o', 'src/lib/api/schema.d.ts'], {
    stdio: 'inherit',
  });
  process.exit(res.status ?? 1);
}

console.error(`Unknown runner command: ${command ?? '<empty>'}`);
process.exit(1);


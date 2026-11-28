#!/usr/bin/env node

if ((process.env.NODE_ENV || '').trim().toLowerCase() === 'production') {
  console.error('FAIL: live-content-smoke.mjs refuses to run when NODE_ENV=production.');
  process.exit(1);
}

const gymId = (process.env.SMOKE_GYM_ID || '').trim();
const apiBase = (
  process.env.SMOKE_API_URL ||
  process.env.API_URL ||
  'http://127.0.0.1:3001/api/v1'
)
  .trim()
  .replace(/\/$/, '');
const userId = (process.env.SMOKE_USER_ID || '').trim();
const bearerToken = (process.env.SMOKE_BEARER_TOKEN || '').trim();

if (!gymId) {
  console.error('FAIL: SMOKE_GYM_ID environment variable is required.');
  process.exit(1);
}

if (!userId && !bearerToken) {
  console.error('FAIL: Set SMOKE_USER_ID (dev mode) or SMOKE_BEARER_TOKEN (jwt mode).');
  process.exit(1);
}

function buildHeaders(withJson = false) {
  const headers = {
    Accept: 'application/json',
    'x-gym-id': gymId,
  };
  if (bearerToken) {
    headers.Authorization = `Bearer ${bearerToken}`;
  } else {
    headers['x-user-id'] = userId;
  }
  if (withJson) {
    headers['Content-Type'] = 'application/json';
  }
  return headers;
}

async function run() {
  let createdId = null;
  const exerciseName = `Smoke Probe Exercise ${Date.now()}`;

  try {
    const createRes = await fetch(`${apiBase}/exercises`, {
      method: 'POST',
      headers: buildHeaders(true),
      body: JSON.stringify({
        name: exerciseName,
        muscleGroup: 'CORE',
        difficulty: 'BEGINNER',
        equipment: 'Bodyweight',
        description: 'Temporary live content smoke verification record',
      }),
    });

    const createText = await createRes.text();
    if (!createRes.ok) {
      throw new Error(`Create failed (${createRes.status}): ${createText}`);
    }

    const created = JSON.parse(createText);
    createdId = created.apiId;
    if (!createdId) {
      throw new Error('Create response missing apiId.');
    }

    const getRes = await fetch(`${apiBase}/exercises/${encodeURIComponent(createdId)}`, {
      method: 'GET',
      headers: buildHeaders(false),
    });
    const getText = await getRes.text();
    if (!getRes.ok) {
      throw new Error(`Read failed (${getRes.status}): ${getText}`);
    }

    const fetched = JSON.parse(getText);
    if (fetched.name !== exerciseName) {
      throw new Error(`Read mismatch: expected "${exerciseName}", got "${fetched.name}".`);
    }

    console.log('PASS');
  } catch (error) {
    console.error(`FAIL: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  } finally {
    if (createdId) {
      try {
        const delRes = await fetch(`${apiBase}/exercises/${encodeURIComponent(createdId)}`, {
          method: 'DELETE',
          headers: buildHeaders(false),
        });
        if (!delRes.ok) {
          console.error(`FAIL: Cleanup delete failed (${delRes.status}).`);
          process.exitCode = 1;
        }
      } catch (cleanupErr) {
        console.error(
          `FAIL: Cleanup delete errored: ${
            cleanupErr instanceof Error ? cleanupErr.message : String(cleanupErr)
          }`,
        );
        process.exitCode = 1;
      }
    }
  }
}

await run();


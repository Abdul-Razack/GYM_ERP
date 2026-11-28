import { notFound } from 'next/navigation';

export const dynamic = 'force-dynamic';

export default function TestErrorPage() {
  // Read NODE_ENV dynamically so Next build DefinePlugin evaluates it per runtime request.
  const nodeEnvKey = 'NODE_ENV';
  const runtimeEnv = process.env[nodeEnvKey];
  if (runtimeEnv !== 'test') {
    notFound();
  }

  throw new Error('Simulated test route error sk_secret_do_not_expose');
}

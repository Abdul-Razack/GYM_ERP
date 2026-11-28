import './common/config/env-bootstrap';
import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { configureHardenedApp } from './common/config/http-hardening';
import { StructuredLogger } from './common/logging/structured-logger.service';

const SHUTDOWN_TIMEOUT_MS = 10_000;

async function bootstrap() {
  const logger = new Logger('Bootstrap');
  const app = await NestFactory.create(AppModule, {
    bodyParser: false,
    bufferLogs: true,
  });
  app.useLogger(new StructuredLogger());
  app.enableShutdownHooks();

  const { swaggerEnabled } = configureHardenedApp(app);
  const configService = app.get(ConfigService);
  const port = configService.get<number>('PORT') ?? 3001;

  let shuttingDown = false;
  const shutdown = (signal: NodeJS.Signals) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.log(`Received ${signal}; draining in-flight requests (10s limit)...`);

    const forceTimer = setTimeout(() => {
      logger.error('Graceful shutdown exceeded 10s timeout; forcing exit.');
      process.exit(1);
    }, SHUTDOWN_TIMEOUT_MS);
    forceTimer.unref();

    void app
      .close()
      .then(() => {
        clearTimeout(forceTimer);
        process.exit(0);
      })
      .catch((err) => {
        clearTimeout(forceTimer);
        logger.error(
          'Error during graceful shutdown',
          err instanceof Error ? err.stack : String(err),
        );
        process.exit(1);
      });
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));

  await app.listen(port);
  logger.log(`GymERP API running on http://localhost:${port}/api/v1`);
  if (swaggerEnabled) {
    logger.log(`Swagger docs at http://localhost:${port}/api/docs`);
  }
}

bootstrap().catch((err) => {
  const logger = new Logger('Bootstrap');
  logger.error('Failed to start GymERP API', err instanceof Error ? err.stack : String(err));
  process.exit(1);
});

import 'reflect-metadata';
import { ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { GlobalHttpExceptionFilter } from './common/filters/http-exception.filter';
import { RedactedLogger, redactSecrets } from './common/logging/redacted-logger';
import { SignalingGateway } from './modules/signaling/signaling.gateway';

async function bootstrap(): Promise<void> {
  const logger = new RedactedLogger('RemoteXAPI');
  const app = await NestFactory.create(AppModule, { logger, rawBody: true, abortOnError: false });

  const configService = app.get(ConfigService);
  const corsOrigins = configService.get<string[]>('CORS_ORIGINS') ?? [
    'http://localhost:1420',
    'http://localhost:3000',
    'http://localhost:3001',
    'http://localhost:3002',
    'http://127.0.0.1:1420',
    'http://127.0.0.1:3000',
    'http://127.0.0.1:3001',
    'http://127.0.0.1:3002',
    'tauri://localhost',
    'http://tauri.localhost',
    'https://tauri.localhost',
  ];

  const isProduction = process.env.NODE_ENV === 'production';
  const lanOriginPattern =
    /^http:\/\/(localhost|127\.0\.0\.1|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[0-1])\.\d+\.\d+)(:\d+)?$/;

  app.enableCors({
    origin: (
      origin: string | undefined,
      callback: (err: Error | null, allow?: boolean) => void,
    ) => {
      if (
        !origin ||
        corsOrigins.includes(origin) ||
        (!isProduction && lanOriginPattern.test(origin))
      ) {
        callback(null, true);
      } else {
        callback(null, false);
      }
    },
    credentials: true,
  });

  app.enableShutdownHooks();
  app.setGlobalPrefix('api/v1');
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );
  app.useGlobalFilters(new GlobalHttpExceptionFilter());

  const port = Number(process.env.PORT || 4000);
  const host = process.env.HOST || '0.0.0.0';
  await app.listen(port, host);

  const signalingGateway = app.get(SignalingGateway);
  signalingGateway.attachToServer(app.getHttpServer());

  logger.log(`RemoteX API listening on http://${host}:${port}/api/v1/health`);
  logger.log(`RemoteX WebSocket signaling attached at ws://${host}:${port}/v1/ws`);
}

bootstrap().catch((err: unknown) => {
  const logger = new RedactedLogger('Bootstrap');
  if (err instanceof Error) {
    logger.error(err, err.stack ? redactSecrets(err.stack) : undefined, 'Bootstrap');
  } else {
    logger.error(String(err), undefined, 'Bootstrap');
  }
  process.exit(1);
});

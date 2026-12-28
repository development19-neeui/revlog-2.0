import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { parseCsvList, type ValidatedEnv } from './config/env.schema';

export function configureNestApp(app: INestApplication): void {
  const configService = app.get<ConfigService<ValidatedEnv, true>>(ConfigService);
  const allowedOrigins = parseCsvList(
    configService.get('ALLOWED_ORIGINS', { infer: true }),
  );

  app.setGlobalPrefix('api/v1');
  app.enableCors({
    origin: allowedOrigins.length > 0 ? allowedOrigins : false,
    credentials: true,
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Brand-Id'],
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  });

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );
}

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule);
  configureNestApp(app);

  const configService = app.get<ConfigService<ValidatedEnv, true>>(ConfigService);
  const port = configService.get('PORT', { infer: true });
  await app.listen(port);
}

if (require.main === module) {
  void bootstrap();
}

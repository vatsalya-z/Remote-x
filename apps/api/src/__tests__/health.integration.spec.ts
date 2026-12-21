import 'reflect-metadata';
import { HttpException, HttpStatus, type ArgumentsHost } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { describe, expect, it, vi } from 'vitest';
import { GlobalHttpExceptionFilter } from '../common/filters/http-exception.filter';
import { HealthController } from '../modules/health/health.controller';
import { HealthService } from '../modules/health/health.service';
import { SupabaseService } from '../modules/supabase/supabase.service';

describe('HealthController & GlobalHttpExceptionFilter (NestJS TestingModule)', () => {
  it('returns sanitized health payload with version, environment, and database status', async () => {
    const mockSupabaseService = {
      checkHealth: async () => ({
        reachable: true,
        statusCode: 200,
        schemaApplied: true,
        detail: 'Supabase reachable and RemoteX devices schema is active.',
      }),
    };

    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({
          ignoreEnvFile: true,
          load: [() => ({ APP_VERSION: '0.1.0', NODE_ENV: 'test' })],
        }),
      ],
      controllers: [HealthController],
      providers: [{ provide: SupabaseService, useValue: mockSupabaseService }, HealthService],
    }).compile();

    const controller = moduleRef.get(HealthController);
    const body = await controller.getHealth();

    expect(body.status).toBe('ok');
    expect(body.service).toBe('remotex-api');
    expect(body.version).toBe('0.1.0');
    expect(body.environment).toBe('test');
    expect(body.database.provider).toBe('supabase');
    expect(body.database.reachable).toBe(true);
    expect(body.database.schemaApplied).toBe(true);
    expect(JSON.stringify(body)).not.toContain('sb_secret_');
    await moduleRef.close();
  });

  it('GlobalHttpExceptionFilter strips secrets and hides internal stack traces', () => {
    const filter = new GlobalHttpExceptionFilter();
    const jsonMock = vi.fn();
    const statusMock = vi.fn(() => ({ json: jsonMock }));

    const mockHost = {
      switchToHttp: () => ({
        getResponse: () => ({ status: statusMock }),
        getRequest: () => ({ url: '/api/v1/health' }),
      }),
    } as unknown as ArgumentsHost;

    filter.catch(
      new HttpException('Bad token sb_secret_test123456', HttpStatus.BAD_REQUEST),
      mockHost,
    );

    expect(statusMock).toHaveBeenCalledWith(400);
    const payload = jsonMock.mock.calls[0][0] as Record<string, unknown>;
    expect(String(payload.detail)).not.toContain('test123456');
    expect(String(payload.detail)).toContain('[REDACTED]');
    expect(payload).not.toHaveProperty('stack');
  });
});

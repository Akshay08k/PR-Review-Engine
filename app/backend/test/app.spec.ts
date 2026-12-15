import { ServiceUnavailableException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { AppModule } from '../src/app.module';
import { WorkerModule } from '../src/worker.module';
import { HealthController } from '../src/health/health.controller';
import { DatabaseService } from '../src/infrastructure/database/database.service';

describe('Phase 0.3 NestJS Foundation', () => {
  it('compiles AppModule and returns liveness and readiness status', async () => {
    const mockDb = {
      healthCheck: jest.fn().mockResolvedValue(true),
      onModuleDestroy: jest.fn(),
    };

    const moduleRef: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(DatabaseService)
      .useValue(mockDb)
      .compile();

    const healthController = moduleRef.get<HealthController>(HealthController);
    expect(healthController.check()).toEqual({
      status: 'ok',
      service: 'pr-review-engine-api',
    });
    await expect(healthController.ready()).resolves.toEqual({
      status: 'ok',
      service: 'pr-review-engine-api',
      database: 'connected',
    });

    await moduleRef.close();
  });

  it('throws ServiceUnavailableException on /health/ready when DB is unreachable', async () => {
    const mockDb = {
      healthCheck: jest.fn().mockResolvedValue(false),
      onModuleDestroy: jest.fn(),
    };

    const moduleRef: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(DatabaseService)
      .useValue(mockDb)
      .compile();

    const healthController = moduleRef.get<HealthController>(HealthController);
    await expect(healthController.ready()).rejects.toThrow(
      ServiceUnavailableException,
    );

    await moduleRef.close();
  });

  it('compiles WorkerModule', async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({
      imports: [WorkerModule],
    }).compile();

    expect(moduleRef).toBeDefined();
    await moduleRef.close();
  });
});

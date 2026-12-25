import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { DatabaseService } from '../infrastructure/database/database.service';
import { PublicRoute } from '../infrastructure/security/security-auth.guard';

@PublicRoute()
@Controller('health')
export class HealthController {
  constructor(private readonly database: DatabaseService) {}

  /**
   * Returns basic liveness status for the API process.
   */
  @Get()
  check(): { status: string; service: string } {
    return { status: 'ok', service: 'pr-review-engine-api' };
  }

  /**
   * Verifies readiness including PostgreSQL connectivity.
   */
  @Get('ready')
  async ready(): Promise<{
    status: string;
    service: string;
    database: 'connected';
  }> {
    const dbOk = await this.database.healthCheck();
    if (!dbOk) {
      throw new ServiceUnavailableException('Database is not reachable');
    }
    return {
      status: 'ok',
      service: 'pr-review-engine-api',
      database: 'connected',
    };
  }
}

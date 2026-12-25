import { Global, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { SecurityAuditService } from './security-audit.service';
import { SecurityAuthGuard } from './security-auth.guard';
import { SecurityController } from './security.controller';
import { SecurityService } from './security.service';

@Global()
@Module({
  controllers: [SecurityController],
  providers: [
    SecurityAuditService,
    SecurityService,
    {
      provide: APP_GUARD,
      useClass: SecurityAuthGuard,
    },
  ],
  exports: [SecurityAuditService, SecurityService],
})
export class SecurityModule {}

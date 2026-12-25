import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import {
  SecurityAuditLogRecord,
  SecurityAuditOutcome,
} from './security.types';

@Injectable()
export class SecurityAuditService {
  constructor(private readonly database: DatabaseService) {}

  async recordEvent(params: {
    tenantId?: string | null;
    actorId?: string | null;
    eventType: string;
    resourceType?: string | null;
    resourceId?: string | null;
    outcome: SecurityAuditOutcome;
    metadata?: Record<string, unknown>;
  }): Promise<void> {
    try {
      await this.database.query(
        `
        INSERT INTO security_audit_logs (
          tenant_id, actor_id, event_type, resource_type, resource_id, outcome, metadata
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)
        `,
        [
          params.tenantId ?? null,
          params.actorId ?? null,
          params.eventType,
          params.resourceType ?? null,
          params.resourceId ?? null,
          params.outcome,
          JSON.stringify(params.metadata ?? {}),
        ],
      );
    } catch {
      // Never crash primary request flow if audit logging fails during shutdown/test teardown
    }
  }

  async listEvents(params?: {
    tenantId?: string;
    limit?: number;
  }): Promise<SecurityAuditLogRecord[]> {
    const limit = Math.min(Math.max(params?.limit ?? 50, 1), 200);
    const res = params?.tenantId
      ? await this.database.query<{
          id: string;
          tenant_id: string | null;
          actor_id: string | null;
          event_type: string;
          resource_type: string | null;
          resource_id: string | null;
          outcome: SecurityAuditOutcome;
          metadata: Record<string, unknown>;
          created_at: Date;
        }>(
          `
          SELECT * FROM security_audit_logs
          WHERE tenant_id = $1
          ORDER BY created_at DESC
          LIMIT $2
          `,
          [params.tenantId, limit],
        )
      : await this.database.query<{
          id: string;
          tenant_id: string | null;
          actor_id: string | null;
          event_type: string;
          resource_type: string | null;
          resource_id: string | null;
          outcome: SecurityAuditOutcome;
          metadata: Record<string, unknown>;
          created_at: Date;
        }>(
          `
          SELECT * FROM security_audit_logs
          ORDER BY created_at DESC
          LIMIT $1
          `,
          [limit],
        );

    return res.rows.map((r) => ({
      id: r.id,
      tenantId: r.tenant_id,
      actorId: r.actor_id,
      eventType: r.event_type,
      resourceType: r.resource_type,
      resourceId: r.resource_id,
      outcome: r.outcome,
      metadata: r.metadata ?? {},
      createdAt: new Date(r.created_at),
    }));
  }
}

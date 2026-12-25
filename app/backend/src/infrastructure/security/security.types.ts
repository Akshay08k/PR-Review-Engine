export type SecurityRole = 'admin' | 'reviewer' | 'viewer';

export interface AuthPrincipal {
  tenantId: string;
  userId: string;
  role: SecurityRole;
  tokenId: string | null;
  allowedRepositoryIds: string[] | null;
}

export const DEFAULT_TENANT_ID = '00000000-0000-0000-0000-000000000001';

export type SecurityAuditOutcome = 'allowed' | 'denied' | 'redacted' | 'error';

export interface SecurityAuditLogRecord {
  id: string;
  tenantId: string | null;
  actorId: string | null;
  eventType: string;
  resourceType: string | null;
  resourceId: string | null;
  outcome: SecurityAuditOutcome;
  metadata: Record<string, unknown>;
  createdAt: Date;
}

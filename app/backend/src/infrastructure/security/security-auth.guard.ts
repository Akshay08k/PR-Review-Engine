import {
  CanActivate,
  ExecutionContext,
  Injectable,
  SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { SecurityService } from './security.service';
import { AuthPrincipal } from './security.types';

export const IS_PUBLIC_KEY = 'isPublicRoute';
export const PublicRoute = () => SetMetadata(IS_PUBLIC_KEY, true);

export interface AuthenticatedRequest {
  headers: Record<string, string | string[] | undefined>;
  params?: Record<string, string>;
  body?: Record<string, unknown>;
  principal?: AuthPrincipal;
}

@Injectable()
export class SecurityAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly security: SecurityService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (context.getType() !== 'http') {
      return true;
    }

    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) {
      return true;
    }

    const req = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const principal = await this.security.authenticateHeaders(req.headers ?? {});
    req.principal = principal;

    const params = req.params ?? {};
    const bodyRepoId =
      typeof req.body?.repositoryId === 'string'
        ? req.body.repositoryId
        : undefined;

    const repositoryId = await this.security.resolveRepositoryIdForResource({
      repositoryId:
        params.repositoryId ??
        (params.id && req.params?.id && !params.revisionId && !this.isPullRequestRoute(context)
          ? params.id
          : undefined) ??
        bodyRepoId,
      prRevisionId: params.prRevisionId ?? params.revisionId,
      pullRequestId: this.isPullRequestRoute(context) ? params.id : undefined,
      sessionId: params.sessionId,
      jobId: params.jobId,
    });

    if (repositoryId) {
      await this.security.assertRepositoryAccess(principal, repositoryId);
    }

    return true;
  }

  private isPullRequestRoute(context: ExecutionContext): boolean {
    return context.getClass().name === 'PrIntegrationController';
  }
}

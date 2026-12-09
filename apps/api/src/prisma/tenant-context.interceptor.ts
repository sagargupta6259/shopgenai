import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { GlobalRole } from '@prisma/client';
import { Observable } from 'rxjs';
import { RequestUser } from '../auth/auth.types';
import { runWithTenantContext } from './tenant-context';

/**
 * Binds the authenticated user's organizationId and Founder privilege flag into AsyncLocalStorage
 * so every downstream Prisma query executes with PostgreSQL RLS session variables set.
 */
@Injectable()
export class TenantContextInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<any> {
    if (context.getType() !== 'http') {
      return next.handle();
    }

    const req = context.switchToHttp().getRequest();
    const user: RequestUser | undefined = req?.user;
    const state = {
      organizationId: user?.organizationId ?? null,
      isFounder: user?.globalRole === GlobalRole.FOUNDER_SUPER_ADMIN,
    };

    return new Observable((subscriber) =>
      runWithTenantContext(state, () => next.handle().subscribe(subscriber)),
    );
  }
}

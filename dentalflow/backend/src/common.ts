import {
  CanActivate,
  createParamDecorator,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  SetMetadata,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { Role } from './entities';

export const JWT_SECRET = process.env.JWT_SECRET || 'dev-only-change-me';

export interface AuthUser {
  id: number;
  sub?: number;
  role: Role;
  user_type?: Role;
  email: string;
  branchId?: number;
  branch_id?: number | null;
}

export const Roles = (...roles: Role[]) => SetMetadata('roles', roles);
export const Public = () => SetMetadata('public', true);

export const CurrentUser = createParamDecorator(
  (_d: unknown, ctx: ExecutionContext): AuthUser => ctx.switchToHttp().getRequest().user,
);

/** Verifies Bearer JWT on every non-@Public() route and populates req.user. Returns 401 when missing/invalid. */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(private jwt: JwtService, private reflector: Reflector) {}

  canActivate(ctx: ExecutionContext): boolean {
    const isPublic = this.reflector.getAllAndOverride<boolean>('public', [
      ctx.getHandler(),
      ctx.getClass(),
    ]);
    if (isPublic) return true;

    const req = ctx.switchToHttp().getRequest();
    const header: string = req.headers['authorization'] || '';
    const token = header.startsWith('Bearer ') ? header.slice(7).trim() : null;
    if (!token) throw new UnauthorizedException('Please log in.');

    let decoded: any;
    try {
      decoded = this.jwt.verify(token, { secret: JWT_SECRET });
    } catch {
      throw new UnauthorizedException('Session expired. Please log in again.');
    }

    const id = Number(decoded?.id ?? decoded?.sub);
    const role = (decoded?.role ?? decoded?.user_type) as Role;
    const rawBranch = decoded?.branchId ?? decoded?.branch_id;
    const branchId = rawBranch != null ? Number(rawBranch) : undefined;

    if (!id || !role) {
      throw new UnauthorizedException('Session expired. Please log in again.');
    }

    req.user = {
      id,
      sub: id,
      role,
      user_type: role,
      email: decoded.email,
      branchId,
      branch_id: branchId ?? null,
    } satisfies AuthUser;

    return true;
  }
}

/** Enforces @Roles(...) RBAC metadata after JwtAuthGuard. Returns 403 when user lacks required role. */
@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private reflector: Reflector) {}

  canActivate(ctx: ExecutionContext): boolean {
    const isPublic = this.reflector.getAllAndOverride<boolean>('public', [
      ctx.getHandler(),
      ctx.getClass(),
    ]);
    if (isPublic) return true;

    const roles = this.reflector.getAllAndOverride<Role[]>('roles', [
      ctx.getHandler(),
      ctx.getClass(),
    ]);
    if (!roles || roles.length === 0) return true;

    const req = ctx.switchToHttp().getRequest();
    const user = req.user as AuthUser | undefined;
    if (!user || !roles.includes(user.role)) {
      throw new ForbiddenException('You do not have access to this resource.'); // TC-016
    }
    return true;
  }
}

/** Backward-compatible combined guard if referenced directly. */
@Injectable()
export class AuthGuard implements CanActivate {
  private jwtGuard: JwtAuthGuard;
  private rolesGuard: RolesGuard;

  constructor(jwt: JwtService, reflector: Reflector) {
    this.jwtGuard = new JwtAuthGuard(jwt, reflector);
    this.rolesGuard = new RolesGuard(reflector);
  }

  canActivate(ctx: ExecutionContext): boolean {
    return this.jwtGuard.canActivate(ctx) && this.rolesGuard.canActivate(ctx);
  }
}

// ---- clinic schedule configuration (adjust per clinic) ----
export const CLINIC = {
  openHour: 9,
  closeHour: 17,
  slotMinutes: 60,
  lunch: { from: '12:00', to: '13:00' },
  closedWeekdays: [0], // Sunday
};

export function pad(n: number) {
  return String(n).padStart(2, '0');
}

export function toMin(t: string) {
  const [h, m] = t.split(':').map(Number);
  return h * 60 + m;
}

export function fromMin(m: number) {
  return `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
}

export function allSlots(): string[] {
  const out: string[] = [];
  for (let m = CLINIC.openHour * 60; m + CLINIC.slotMinutes <= CLINIC.closeHour * 60; m += CLINIC.slotMinutes) {
    if (m >= toMin(CLINIC.lunch.from) && m < toMin(CLINIC.lunch.to)) continue;
    out.push(fromMin(m));
  }
  return out;
}

export function isValidDate(d: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(d) && !isNaN(Date.parse(d));
}

export function todayStr() {
  const n = new Date(Date.now() + 8 * 3600 * 1000); // Asia/Manila (UTC+8)
  return n.toISOString().slice(0, 10);
}

export function nowTimeStr() {
  const n = new Date(Date.now() + 8 * 3600 * 1000);
  return n.toISOString().slice(11, 16);
}

export function weekday(d: string) {
  return new Date(d + 'T00:00:00Z').getUTCDay();
}

import {
  CanActivate, createParamDecorator, ExecutionContext, ForbiddenException,
  Injectable, SetMetadata, UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { Role } from './entities';

export const JWT_SECRET = process.env.JWT_SECRET || 'dev-only-change-me';

export interface AuthUser {
  id: number;
  role: Role;
  email: string;
  branchId?: number;
}

export const Roles = (...roles: Role[]) => SetMetadata('roles', roles);
export const CurrentUser = createParamDecorator(
  (_d: unknown, ctx: ExecutionContext): AuthUser => ctx.switchToHttp().getRequest().user,
);

/** Authenticates every request (JWT) and enforces @Roles(...) when present. REQ-34 / REQ-37. */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(private jwt: JwtService, private reflector: Reflector) {}

  canActivate(ctx: ExecutionContext): boolean {
    const isPublic = this.reflector.getAllAndOverride<boolean>('public', [
      ctx.getHandler(), ctx.getClass(),
    ]);
    if (isPublic) return true;
    const req = ctx.switchToHttp().getRequest();
    const header: string = req.headers['authorization'] || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : null;
    if (!token) throw new UnauthorizedException('Please log in.');
    try {
      req.user = this.jwt.verify(token, { secret: JWT_SECRET }) as AuthUser;
    } catch {
      throw new UnauthorizedException('Session expired. Please log in again.');
    }
    const roles = this.reflector.getAllAndOverride<Role[]>('roles', [
      ctx.getHandler(), ctx.getClass(),
    ]);
    if (roles && !roles.includes(req.user.role)) {
      throw new ForbiddenException('You do not have access to this resource.'); // TC-016
    }
    return true;
  }
}

export const Public = () => SetMetadata('public', true);

// ---- clinic schedule configuration (adjust per clinic) ----
export const CLINIC = {
  openHour: 9,
  closeHour: 17,
  slotMinutes: 60,
  lunch: { from: '12:00', to: '13:00' },
  closedWeekdays: [0], // Sunday
};

export function pad(n: number) { return String(n).padStart(2, '0'); }

export function toMin(t: string) { const [h, m] = t.split(':').map(Number); return h * 60 + m; }
export function fromMin(m: number) { return `${pad(Math.floor(m / 60))}:${pad(m % 60)}`; }

export function allSlots(): string[] {
  const out: string[] = [];
  for (let m = CLINIC.openHour * 60; m + CLINIC.slotMinutes <= CLINIC.closeHour * 60; m += CLINIC.slotMinutes) {
    if (m >= toMin(CLINIC.lunch.from) && m < toMin(CLINIC.lunch.to)) continue;
    out.push(fromMin(m));
  }
  return out;
}

export function isValidDate(d: string) { return /^\d{4}-\d{2}-\d{2}$/.test(d) && !isNaN(Date.parse(d)); }

export function todayStr() {
  const n = new Date(Date.now() + 8 * 3600 * 1000); // Asia/Manila (UTC+8)
  return n.toISOString().slice(0, 10);
}
export function nowTimeStr() {
  const n = new Date(Date.now() + 8 * 3600 * 1000);
  return n.toISOString().slice(11, 16);
}
export function weekday(d: string) { return new Date(d + 'T00:00:00Z').getUTCDay(); }

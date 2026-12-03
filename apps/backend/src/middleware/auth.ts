import { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { RoleName } from '@routesphere/shared-types';
import { env } from '../config/env';
import { ForbiddenError, UnauthorizedError } from '../shared/errors';

export interface JwtUserPayload {
  sub: string;
  email: string;
  role: RoleName;
  driverId?: string | null;
  sessionId?: string;
}

function extractCookieToken(cookieHeader: string | undefined, name: string): string | null {
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(';')) {
    const [k, ...rest] = part.trim().split('=');
    if (k === name) return decodeURIComponent(rest.join('='));
  }
  return null;
}

export function requireAuth(req: Request, _res: Response, next: NextFunction): void {
  const authHeader = req.header('authorization');
  const bearerToken = authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;
  const cookieToken = extractCookieToken(req.header('cookie'), 'rs_access_token');
  const token = bearerToken || cookieToken;

  if (!token) {
    next(new UnauthorizedError('Missing or invalid Authorization header'));
    return;
  }

  try {
    const decoded = jwt.verify(token, env.JWT_ACCESS_SECRET) as JwtUserPayload;
    req.user = {
      id: decoded.sub,
      email: decoded.email,
      role: decoded.role,
      driverId: decoded.driverId ?? null,
      sessionId: decoded.sessionId,
    };
    next();
  } catch {
    next(new UnauthorizedError('Access token is expired or invalid'));
  }
}

export function requireRole(...allowedRoles: RoleName[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      next(new UnauthorizedError('Authentication required'));
      return;
    }
    if (!allowedRoles.includes(req.user.role)) {
      next(new ForbiddenError(`Role ${req.user.role} is not authorized for this operation`));
      return;
    }
    next();
  };
}

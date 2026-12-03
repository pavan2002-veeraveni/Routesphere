import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { RoleName } from '@routesphere/shared-types';
import { env } from '../../config/env';
import { prisma } from '../../config/prisma';
import { ConflictError, NotFoundError, UnauthorizedError } from '../../shared/errors';
import { recordAuditLog } from '../audit/audit.service';

function hashToken(raw: string): string {
  return crypto.createHash('sha256').update(raw).digest('hex');
}

function signAccessToken(payload: {
  sub: string;
  email: string;
  role: RoleName;
  driverId?: string | null;
  sessionId: string;
}): string {
  return jwt.sign(payload, env.JWT_ACCESS_SECRET, {
    expiresIn: env.JWT_ACCESS_EXPIRES_IN as jwt.SignOptions['expiresIn'],
  });
}

function signRefreshToken(payload: { sub: string; tokenId: string; familyId: string }): string {
  return jwt.sign(payload, env.JWT_REFRESH_SECRET, {
    expiresIn: env.JWT_REFRESH_EXPIRES_IN as jwt.SignOptions['expiresIn'],
  });
}

export const authService = {
  async register(input: {
    email: string;
    password: string;
    firstName: string;
    lastName: string;
    phone?: string;
    role?: RoleName;
    ipAddress?: string;
    requestId?: string;
  }) {
    const existing = await prisma.user.findUnique({ where: { email: input.email.toLowerCase() } });
    if (existing) {
      throw new ConflictError('An account with this email already exists');
    }

    // Public self-registration defaults to CUSTOMER unless overridden safely by admin path
    const targetRoleName: RoleName = input.role ?? 'CUSTOMER';
    const role = await prisma.role.findUnique({ where: { name: targetRoleName } });
    if (!role) {
      throw new NotFoundError(`Role ${targetRoleName} is not configured`);
    }

    const passwordHash = await bcrypt.hash(input.password, env.BCRYPT_ROUNDS);
    const user = await prisma.user.create({
      data: {
        email: input.email.toLowerCase(),
        passwordHash,
        firstName: input.firstName,
        lastName: input.lastName,
        phone: input.phone,
        roleId: role.id,
      },
      include: { role: true, driverProfile: true },
    });

    await recordAuditLog({
      actorId: user.id,
      action: 'USER_REGISTERED',
      entityType: 'User',
      entityId: user.id,
      afterState: { email: user.email, role: user.role.name },
      ipAddress: input.ipAddress,
      requestId: input.requestId,
    });

    const tokens = await this.issueSessionTokens(user.id, user.email, user.role.name, user.driverProfile?.id ?? null, {
      ipAddress: input.ipAddress,
    });

    return {
      user: {
        id: user.id,
        email: user.email,
        firstName: user.firstName,
        lastName: user.lastName,
        role: user.role.name,
        driverId: user.driverProfile?.id ?? null,
      },
      ...tokens,
    };
  },

  async login(input: { email: string; password: string; ipAddress?: string; userAgent?: string; requestId?: string }) {
    const user = await prisma.user.findFirst({
      where: { email: input.email.toLowerCase(), deletedAt: null },
      include: { role: true, driverProfile: true },
    });

    if (!user || !user.isActive) {
      throw new UnauthorizedError('Invalid email or password');
    }

    const valid = await bcrypt.compare(input.password, user.passwordHash);
    if (!valid) {
      await recordAuditLog({
        actorId: user.id,
        action: 'LOGIN_FAILED',
        entityType: 'User',
        entityId: user.id,
        ipAddress: input.ipAddress,
        requestId: input.requestId,
      });
      throw new UnauthorizedError('Invalid email or password');
    }

    await prisma.user.update({
      where: { id: user.id },
      data: { lastLoginAt: new Date() },
    });

    const tokens = await this.issueSessionTokens(user.id, user.email, user.role.name, user.driverProfile?.id ?? null, {
      ipAddress: input.ipAddress,
      userAgent: input.userAgent,
    });

    await recordAuditLog({
      actorId: user.id,
      action: 'USER_LOGGED_IN',
      entityType: 'User',
      entityId: user.id,
      ipAddress: input.ipAddress,
      requestId: input.requestId,
    });

    return {
      user: {
        id: user.id,
        email: user.email,
        firstName: user.firstName,
        lastName: user.lastName,
        role: user.role.name,
        driverId: user.driverProfile?.id ?? null,
      },
      ...tokens,
    };
  },

  async issueSessionTokens(
    userId: string,
    email: string,
    role: RoleName,
    driverId: string | null,
    meta?: { ipAddress?: string; userAgent?: string }
  ) {
    const session = await prisma.userSession.create({
      data: {
        userId,
        ipAddress: meta?.ipAddress,
        userAgent: meta?.userAgent,
        expiresAt: new Date(Date.now() + 7 * 24 * 3600 * 1000),
      },
    });

    const tokenId = crypto.randomUUID();
    const familyId = crypto.randomUUID();
    const refreshToken = signRefreshToken({ sub: userId, tokenId, familyId });

    await prisma.refreshToken.create({
      data: {
        id: tokenId,
        userId,
        sessionId: session.id,
        tokenHash: hashToken(refreshToken),
        familyId,
        expiresAt: new Date(Date.now() + 7 * 24 * 3600 * 1000),
      },
    });

    const accessToken = signAccessToken({
      sub: userId,
      email,
      role,
      driverId,
      sessionId: session.id,
    });

    return { accessToken, refreshToken };
  },

  async refresh(rawRefreshToken: string, ipAddress?: string) {
    let decoded: { sub: string; tokenId: string; familyId: string };
    try {
      decoded = jwt.verify(rawRefreshToken, env.JWT_REFRESH_SECRET) as {
        sub: string;
        tokenId: string;
        familyId: string;
      };
    } catch {
      throw new UnauthorizedError('Refresh token is invalid or expired');
    }

    const tokenHash = hashToken(rawRefreshToken);
    const existing = await prisma.refreshToken.findUnique({
      where: { tokenHash },
      include: { user: { include: { role: true, driverProfile: true } }, session: true },
    });

    if (
      !existing ||
      existing.userId !== decoded.sub ||
      existing.revokedAt ||
      existing.expiresAt < new Date() ||
      existing.session.revokedAt
    ) {
      // Token reuse detected -> revoke entire token family
      if (existing) {
        await prisma.refreshToken.updateMany({
          where: { familyId: existing.familyId, revokedAt: null },
          data: { revokedAt: new Date() },
        });
      }
      throw new UnauthorizedError('Refresh token has been revoked or expired');
    }

    if (!existing.user.isActive || existing.user.deletedAt) {
      throw new UnauthorizedError('User account is inactive');
    }

    const newTokenId = crypto.randomUUID();
    const newRefreshToken = signRefreshToken({
      sub: existing.userId,
      tokenId: newTokenId,
      familyId: existing.familyId,
    });

    await prisma.$transaction([
      prisma.refreshToken.update({
        where: { id: existing.id },
        data: { revokedAt: new Date(), replacedByTokenId: newTokenId },
      }),
      prisma.refreshToken.create({
        data: {
          id: newTokenId,
          userId: existing.userId,
          sessionId: existing.sessionId,
          tokenHash: hashToken(newRefreshToken),
          familyId: existing.familyId,
          expiresAt: new Date(Date.now() + 7 * 24 * 3600 * 1000),
        },
      }),
    ]);

    const accessToken = signAccessToken({
      sub: existing.user.id,
      email: existing.user.email,
      role: existing.user.role.name,
      driverId: existing.user.driverProfile?.id ?? null,
      sessionId: existing.sessionId,
    });

    await recordAuditLog({
      actorId: existing.userId,
      action: 'TOKEN_REFRESHED',
      entityType: 'UserSession',
      entityId: existing.sessionId,
      ipAddress,
    });

    return { accessToken, refreshToken: newRefreshToken };
  },

  async logout(userId: string, sessionId?: string, refreshToken?: string) {
    if (sessionId) {
      await prisma.userSession.updateMany({
        where: { id: sessionId, userId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      await prisma.refreshToken.updateMany({
        where: { sessionId, userId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    } else if (refreshToken) {
      const tokenHash = hashToken(refreshToken);
      await prisma.refreshToken.updateMany({
        where: { tokenHash, userId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    }
    await recordAuditLog({
      actorId: userId,
      action: 'USER_LOGGED_OUT',
      entityType: 'User',
      entityId: userId,
    });
  },

  async forgotPassword(email: string) {
    const user = await prisma.user.findFirst({ where: { email: email.toLowerCase(), deletedAt: null } });
    if (!user) {
      // Do not leak email existence
      return { message: 'If an account exists for that email, a reset token has been generated.' };
    }
    const rawToken = crypto.randomBytes(24).toString('hex');
    await prisma.user.update({
      where: { id: user.id },
      data: {
        resetTokenHash: hashToken(rawToken),
        resetTokenExpiresAt: new Date(Date.now() + 30 * 60 * 1000),
      },
    });
    await recordAuditLog({
      actorId: user.id,
      action: 'PASSWORD_RESET_REQUESTED',
      entityType: 'User',
      entityId: user.id,
    });
    // In non-production dev/test mode, return preview token metadata for sandbox verification
    return {
      message: 'If an account exists for that email, a reset token has been generated.',
      ...(env.NODE_ENV === 'test' && env.EXPOSE_SANDBOX_RESET_TOKEN === 'true' ? { sandboxResetToken: rawToken } : {}),
    };
  },

  async resetPassword(token: string, newPassword: string) {
    const tokenHash = hashToken(token);
    const user = await prisma.user.findFirst({
      where: {
        resetTokenHash: tokenHash,
        resetTokenExpiresAt: { gt: new Date() },
        deletedAt: null,
      },
    });
    if (!user) {
      throw new UnauthorizedError('Password reset token is invalid or expired');
    }

    const passwordHash = await bcrypt.hash(newPassword, env.BCRYPT_ROUNDS);
    await prisma.$transaction([
      prisma.user.update({
        where: { id: user.id },
        data: {
          passwordHash,
          resetTokenHash: null,
          resetTokenExpiresAt: null,
        },
      }),
      prisma.refreshToken.updateMany({
        where: { userId: user.id, revokedAt: null },
        data: { revokedAt: new Date() },
      }),
      prisma.userSession.updateMany({
        where: { userId: user.id, revokedAt: null },
        data: { revokedAt: new Date() },
      }),
    ]);

    await recordAuditLog({
      actorId: user.id,
      action: 'PASSWORD_RESET_COMPLETED',
      entityType: 'User',
      entityId: user.id,
    });

    return { message: 'Password updated successfully. Please log in again.' };
  },

  async getMe(userId: string) {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      include: { role: true, driverProfile: true },
    });
    if (!user || user.deletedAt) {
      throw new NotFoundError('User not found');
    }
    return {
      id: user.id,
      email: user.email,
      firstName: user.firstName,
      lastName: user.lastName,
      phone: user.phone,
      role: user.role.name,
      driverId: user.driverProfile?.id ?? null,
      isActive: user.isActive,
      lastLoginAt: user.lastLoginAt,
    };
  },
};

import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { roleEnum, paginationQuerySchema } from '@routesphere/api-contracts';
import { env } from '../../config/env';
import { prisma } from '../../config/prisma';
import { requireAuth, requireRole } from '../../middleware/auth';
import { validateRequest } from '../../middleware/validate';
import { ConflictError, NotFoundError } from '../../shared/errors';
import { buildPaginationMeta } from '../../utils/helpers';
import { recordAuditLog } from '../audit/audit.service';

export const usersRouter = Router();

usersRouter.use(requireAuth, requireRole('FLEET_ADMIN'));

const createUserSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8).max(128),
  firstName: z.string().min(1).max(80),
  lastName: z.string().min(1).max(80),
  phone: z.string().max(30).optional(),
  role: roleEnum,
});

const updateUserSchema = z.object({
  firstName: z.string().min(1).max(80).optional(),
  lastName: z.string().min(1).max(80).optional(),
  phone: z.string().max(30).optional(),
  role: roleEnum.optional(),
  isActive: z.boolean().optional(),
});

usersRouter.get('/', validateRequest({ query: paginationQuerySchema }), async (req, res, next) => {
  try {
    const { page, limit, search } = req.query as unknown as { page: number; limit: number; search?: string };
    const where = {
      deletedAt: null,
      ...(search
        ? {
            OR: [
              { email: { contains: search, mode: 'insensitive' as const } },
              { firstName: { contains: search, mode: 'insensitive' as const } },
              { lastName: { contains: search, mode: 'insensitive' as const } },
            ],
          }
        : {}),
    };

    const [items, total] = await Promise.all([
      prisma.user.findMany({
        where,
        skip: (page - 1) * limit,
        take: limit,
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          email: true,
          firstName: true,
          lastName: true,
          phone: true,
          isActive: true,
          lastLoginAt: true,
          createdAt: true,
          role: { select: { name: true } },
        },
      }),
      prisma.user.count({ where }),
    ]);

    res.json({
      data: items.map((u) => ({ ...u, role: u.role.name })),
      meta: buildPaginationMeta(page, limit, total),
    });
  } catch (err) {
    next(err);
  }
});

usersRouter.get('/:id', async (req, res, next) => {
  try {
    const user = await prisma.user.findFirst({
      where: { id: String(req.params.id), deletedAt: null },
      select: {
        id: true,
        email: true,
        firstName: true,
        lastName: true,
        phone: true,
        isActive: true,
        lastLoginAt: true,
        createdAt: true,
        role: { select: { name: true } },
      },
    });
    if (!user) throw new NotFoundError('User not found');
    res.json({ ...user, role: user.role.name });
  } catch (err) {
    next(err);
  }
});

usersRouter.post('/', validateRequest({ body: createUserSchema }), async (req, res, next) => {
  try {
    const existing = await prisma.user.findUnique({ where: { email: req.body.email.toLowerCase() } });
    if (existing) throw new ConflictError('User with this email already exists');

    const role = await prisma.role.findUnique({ where: { name: req.body.role } });
    if (!role) throw new NotFoundError('Role not found');

    const passwordHash = await bcrypt.hash(req.body.password, env.BCRYPT_ROUNDS);
    const created = await prisma.user.create({
      data: {
        email: req.body.email.toLowerCase(),
        passwordHash,
        firstName: req.body.firstName,
        lastName: req.body.lastName,
        phone: req.body.phone,
        roleId: role.id,
      },
      select: {
        id: true,
        email: true,
        firstName: true,
        lastName: true,
        phone: true,
        isActive: true,
        role: { select: { name: true } },
      },
    });

    await recordAuditLog({
      actorId: req.user!.id,
      action: 'USER_CREATED',
      entityType: 'User',
      entityId: created.id,
      afterState: { email: created.email, role: created.role.name },
      requestId: req.requestId,
    });

    res.status(201).json({ ...created, role: created.role.name });
  } catch (err) {
    next(err);
  }
});

usersRouter.patch('/:id', validateRequest({ body: updateUserSchema }), async (req, res, next) => {
  try {
    const existing = await prisma.user.findFirst({
      where: { id: String(req.params.id), deletedAt: null },
      include: { role: true },
    });
    if (!existing) throw new NotFoundError('User not found');

    let roleId = existing.roleId;
    if (req.body.role) {
      const role = await prisma.role.findUnique({ where: { name: req.body.role } });
      if (!role) throw new NotFoundError('Role not found');
      roleId = role.id;
    }

    const updated = await prisma.user.update({
      where: { id: existing.id },
      data: {
        firstName: req.body.firstName,
        lastName: req.body.lastName,
        phone: req.body.phone,
        isActive: req.body.isActive,
        roleId,
      },
      select: {
        id: true,
        email: true,
        firstName: true,
        lastName: true,
        phone: true,
        isActive: true,
        role: { select: { name: true } },
      },
    });

    await recordAuditLog({
      actorId: req.user!.id,
      action: 'USER_UPDATED',
      entityType: 'User',
      entityId: updated.id,
      beforeState: { isActive: existing.isActive, role: existing.role.name },
      afterState: { isActive: updated.isActive, role: updated.role.name },
      requestId: req.requestId,
    });

    res.json({ ...updated, role: updated.role.name });
  } catch (err) {
    next(err);
  }
});

usersRouter.delete('/:id', async (req, res, next) => {
  try {
    const existing = await prisma.user.findFirst({ where: { id: String(req.params.id), deletedAt: null } });
    if (!existing) throw new NotFoundError('User not found');

    await prisma.user.update({
      where: { id: existing.id },
      data: { deletedAt: new Date(), isActive: false },
    });

    await recordAuditLog({
      actorId: req.user!.id,
      action: 'USER_DELETED',
      entityType: 'User',
      entityId: existing.id,
      requestId: req.requestId,
    });

    res.status(200).json({ message: 'User deactivated', id: existing.id });
  } catch (err) {
    next(err);
  }
});

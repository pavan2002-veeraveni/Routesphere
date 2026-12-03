import crypto from 'crypto';
import { NextFunction, Request, Response } from 'express';
import { prisma } from '../config/prisma';
import { ConflictError } from '../shared/errors';

export function idempotencyMiddleware(req: Request, res: Response, next: NextFunction): void {
  const key = req.header('idempotency-key')?.trim();
  if (!key) {
    next();
    return;
  }

  const requestHash = crypto
    .createHash('sha256')
    .update(JSON.stringify({ method: req.method, path: req.baseUrl + req.path, body: req.body ?? {} }))
    .digest('hex');

  prisma.idempotencyKey
    .findUnique({ where: { key } })
    .then((existing) => {
      if (existing) {
        if (existing.requestHash !== requestHash) {
          next(new ConflictError('Idempotency-Key reused with a different request payload'));
          return;
        }
        res.setHeader('X-Idempotent-Replay', 'true');
        res.status(existing.responseStatus).json(existing.responseBody);
        return;
      }

      const originalJson = res.json.bind(res);
      res.json = ((body: unknown) => {
        if (res.statusCode < 500) {
          prisma.idempotencyKey
            .create({
              data: {
                key,
                method: req.method,
                path: req.baseUrl + req.path,
                requestHash,
                responseStatus: res.statusCode,
                responseBody: body as object,
                expiresAt: new Date(Date.now() + 24 * 3600 * 1000),
              },
            })
            .catch(() => {
              // Ignore concurrent idempotency race
            });
        }
        return originalJson(body);
      }) as typeof res.json;

      next();
    })
    .catch(next);
}

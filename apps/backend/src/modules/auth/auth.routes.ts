import { Router, Response } from 'express';
import { z } from 'zod';
import { env } from '../../config/env';
import { requireAuth } from '../../middleware/auth';
import { authRateLimiter } from '../../middleware/rateLimit';
import { validateRequest } from '../../middleware/validate';
import { authService } from './auth.service';

export const authRouter = Router();

function setAuthCookies(res: Response, accessToken: string, refreshToken: string) {
  const isProd = env.NODE_ENV === 'production';
  res.cookie('rs_access_token', accessToken, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isProd,
    maxAge: 15 * 60 * 1000,
    path: '/',
  });
  res.cookie('rs_refresh_token', refreshToken, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isProd,
    maxAge: 7 * 24 * 3600 * 1000,
    path: '/api/v1/auth',
  });
}

const registerSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8).max(128),
  firstName: z.string().min(1).max(80),
  lastName: z.string().min(1).max(80),
  phone: z.string().max(30).optional(),
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

const refreshSchema = z.object({
  refreshToken: z.string().min(10),
});

const forgotSchema = z.object({
  email: z.string().email(),
});

const resetSchema = z.object({
  token: z.string().min(10),
  newPassword: z.string().min(8).max(128),
});

authRouter.post('/register', authRateLimiter, validateRequest({ body: registerSchema }), async (req, res, next) => {
  try {
    const result = await authService.register({
      ...req.body,
      ipAddress: req.ip,
      requestId: req.requestId,
    });
    setAuthCookies(res, result.accessToken, result.refreshToken);
    res.status(201).json(result);
  } catch (err) {
    next(err);
  }
});

authRouter.post('/login', authRateLimiter, validateRequest({ body: loginSchema }), async (req, res, next) => {
  try {
    const result = await authService.login({
      ...req.body,
      ipAddress: req.ip,
      userAgent: req.header('user-agent'),
      requestId: req.requestId,
    });
    setAuthCookies(res, result.accessToken, result.refreshToken);
    res.status(200).json(result);
  } catch (err) {
    next(err);
  }
});

authRouter.post('/refresh', validateRequest({ body: refreshSchema }), async (req, res, next) => {
  try {
    const result = await authService.refresh(req.body.refreshToken, req.ip);
    setAuthCookies(res, result.accessToken, result.refreshToken);
    res.status(200).json(result);
  } catch (err) {
    next(err);
  }
});

authRouter.post('/logout', requireAuth, async (req, res, next) => {
  try {
    await authService.logout(req.user!.id, req.user!.sessionId, req.body?.refreshToken);
    res.clearCookie('rs_access_token', { path: '/' });
    res.clearCookie('rs_refresh_token', { path: '/api/v1/auth' });
    res.status(200).json({ message: 'Logged out successfully' });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/forgot-password', authRateLimiter, validateRequest({ body: forgotSchema }), async (req, res, next) => {
  try {
    const result = await authService.forgotPassword(req.body.email);
    res.status(200).json(result);
  } catch (err) {
    next(err);
  }
});

authRouter.post('/reset-password', authRateLimiter, validateRequest({ body: resetSchema }), async (req, res, next) => {
  try {
    const result = await authService.resetPassword(req.body.token, req.body.newPassword);
    res.status(200).json(result);
  } catch (err) {
    next(err);
  }
});

authRouter.get('/me', requireAuth, async (req, res, next) => {
  try {
    const me = await authService.getMe(req.user!.id);
    res.status(200).json(me);
  } catch (err) {
    next(err);
  }
});

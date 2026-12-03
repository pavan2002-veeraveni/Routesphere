import { RoleName } from '@routesphere/shared-types';

declare global {
  namespace Express {
    interface Request {
      requestId?: string;
      rawBody?: string;
      user?: {
        id: string;
        email: string;
        role: RoleName;
        driverId?: string | null;
        sessionId?: string;
      };
    }
  }
}

export {};

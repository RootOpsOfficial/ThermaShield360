import { Request, Response, NextFunction } from 'express';
import { supabase } from './supabase.js';
import {
  isAuthorizedApprover,
  hasAnyConfiguredApprovers,
  getProfile,
  ProfileRecord,
} from './authProfileService.js';

export type UserRole = ProfileRecord['role'];

export interface AuthenticatedUser {
  id: string;
  email: string;
}

export interface AuthenticatedRequest extends Request {
  user?: AuthenticatedUser;
  profile?: ProfileRecord;
}

/**
 * Express middleware that validates the Supabase access token from Authorization header.
 * Attaches the verified user ID and email to req.user.
 * Rejects requests with missing or invalid tokens with 401 Unauthorized.
 */
export async function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({
      error: 'Unauthorized: Missing or invalid Authorization header with Bearer token.',
    });
  }

  const token = authHeader.split(' ')[1]?.trim();
  if (!token) {
    return res.status(401).json({
      error: 'Unauthorized: Bearer token is empty.',
    });
  }

  try {
    const { data, error } = await supabase.auth.getUser(token);

    if (error || !data?.user) {
      return res.status(401).json({
        error: 'Unauthorized: Invalid or expired session token.',
      });
    }

    req.user = {
      id: data.user.id,
      email: (data.user.email || '').trim().toLowerCase(),
    };

    next();
  } catch (err: any) {
    console.error('[authMiddleware] Authentication error:', err?.message || err);
    return res.status(401).json({
      error: 'Unauthorized: Failed to authenticate user session.',
    });
  }
}

/**
 * Express middleware that ensures the authenticated user has verified approval authority.
 * Must be preceded by requireAuth.
 */
export async function requireApprover(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  if (!req.user || !req.user.id || !req.user.email) {
    return res.status(401).json({ error: 'Unauthorized: Session not verified.' });
  }

  try {
    const anyConfigured = await hasAnyConfiguredApprovers();
    if (!anyConfigured) {
      return res.status(403).json({
        error: 'No institutional approver is configured yet.',
        detail: 'Institutional approval is awaiting configuration of authorized official approver emails in institutional_approval_configs.',
      });
    }

    const hasAuthority = await isAuthorizedApprover(req.user.id, req.user.email);
    if (!hasAuthority) {
      return res.status(403).json({
        error: 'Forbidden: You do not possess institutional approval authority to view or review access applications.',
      });
    }

    next();
  } catch (err: any) {
    console.error('[authMiddleware] Approver check error:', err?.message || err);
    return res.status(500).json({ error: 'Failed to verify approver authorization.' });
  }
}

/**
 * Express middleware factory that ensures the authenticated user holds one of the
 * specified roles with approval_status === 'approved'. Must be preceded by requireAuth.
 */
export function requireApprovedRole(allowedRoles: UserRole[]) {
  const allowedSet = new Set<UserRole>(allowedRoles);
  return async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    if (!req.user || !req.user.id || !req.user.email) {
      return res.status(401).json({ error: 'Unauthorized: Session not verified.' });
    }

    try {
      const profile = await getProfile(req.user.id, req.user.email);
      if (!profile) {
        return res.status(403).json({
          error: 'Forbidden: User profile not found or not yet provisioned.',
        });
      }

      if (profile.approval_status !== 'approved') {
        return res.status(403).json({
          error: 'Forbidden: Account approval is required for this action.',
        });
      }

      if (!allowedSet.has(profile.role)) {
        return res.status(403).json({
          error: `Forbidden: Requires an approved role in [${allowedRoles.join(', ')}].`,
        });
      }

      req.profile = profile;
      next();
    } catch (err: any) {
      console.error('[authMiddleware] Role check error:', err?.message || err);
      return res.status(500).json({ error: 'Failed to verify role authorization.' });
    }
  };
}

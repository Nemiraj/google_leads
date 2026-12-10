import { NextRequest, NextResponse } from 'next/server';
import type { RowDataPacket } from 'mysql2/promise';
import { ensureDatabaseBootstrapped } from '@/lib/bootstrap';
import { queryOne } from '@/lib/db';
import {
  createUserSession,
  ensureUsernameLoginsMigrated,
  SESSION_COOKIE_NAME,
} from '@/lib/security/auth';
import { verifyPassword } from '@/lib/security/encryption';
import {
  ApiError,
  handleApiError,
  validateUsername,
} from '@/lib/security/validation';

interface UserLoginRow extends RowDataPacket {
  id: number;
  email: string;
  full_name: string;
  password_hash: string;
  role: string;
  is_active: number;
}

export const maxDuration = 60;

export async function POST(request: NextRequest) {
  try {
    await ensureDatabaseBootstrapped();
    await ensureUsernameLoginsMigrated();

    const body = (await request.json()) as {
      username?: string;
      email?: string;
      password?: string;
    };

    const rawIdentifier = body.username ?? body.email ?? null;
    const username = validateUsername(rawIdentifier);
    const password = typeof body.password === 'string' ? body.password : '';

    if (!username || !password) {
      throw new ApiError(
        400,
        'VALIDATION_ERROR',
        'Username and password are required.'
      );
    }

    const prefixLookup = username.includes('@')
      ? username.split('@')[0]
      : username;

    const user = await queryOne<UserLoginRow>(
      `SELECT id, email, full_name, password_hash, role, is_active
       FROM users
       WHERE LOWER(email) = ? OR LOWER(SUBSTRING_INDEX(email, '@', 1)) = ?
       ORDER BY (LOWER(email) = ?) DESC
       LIMIT 1`,
      [username, prefixLookup, username]
    );

    if (!user || !user.is_active) {
      throw new ApiError(
        401,
        'INVALID_CREDENTIALS',
        'Invalid username or password.'
      );
    }

    const valid = await verifyPassword(password, user.password_hash);
    if (!valid) {
      throw new ApiError(
        401,
        'INVALID_CREDENTIALS',
        'Invalid username or password.'
      );
    }

    const forwardedFor = request.headers.get('x-forwarded-for');
    const ipAddress = forwardedFor
      ? forwardedFor.split(',')[0].trim()
      : null;

    const { rawToken, expiresAt } = await createUserSession({
      userId: Number(user.id),
      ipAddress,
      userAgent: request.headers.get('user-agent'),
    });

    const response = NextResponse.json({
      success: true,
      user: {
        id: Number(user.id),
        email: user.email,
        fullName: user.full_name,
        role: user.role,
      },
    });

    response.cookies.set(SESSION_COOKIE_NAME, rawToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
      expires: expiresAt,
    });

    return response;
  } catch (error) {
    return handleApiError(error);
  }
}

import { NextResponse } from 'next/server';

export class ApiError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  public readonly details?: Record<string, unknown>;

  constructor(
    statusCode: number,
    code: string,
    message: string,
    details?: Record<string, unknown>
  ) {
    super(message);
    this.name = 'ApiError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

/**
 * Redacts any accidental bearer tokens, refresh tokens, or client secrets from error text
 * before logging or returning messages.
 */
export function redactSensitiveText(message: string): string {
  if (!message) return 'Unknown error';
  return message
    .replace(/Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi, 'Bearer [REDACTED]')
    .replace(/1\/\/[A-Za-z0-9\-_]+/g, '[REDACTED_REFRESH_TOKEN]')
    .replace(/ya29\.[A-Za-z0-9\-_]+/g, '[REDACTED_ACCESS_TOKEN]')
    .replace(/GOCSPX-[A-Za-z0-9\-_]+/g, '[REDACTED_CLIENT_SECRET]');
}

export function handleApiError(error: unknown): NextResponse {
  if (error instanceof ApiError) {
    return NextResponse.json(
      {
        success: false,
        error: {
          code: error.code,
          message: redactSensitiveText(error.message),
          ...(error.details ? { details: error.details } : {}),
        },
      },
      { status: error.statusCode }
    );
  }

  const safeMsg =
    error instanceof Error
      ? redactSensitiveText(error.message)
      : 'An unexpected server error occurred.';

  // Log redacted message server-side without dumping credential payloads
  console.error('[API Error]', safeMsg);

  // Surface known validation errors cleanly as 400
  if (
    safeMsg.includes('YYYY-MM-DD') ||
    safeMsg.includes('startDate') ||
    safeMsg.includes('Date range cannot exceed')
  ) {
    return NextResponse.json(
      {
        success: false,
        error: {
          code: 'VALIDATION_ERROR',
          message: safeMsg,
        },
      },
      { status: 400 }
    );
  }

  return NextResponse.json(
    {
      success: false,
      error: {
        code: 'INTERNAL_SERVER_ERROR',
        message: 'An unexpected error occurred while processing the request.',
      },
    },
    { status: 500 }
  );
}

export function parsePositiveInt(
  value: string | number | null | undefined,
  fieldName: string
): number {
  const num = Number(value);
  if (!Number.isInteger(num) || num <= 0) {
    throw new ApiError(
      400,
      'VALIDATION_ERROR',
      `Invalid ${fieldName}: expected a positive integer.`
    );
  }
  return num;
}

export function parseOptionalPositiveInt(
  value: string | null | undefined,
  fieldName: string
): number | undefined {
  if (value === null || value === undefined || value === '' || value === 'all') {
    return undefined;
  }
  return parsePositiveInt(value, fieldName);
}

export function sanitizeText(
  value: unknown,
  maxLength: number = 255
): string | null {
  if (value === null || value === undefined) return null;
  const trimmed = String(value).trim();
  if (!trimmed) return null;
  return trimmed.slice(0, maxLength);
}

export function validateEmailAddress(email: string | null): string | null {
  if (!email) return null;
  const normalized = email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized) || normalized.length > 191) {
    throw new ApiError(400, 'VALIDATION_ERROR', 'Invalid email address format.');
  }
  return normalized;
}

export function normalizePhoneNumber(phone: string | null): string | null {
  if (!phone) return null;
  const cleaned = phone.replace(/[^\d+]/g, '').trim();
  if (!cleaned) return null;
  if (cleaned.length < 6 || cleaned.length > 24) {
    throw new ApiError(
      400,
      'VALIDATION_ERROR',
      'Phone number must contain between 6 and 24 digits.'
    );
  }
  return cleaned;
}

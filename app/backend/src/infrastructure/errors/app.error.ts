import { HttpStatus } from '@nestjs/common';

/**
 * Base application error carrying a stable error code and HTTP status mapping.
 */
export class AppError extends Error {
  readonly code: string;
  readonly statusCode: number;
  readonly details?: unknown;

  constructor(
    message: string,
    code = 'INTERNAL_ERROR',
    statusCode = HttpStatus.INTERNAL_SERVER_ERROR,
    details?: unknown,
  ) {
    super(message);
    this.name = new.target.name;
    this.code = code;
    this.statusCode = statusCode;
    this.details = details;
  }
}

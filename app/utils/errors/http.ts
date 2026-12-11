import { AppError } from './base';

/**
 * What the browser sees when an upstream call fails on the server side. The
 * upstream's own text (resource paths, webhook names, Go errors) stays in the
 * logs and Sentry, under the same request ID.
 */
export const SERVER_ERROR_MESSAGE =
  'Something went wrong on our side. Try again, or share the request ID with the platform team.';

/**
 * A 5xx, or no response at all: the upstream's message is internal detail.
 * A 4xx message is written for the caller ("already exists", a validation
 * error) and is kept.
 */
export const isServerFailure = (status: number | undefined): boolean =>
  status === undefined || status >= 500;

export class HttpError extends AppError {
  constructor(
    message: string = 'An unexpected error occurred',
    status: number = 500,
    requestId?: string
  ) {
    super(message, status, 'HTTP_ERROR', requestId);
  }
}

export class BadRequestError extends AppError {
  constructor(message: string = 'Bad request', requestId?: string) {
    super(message, 400, 'BAD_REQUEST', requestId);
  }
}

export class NotFoundError extends AppError {
  constructor(message: string = 'Resource not found', requestId?: string) {
    super(message, 404, 'NOT_FOUND', requestId);
  }
}

export class ValidationError extends AppError {
  constructor(message: string = 'Validation failed', requestId?: string) {
    super(message, 422, 'VALIDATION_ERROR', requestId);
  }
}

export class ConflictError extends AppError {
  constructor(message: string = 'Resource conflict', requestId?: string) {
    super(message, 409, 'CONFLICT', requestId);
  }
}

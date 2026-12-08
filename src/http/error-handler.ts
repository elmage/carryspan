import { hasZodFastifySchemaValidationErrors } from 'fastify-type-provider-zod';

import {
  InvalidGoalError,
  InvalidProfileError,
  PathStepNotFoundError,
  PathVersionConflictError,
  PathVersionNotFoundError,
  SkillProfileNotFoundError,
  UnknownSkillError,
} from '../domain/errors.ts';
import type { App } from './app.ts';
import type { ErrorResponseBody } from './schemas/error.ts';

const BAD_REQUEST = 400;
const NOT_FOUND = 404;
const CONFLICT = 409;
const INTERNAL_SERVER_ERROR = 500;

interface ErrorResponse {
  readonly statusCode: number;
  readonly body: ErrorResponseBody;
}

// The one place a thrown error becomes a response. Routes throw typed errors and never build
// an error body themselves. Register it before the routes: a route keeps the handler that was
// set when it was added.
export function registerErrorHandler(app: App): void {
  // A request no route matched never reaches the error handler, and Fastify's own 404 body has
  // another shape. Without this, a client parsing errors with errorResponseSchema would fail.
  app.setNotFoundHandler((_request, reply) =>
    reply.status(NOT_FOUND).send({ code: 'not-found', message: 'Route not found' }),
  );
  app.setErrorHandler((error, request, reply) => {
    const { statusCode, body } = toErrorResponse(error);
    if (statusCode === INTERNAL_SERVER_ERROR) {
      // The client gets a generic message; the cause stays in the log.
      request.log.error({ err: error }, 'unhandled error');
    }
    return reply.status(statusCode).send(body);
  });
}

// Profile and goal get separate codes, so a client knows which input to fix. All of them carry
// issues, and a new one is a new row here.
const REPEATED_SKILL_ERRORS = [
  { errorClass: InvalidProfileError, code: 'invalid-profile' },
  { errorClass: InvalidGoalError, code: 'invalid-goal' },
] as const;

// The typed errors that mean "that does not exist", each with the code a client branches on. A new
// one is a new row here, not another branch below.
const NOT_FOUND_ERRORS = [
  { errorClass: SkillProfileNotFoundError, code: 'skill-profile-not-found' },
  { errorClass: PathVersionNotFoundError, code: 'path-version-not-found' },
  { errorClass: PathStepNotFoundError, code: 'path-step-not-found' },
] as const;

function toErrorResponse(error: unknown): ErrorResponse {
  if (hasZodFastifySchemaValidationErrors(error)) {
    // The context says which part of the request failed: body, params, querystring or headers.
    const context = error.validationContext ?? 'request';
    return {
      statusCode: BAD_REQUEST,
      body: {
        code: 'invalid-request',
        message: 'The request does not match the expected shape',
        issues: error.validation.map(
          ({ instancePath, message }) => `${context}${instancePath}: ${message ?? 'is invalid'}`,
        ),
      },
    };
  }
  if (error instanceof UnknownSkillError) {
    return { statusCode: BAD_REQUEST, body: { code: 'unknown-skill', message: error.message } };
  }
  for (const { errorClass, code } of REPEATED_SKILL_ERRORS) {
    if (error instanceof errorClass) {
      return {
        statusCode: BAD_REQUEST,
        body: { code, message: error.message, issues: [...error.issues] },
      };
    }
  }
  for (const { errorClass, code } of NOT_FOUND_ERRORS) {
    if (error instanceof errorClass) {
      return { statusCode: NOT_FOUND, body: { code, message: error.message } };
    }
  }
  if (error instanceof PathVersionConflictError) {
    return {
      statusCode: CONFLICT,
      body: { code: 'path-version-conflict', message: error.message },
    };
  }
  if (isClientError(error)) {
    // Fastify raised this itself (malformed JSON, a body that is too large, an unsupported media
    // type): its status and message are already meant for the client. bad-request is the label
    // for every such 4xx, so clients branch on the status, not on a code per cause.
    return { statusCode: error.statusCode, body: { code: 'bad-request', message: error.message } };
  }
  return {
    statusCode: INTERNAL_SERVER_ERROR,
    body: { code: 'internal-error', message: 'Internal server error' },
  };
}

interface ClientError extends Error {
  readonly statusCode: number;
}

function isClientError(error: unknown): error is ClientError {
  return (
    error instanceof Error &&
    'statusCode' in error &&
    typeof error.statusCode === 'number' &&
    error.statusCode >= BAD_REQUEST &&
    error.statusCode < INTERNAL_SERVER_ERROR
  );
}

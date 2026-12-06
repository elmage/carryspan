export type HealthCheckFailureReason = 'unreachable' | 'bad-status' | 'bad-body';

export class HealthCheckError extends Error {
  readonly reason: HealthCheckFailureReason;

  constructor(reason: HealthCheckFailureReason, message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'HealthCheckError';
    this.reason = reason;
  }
}

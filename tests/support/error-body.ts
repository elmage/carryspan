// The body of every error response (src/http/schemas/error.ts), as a route test reads it.
export interface ErrorBody {
  readonly code: string;
  readonly message: string;
  readonly issues?: readonly string[];
}

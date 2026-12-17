export type HttpError = Error & { status: number };

/** Builds an intentional error carrying an HTTP status for the shared handler. */
export function httpError(status: number, message: string): HttpError {
  return Object.assign(new Error(message), { status });
}

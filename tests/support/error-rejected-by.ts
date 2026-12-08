// The async twin of errorThrownBy: waits for the promise and hands back what it rejected with.
// Use it instead of expect(promise).rejects when the promise resolves with a Fastify app. An app
// is thenable, and the message of a failed rejects assertion tries to print the app and trips.
export async function errorRejectedBy(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error: unknown) {
    return error;
  }
  throw new Error('expected the promise to reject');
}

// Runs the call once and hands back what it threw, so the class, the issues and the cause are
// asserted on one error instead of calling the code again for each assertion.
export function errorThrownBy(run: () => unknown): unknown {
  try {
    run();
  } catch (error: unknown) {
    return error;
  }
  throw new Error('expected the call to throw');
}

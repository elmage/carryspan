import { createServer } from 'node:net';

// Whether this environment lets a process bind a local TCP port. A locked-down sandbox refuses
// with EPERM, and a test that needs a real socket should skip there instead of failing. Any
// other error is a real problem and rejects, so a test never skips for the wrong reason.
export function canBindLocalPort(): Promise<boolean> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once('error', (error: NodeJS.ErrnoException) => {
      if (error.code === 'EPERM' || error.code === 'EACCES') {
        resolve(false);
        return;
      }
      reject(error);
    });
    server.listen(0, '127.0.0.1', () => {
      server.close(() => {
        resolve(true);
      });
    });
  });
}

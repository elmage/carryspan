import type { AgentLog } from '../../src/agent/map-goal.ts';

export interface LoggedLine {
  readonly level: 'info' | 'warn';
  readonly fields: object;
  readonly message: string;
}

// An AgentLog that keeps every line, so a test can assert on the one line a call must write.
export function createRecordingLog(): AgentLog & { readonly lines: readonly LoggedLine[] } {
  const lines: LoggedLine[] = [];
  return {
    lines,
    info: (fields, message) => lines.push({ level: 'info', fields, message }),
    warn: (fields, message) => lines.push({ level: 'warn', fields, message }),
  };
}

// A logger stream for Fastify that parses every JSON line it is given. The array keeps filling while
// the app runs, so a test reads it after the step under test.
export function createLineCapture(): {
  readonly stream: { write(chunk: string): void };
  readonly lines: readonly unknown[];
} {
  const lines: unknown[] = [];
  return {
    lines,
    stream: {
      write: (chunk) => {
        lines.push(JSON.parse(chunk));
      },
    },
  };
}

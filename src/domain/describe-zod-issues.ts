import type { ZodError } from 'zod';

// Names the exact field ("skills[0].parent_id: ..."), so a bad data file can be fixed from
// the start-up message alone. `rootName` stands for the whole value, such as "skills".
export function describeZodIssues(rootName: string, error: ZodError): readonly string[] {
  return error.issues.map(
    (issue) => `${rootName}${issue.path.map(formatPathSegment).join('')}: ${issue.message}`,
  );
}

function formatPathSegment(segment: PropertyKey): string {
  return typeof segment === 'number' ? `[${String(segment)}]` : `.${String(segment)}`;
}

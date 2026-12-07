import { z } from 'zod';

// Digits only, no leading zero. Number() alone also reads 1e3, 0x10, 007 and " 5" as ids, which
// would give one resource several URLs.
const POSITIVE_WHOLE_NUMBER = /^[1-9]\d*$/;

// A path parameter that is a positive whole number: a profile id, a version number or a skill id.
// Imports only Zod, like the other schema files, so the UI can build the same URLs (D9).
export const wholeNumberParamSchema = z
  .string()
  .regex(POSITIVE_WHOLE_NUMBER, 'must be a positive whole number written in digits')
  .transform((digits) => Number(digits))
  // A long run of digits passes the pattern but is not a safe integer; int() refuses it.
  .pipe(z.int().positive());

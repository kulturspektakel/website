import {getIn, setIn, type FormikErrors} from 'formik';
import type {z} from 'zod';

// Replaces `zod-formik-adapter`, a CJS package whose `require('zod/v4')` pulled
// all of zod, every locale included, into the client bundle. Same names and
// behaviour, so call sites only change their import.

/**
 * Per-parse error map: an empty required field gets a German message instead
 * of zod's English "Invalid input: expected string, received undefined".
 * Messages set on the schema itself take precedence over this.
 */
const parseParams: z.core.ParseContext<z.core.$ZodIssue> = {
  error: (issue) =>
    issue.input === undefined ||
    issue.input === null ||
    (issue.code === 'too_small' && issue.input === '')
      ? 'Pflichtfeld'
      : undefined,
};

/**
 * For Formik's `validationSchema` prop. Formik runs the values through
 * `prepareDataForValidation` first (empty strings become `undefined`) and reads
 * the thrown error's `inner` issues, keeping the first message per field.
 */
export function toFormikValidationSchema<T>(schema: z.ZodType<T>) {
  return {
    async validate(values: unknown) {
      const result = await schema.safeParseAsync(values, parseParams);
      if (!result.success) {
        throw Object.assign(new Error(result.error.message), {
          name: 'ValidationError',
          inner: result.error.issues.map((issue) => ({
            message: issue.message,
            path: issue.path.join('.'),
          })),
        });
      }
    },
  };
}

/**
 * For Formik's `validate` prop: the first message per field, issues without a
 * path under the `""` key.
 */
export function toFormikValidate<T>(schema: z.ZodType<T>) {
  return async (values: unknown): Promise<FormikErrors<T> | undefined> => {
    const result = await schema.safeParseAsync(values, parseParams);
    if (result.success) {
      return undefined;
    }
    let errors: Record<string, unknown> = {};
    for (const issue of result.error.issues) {
      const path = issue.path.map(String).join('.');
      if (!path) {
        errors[''] ??= issue.message;
      } else if (getIn(errors, path) === undefined) {
        errors = setIn(errors, path, issue.message);
      }
    }
    return errors as FormikErrors<T>;
  };
}

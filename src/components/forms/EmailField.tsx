import {Button, Input} from '@chakra-ui/react';
import {useField} from 'formik';
import * as React from 'react';
import {ConnectedField} from './ConnectedField';
import {Alert} from '../chakra-snippets/alert';
import {suggestEmail} from '../../utils/emailSuggestion';

/**
 * A warning that was visible for less than this when the form was submitted
 * counts as unseen. Tapping the submit button straight from the email field
 * blurs it a few milliseconds before the submit, so the warning only just
 * appeared.
 */
const MIN_VISIBLE_MS = 500;

/**
 * Email input that warns about a likely typo in the domain and offers the fix
 * ("Meintest du max@gmail.com?"). The warning appears on blur. If it couldn't
 * have been seen yet, the first submit is held back so it can be; submitting
 * again goes through. One click applies the fix, typing dismisses it.
 */
export function EmailField({
  name,
  label,
  required,
}: {
  name: string;
  label: React.ReactNode;
  required?: boolean;
}) {
  const [field, , {setValue}] = useField<string | undefined>(name);
  const inputRef = React.useRef<HTMLInputElement>(null);
  const alertRef = React.useRef<HTMLDivElement>(null);
  // Which suggestion is on screen, and since when.
  const [shown, setShown] = React.useState<{
    suggestion: string;
    at: number;
  } | null>(null);

  // Keeps the original timestamp while the same suggestion stays up.
  const show = (next: string | null) =>
    setShown((prev) =>
      prev?.suggestion === next
        ? prev
        : next
          ? {suggestion: next, at: Date.now()}
          : null,
    );

  // A native listener on the form runs before React's onSubmit (which is
  // dispatched from the root), so stopping the event here keeps Formik from
  // validating or moving on to the next step.
  React.useEffect(() => {
    const form = inputRef.current?.form;
    if (!form) {
      return;
    }
    const onSubmit = (e: SubmitEvent) => {
      const next = suggestEmail(inputRef.current?.value ?? '');
      if (
        !next ||
        (shown?.suggestion === next && Date.now() - shown.at >= MIN_VISIBLE_MS)
      ) {
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      show(next);
      requestAnimationFrame(() =>
        alertRef.current?.scrollIntoView({block: 'center', behavior: 'smooth'}),
      );
    };
    form.addEventListener('submit', onSubmit);
    return () => form.removeEventListener('submit', onSubmit);
  }, [shown]);

  return (
    <ConnectedField name={name} label={label} required={required}>
      <Input
        name={field.name}
        ref={inputRef}
        value={field.value ?? ''}
        type="email"
        autoComplete="email"
        onChange={(e) => {
          field.onChange(e);
          show(null);
        }}
        onBlur={(e) => {
          field.onBlur(e);
          show(suggestEmail(e.target.value));
        }}
      />
      {shown && (
        <Alert
          ref={alertRef}
          status="warning"
          variant="surface"
          mt="2"
          alignItems="center"
          role="alert"
          title={
            <>
              Meintest du <strong>{shown.suggestion}</strong>?
            </>
          }
          endElement={
            <Button
              type="button"
              size="xs"
              colorPalette="orange"
              onClick={() => {
                setValue(shown.suggestion);
                show(null);
              }}
            >
              Korrigieren
            </Button>
          }
        />
      )}
    </ConnectedField>
  );
}

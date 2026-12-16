import {useCallback, useEffect, useRef} from 'react';
import {
  Box,
  Button,
  CheckboxGroup,
  Fieldset,
  Heading,
  HStack,
  Stack,
  Text,
  Textarea,
} from '@chakra-ui/react';
import {
  Formik,
  Form,
  Field as FormikField,
  useField,
  useFormikContext,
} from 'formik';
import {toFormikValidate} from '../../utils/formikZod';
import {useMutation} from '@tanstack/react-query';
import {LuCircleCheck} from 'react-icons/lu';
import {Alert} from '../chakra-snippets/alert';
import {Checkbox} from '../chakra-snippets/checkbox';
import {ConnectedField} from '../forms/ConnectedField';
import {requestRental} from '../../server/requestRental';
import {
  ITEM_OPTIONS,
  rentalRequestSchema,
  USAGE_OPTIONS,
  type RentalItem,
  type DayRange,
  type RentalRequest,
  type RentalUsage,
} from '../../utils/verleih';
import {AvailabilityCalendar} from './AvailabilityCalendar';

// `validate` rather than `validationSchema`: the latter turns empty inputs into
// `undefined` before zod sees them, so every rule would need its message twice.
const validateRequest = toFormikValidate(rentalRequestSchema);
// The adapter types its input as a finished request; checking whether the
// form's values are one yet is exactly what it's for.
const validate = (values: FormValues) =>
  validateRequest(values as unknown as RentalRequest);

// `range` and `usage` stay empty until picked.
type FormValues = Omit<RentalRequest, 'range' | 'usage'> & {
  range: DayRange | null;
  usage: RentalUsage | '';
};

/**
 * The request section: the availability calendar, whose picked range is a
 * required field of the form, followed by the contact fields.
 */
export function RequestForm({
  initialItems,
  today,
  bookedDays,
  months,
}: {
  /** Pre-selected, from the page's `?items=` search param. */
  initialItems: Array<RentalItem>;
  today: string;
  bookedDays: Array<string>;
  months: number;
}) {
  const {mutateAsync, isSuccess, isError} = useMutation({
    mutationFn: (data: RentalRequest) => requestRental({data}),
  });

  if (isSuccess) {
    return <Sent />;
  }

  return (
    <Stack gap="4" as="section" aria-labelledby="spuelmobil-request">
      {/* The page's title: the form is the whole /verleih/anfrage page. */}
      <Heading as="h1" size="3xl" id="spuelmobil-request">
        Verleih anfragen
      </Heading>
      <Formik<FormValues>
        initialValues={{
          items: initialItems,
          range: null,
          name: '',
          email: '',
          usage: '',
          message: '',
        }}
        validate={validate}
        validateOnChange={false}
        validateOnBlur={false}
        // Returning the request keeps Formik's `isSubmitting` set until it
        // settles, so the button is disabled from the first click on —
        // through validation, which runs before the request starts — and a
        // quick second click can't send the form twice. A failure shows as
        // `isError`; catching it keeps Formik from logging it as unhandled.
        onSubmit={(values) =>
          mutateAsync(rentalRequestSchema.parse(values)).catch(() => {})
        }
      >
        {({isSubmitting}) => (
          // Formik validates (including the calendar range), not the browser.
          <Form noValidate>
            <Stack gap="4" align="stretch">
              <ItemsField />
              <RangeField
                today={today}
                bookedDays={bookedDays}
                months={months}
              />
              <ConnectedField
                name="name"
                label="Name"
                required
                autoComplete="name"
              />
              <ConnectedField
                name="email"
                label="E-Mail"
                required
                type="email"
                autoComplete="email"
              />
              <ConnectedField
                name="usage"
                label="Nutzung"
                required
                options={[...USAGE_OPTIONS]}
              />
              <ConnectedField name="message" label="Nachricht" required>
                <FormikField name="message" as={Textarea} rows={4} />
              </ConnectedField>
              {isError && (
                <Alert
                  status="error"
                  title="Anfrage konnte nicht gesendet werden"
                >
                  Bitte versuche es noch einmal oder schreib uns an
                  lager@kulturspektakel.de.
                </Alert>
              )}
              <Button
                type="submit"
                loading={isSubmitting}
                alignSelf={{base: 'stretch', sm: 'flex-end'}}
              >
                Anfrage senden
              </Button>
            </Stack>
          </Form>
        )}
      </Formik>
    </Stack>
  );
}

/** What's asked for — at least one. Ticking the Spülmobil blocks its booked days. */
function ItemsField() {
  const [{value}, {error, touched}, {setValue, setError}] =
    useField<Array<RentalItem>>('items');
  return (
    <Fieldset.Root invalid={Boolean(touched && error)}>
      <Fieldset.Legend textStyle="sm" fontWeight="medium">
        Was möchtest du ausleihen?{' '}
        <Text as="span" color="fg.error" aria-hidden>
          *
        </Text>
      </Fieldset.Legend>
      <CheckboxGroup
        name="items"
        value={value}
        onValueChange={(next) => {
          setValue(next as Array<RentalItem>, false);
          // Like the range: a pick clears the error right away.
          if (next.length) {
            setError(undefined);
          }
        }}
      >
        <HStack gap="6" wrap="wrap">
          {ITEM_OPTIONS.map(({value, label}) => (
            <Checkbox key={value} value={value}>
              {label}
            </Checkbox>
          ))}
        </HStack>
      </CheckboxGroup>
      <Fieldset.ErrorText>{error}</Fieldset.ErrorText>
    </Fieldset.Root>
  );
}

/**
 * The calendar as the form's `range` field. Its own component so the callback
 * can be stable (from Formik's stable setters): the memoized calendar then
 * skips the re-renders the form does on every keystroke.
 */
function RangeField({
  today,
  bookedDays,
  months,
}: {
  today: string;
  bookedDays: Array<string>;
  months: number;
}) {
  const {values, setFieldValue, setFieldError} = useFormikContext<FormValues>();
  const [, {error, touched}] = useField('range');
  const onSelectionChange = useCallback(
    (range: DayRange | null) => {
      setFieldValue('range', range, false);
      // Picking a range clears the "pick a range" error right away rather
      // than on the next submit.
      if (range) {
        setFieldError('range', undefined);
      }
    },
    [setFieldValue, setFieldError],
  );
  return (
    // Extra room below, so the selection summary groups with the calendar
    // rather than with the Name field.
    <Stack gap="1.5" mb="2">
      <AvailabilityCalendar
        today={today}
        bookedDays={bookedDays}
        months={months}
        // The calendar only knows the Spülmobil's bookings.
        blockBooked={values.items.includes('spuelmobil')}
        onSelectionChange={onSelectionChange}
      />
      {touched && error && (
        <Text textStyle="xs" fontWeight="medium" color="fg.error">
          {error}
        </Text>
      )}
    </Stack>
  );
}

// Replaces the whole section once sent. Takes focus, since the submit button
// it replaces had it — otherwise focus would fall back to the page start.
function Sent() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.focus();
  }, []);
  return (
    <Stack
      ref={ref}
      tabIndex={-1}
      role="status"
      align="center"
      textAlign="center"
      gap="3"
      py="12"
      outline="none"
    >
      <Box color="brand.900" fontSize="5xl" aria-hidden>
        <LuCircleCheck />
      </Box>
      <Text as="h2" fontSize="xl" fontWeight="bold">
        Anfrage gesendet
      </Text>
      <Text color="fg.muted" maxW="sm">
        Danke! Wir melden uns so schnell wie möglich per E-Mail bei dir.
      </Text>
    </Stack>
  );
}

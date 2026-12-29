import {
  VStack,
  HStack,
  Spacer,
  AlertDescription,
  AlertTitle,
  Box,
  Code,
  Heading,
  Button,
} from '@chakra-ui/react';
import {Formik, Form, useFormikContext} from 'formik';
import Step1, {
  djSchema as step1DjSchema,
  bandSchema as step1BandSchema,
} from '../components/booking/Step1';
import Step2, {
  djSchema as step2DjSchema,
  bandSchema as step2BandSchema,
} from '../components/booking/Step2';
import Step3, {
  schema as step3Schema,
  djSchema as step3DjSchema,
  bandSchema as step3BandSchema,
} from '../components/booking/Step3';
import {createElement, useEffect} from 'react';

import ReloadWarning from '../components/ReloadWarning';
import Steps from '../components/Steps';
import {parseStep, useFormStep} from '../components/useFormStep';
import {FaTriangleExclamation} from 'react-icons/fa6';
import {Alert} from '../components/chakra-snippets/alert';
import {
  createFileRoute,
  notFound,
  useLoaderData,
  useNavigate,
} from '@tanstack/react-router';
import useIsDJ from '../components/booking/useIsDJ';
import {useMutation} from '@tanstack/react-query';
import {createServerFn} from '@tanstack/react-start';
import {db} from '../server/db.server';
import {bandApplication} from '../server/db/schema';
import {enqueueGcpTask} from '../server/enqueueGcpTask.server';
import z from 'zod';
import {toFormikValidationSchema} from '../utils/formikZod';
import {GenreCategory, HeardAboutBookingFrom} from '../utils/enums';

// Server schema validates step3 + eventId and transforms spotifyArtist
const serverSchema = z
  .object({
    eventId: z.string(),
  })
  .and(step3Schema)
  // Same rule as the field-level check in Step1, which only runs in the
  // browser. It can't live in the step schemas: they are extended per step,
  // and zod doesn't allow extending a refined object.
  .refine(
    (data) =>
      !('numberOfMaleArtists' in data) ||
      data.numberOfMaleArtists + data.numberOfNonMaleArtists >= 1,
    {message: 'Mindestens 1 Person', path: ['numberOfNonMaleArtists']},
  )
  .transform(({spotifyArtist, ...data}) => {
    const shared = {
      ...data,
      spotifyArtist: spotifyArtist ? spotifyArtist.id : null,
    };
    if (!('numberOfMaleArtists' in shared)) {
      return shared;
    }
    // The form asks for male and non-male counts; only the total and the
    // non-male count are stored.
    const {numberOfMaleArtists, ...rest} = shared;
    return {
      ...rest,
      numberOfArtists: numberOfMaleArtists + rest.numberOfNonMaleArtists,
    };
  });

export type ServerSchemaInput = z.input<typeof serverSchema>;

const createBandApplication = createServerFn()
  .validator(serverSchema)
  .handler(async ({data}) => {
    const [application] = await db
      .insert(bandApplication)
      .values(data)
      .returning({id: bandApplication.id});
    await enqueueGcpTask('create-band-application', application);
  });

export function parseBookingParams(params: {applicationType: string}) {
  switch (params.applicationType) {
    case 'band':
      return {applicationType: 'band' as const};
    case 'dj':
      return {applicationType: 'dj' as const};
    default:
      throw notFound();
  }
}

export const Route = createFileRoute('/_main/booking_/$applicationType')({
  component: BookingForm,
  validateSearch: (
    search,
  ): {utm_source?: HeardAboutBookingFrom; step?: number} => ({
    utm_source: parseUtmSource(search.utm_source),
    step: parseStep(search.step),
  }),
  parseParams: parseBookingParams,
});

// Links use the short `fb`/`ig`. The parsed value is written back to the URL
// when changing steps, so the enum values have to parse as well.
function parseUtmSource(value: unknown) {
  switch (value) {
    case 'fb':
    case HeardAboutBookingFrom.Facebook:
      return HeardAboutBookingFrom.Facebook;
    case 'ig':
    case HeardAboutBookingFrom.Instagram:
      return HeardAboutBookingFrom.Instagram;
  }
}

// Formik only marks fields present in `values` as touched on submit, so a
// required field that was never edited would fail validation without showing
// its error. Touch every errored field and scroll the first one into view.
function RevealErrorsOnSubmit() {
  const {submitCount, isSubmitting, errors, touched, setTouched} =
    useFormikContext();

  useEffect(() => {
    const errorKeys = Object.keys(errors);
    if (submitCount === 0 || isSubmitting || errorKeys.length === 0) {
      return;
    }
    setTouched(
      {...touched, ...Object.fromEntries(errorKeys.map((k) => [k, true]))},
      false,
    );
    requestAnimationFrame(() => {
      const field = document.querySelector<HTMLElement>('form [data-invalid]');
      field?.scrollIntoView({block: 'center', behavior: 'smooth'});
      field?.querySelector<HTMLElement>('input, select, textarea')?.focus({
        preventScroll: true,
      });
    });
    // Only react to a finished submit attempt, not to every errors/touched change.
  }, [submitCount, isSubmitting]);

  return null;
}

const STEPS = [Step1, Step2, Step3] as const;
// Validate against the branch for the application type rather than the
// discriminated union: with genreCategory still unset, the union fails on the
// discriminator alone (zod's English message) and checks no other field.
const STEP_SCHEMAS = [
  {dj: step1DjSchema, band: step1BandSchema},
  {dj: step2DjSchema, band: step2BandSchema},
  {dj: step3DjSchema, band: step3BandSchema},
] as const;

function BookingForm() {
  const search = Route.useSearch();
  const routeNavigate = Route.useNavigate();
  const {
    step: currentStep,
    goToStep,
    goBack,
  } = useFormStep(
    Math.min(search.step ?? 0, STEPS.length - 1),
    (step, options) =>
      routeNavigate({
        search: (prev) => ({...prev, step: step || undefined}),
        ...options,
      }),
  );
  const {applicationType} = Route.useParams();
  const isDJ = useIsDJ();
  const {event} = useLoaderData({from: '/_main'});
  const {isPending, isSuccess, mutate, error, isError} = useMutation<
    void,
    Error,
    ServerSchemaInput
  >({
    onSuccess: () =>
      navigate({
        to: '/booking/$applicationType/danke',
        params: {
          applicationType,
        },
      }),
    mutationFn: (data) => createBandApplication({data}),
  });
  const isLastStep = currentStep === STEPS.length - 1;
  const navigate = useNavigate();

  return (
    <VStack gap="5">
      <Heading size="3xl" mt="2">
        {isDJ ? 'DJ Bewerbung' : 'Bandbewerbung'}
      </Heading>

      <Steps
        mt="5"
        mb="5"
        currentStep={currentStep}
        display={['none', 'flex']}
        steps={['Infos', 'Musik', 'Kontakt']}
      />

      <Formik<Partial<z.infer<typeof step3Schema>>>
        initialValues={{
          heardAboutBookingFrom: search.utm_source,
          genreCategory: isDJ ? GenreCategory.DJ : undefined,
        }}
        onSubmit={async (values) => {
          if (isLastStep) {
            mutate({
              ...values,
              eventId: event.id,
            } as ServerSchemaInput);
          } else {
            goToStep(currentStep + 1);
          }
        }}
        validationSchema={toFormikValidationSchema<unknown>(
          STEP_SCHEMAS[currentStep][isDJ ? 'dj' : 'band'],
        )}
        validateOnChange={false}
        validateOnBlur={false}
      >
        {({dirty, errors}) => (
          <>
            {/* noValidate: native validation blocks submit before Formik runs,
                and in-app browsers (Facebook/Instagram) show no bubble, so
                "Weiter" silently did nothing. */}
            <Form style={{width: '100%'}} noValidate>
              <RevealErrorsOnSubmit />
              <VStack gap="4">{createElement(STEPS[currentStep])}</VStack>
              <HStack w="100%" mt="4">
                {currentStep > 0 && (
                  <Button
                    disabled={isPending || isSuccess}
                    onClick={goBack}
                    variant="subtle"
                  >
                    Zurück
                  </Button>
                )}
                <Spacer />
                <Button type="submit" loading={isPending || isSuccess}>
                  {isLastStep ? 'Absenden' : 'Weiter'}
                </Button>
              </HStack>
              <ReloadWarning dirty={dirty && !(isPending || isSuccess)} />
            </Form>
            {(Object.keys(errors).length > 0 || isError) && isLastStep && (
              <Alert status="error" borderRadius="md">
                <FaTriangleExclamation />
                <Box flex="1">
                  <AlertTitle mr={2}>
                    Die Bewerbung konnte nicht abgeschickt werden.
                  </AlertTitle>
                  <AlertDescription>
                    <p>
                      Bitte versuche es nochmals, falls es immer noch nicht
                      klappt, schreibe bitte eine Mail an{' '}
                      <strong>
                        {isDJ ? 'info' : 'booking'}
                        @kulturspektakel.de
                      </strong>
                      .
                    </p>
                    {error && (
                      <Code borderRadius="md">
                        {error.name}: {error.message}
                      </Code>
                    )}
                    {errors && (
                      <Code borderRadius="md">{JSON.stringify(errors)}</Code>
                    )}
                  </AlertDescription>
                </Box>
              </Alert>
            )}
          </>
        )}
      </Formik>
    </VStack>
  );
}

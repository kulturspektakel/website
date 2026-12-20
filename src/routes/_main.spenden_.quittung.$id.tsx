import {
  createFileRoute,
  notFound,
  useNavigate,
  redirect,
} from '@tanstack/react-router';
import {seo} from '../utils/seo';
import {createServerFn} from '@tanstack/react-start';
import {and, eq, isNull} from 'drizzle-orm';
import {db} from '../server/db.server';
import {donation} from '../server/db/schema';
import {Heading, Text, VStack, Button, Flex} from '@chakra-ui/react';
import {useMemo} from 'react';
import DateString from '../components/DateString';
import {useMutation} from '@tanstack/react-query';
import z from 'zod';
import {FormikProvider, useFormik} from 'formik';
import {toFormikValidationSchema} from '../utils/formikZod';
import {ConnectedField} from '../components/forms/ConnectedField';

const FormSchema = z.object({
  quittungStreet: z.string().min(1),
  quittungCity: z.string().min(1),
  quittungName: z.string().min(1),
});

const FormSchemaWithId = z.object({
  quittungStreet: z.string().min(1),
  quittungCity: z.string().min(1),
  quittungName: z.string().min(1),
  id: z.uuid(),
});

const select = {
  id: true,
  name: true,
  quittungName: true,
  quittungStreet: true,
  quittungCity: true,
  amount: true,
  createdAt: true,
  source: true,
  spendenQuittungAt: true,
} as const;

const loader = createServerFn()
  .validator((id: string) => id)
  .handler(async ({data: id}) => {
    // Bad links (bots requesting `$id`, `undefined`, …) are a 404, not a
    // failed uuid query.
    if (!z.uuid().safeParse(id).success) {
      throw notFound();
    }
    const data = await db.query.donation.findFirst({
      columns: select,
      where: eq(donation.id, id),
    });
    if (!data) {
      throw notFound();
    }

    if (data.spendenQuittungAt) {
      throw redirect({
        to: '/api/spenden/quittung/$id',
        params: {id: data.id},
      });
    }

    return data;
  });

const setData = createServerFn({method: 'POST'})
  .validator(FormSchemaWithId)
  .handler(async ({data: {id, ...data}}) => {
    // Only once: a receipt that was already issued isn't rewritten.
    const [updated] = await db
      .update(donation)
      .set({...data, spendenQuittungAt: new Date()})
      .where(and(eq(donation.id, id), isNull(donation.spendenQuittungAt)))
      .returning({
        id: donation.id,
        name: donation.name,
        quittungName: donation.quittungName,
        quittungStreet: donation.quittungStreet,
        quittungCity: donation.quittungCity,
        amount: donation.amount,
        createdAt: donation.createdAt,
        source: donation.source,
        spendenQuittungAt: donation.spendenQuittungAt,
      });
    if (!updated) {
      throw new Error(`No open receipt for donation ${id}`);
    }
    return updated;
  });

export const Route = createFileRoute('/_main/spenden_/quittung/$id')({
  loaderDeps: ({search}) => ({search}),
  loader: async ({params}) => await loader({data: params.id}),
  head: () =>
    seo({
      title: 'Spendenquittung',
    }),
  component: RouteComponent,
});

function RouteComponent() {
  const initialData = Route.useLoaderData();
  const navigate = useNavigate();

  // Browsers with a PDF viewer get navigated to the PDF. That render is slow
  // (cold start), so the spinner stays on until the page is replaced. Browsers
  // without one (e.g. Chrome on Android) would download it on navigation and
  // the spinner would never stop, so there we fetch the PDF and trigger the
  // download ourselves, and stop the spinner once it starts. In both cases a
  // second submit is prevented: it would fail because the receipt is already
  // issued.
  const {data, isPending, isSuccess, mutate} = useMutation<
    'navigate' | 'download',
    Error,
    z.infer<typeof FormSchema> & {id: string}
  >({
    mutationFn: async (data) => {
      await setData({data});
      if (navigator.pdfViewerEnabled !== false) {
        return 'navigate';
      }
      const res = await fetch(`/api/spenden/quittung/${data.id}`);
      if (!res.ok) {
        throw new Error(`Failed to load receipt (${res.status})`);
      }
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement('a');
      a.href = url;
      a.download = 'Spendenquittung.pdf';
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      return 'download';
    },
    onSuccess: (mode) => {
      if (mode === 'navigate') {
        navigate({
          to: '/api/spenden/quittung/$id',
          params: {id: initialData.id},
          reloadDocument: true,
        });
      }
    },
  });

  const formik = useFormik<z.infer<typeof FormSchema>>({
    initialValues: {
      quittungName: initialData.quittungName ?? initialData.name ?? '',
      quittungStreet: initialData.quittungStreet ?? '',
      quittungCity: initialData.quittungCity ?? '',
    },
    validationSchema: toFormikValidationSchema(FormSchema),
    onSubmit: (values) =>
      mutate({
        id: initialData.id,
        ...values,
      }),
  });

  const currency = useMemo(() => {
    return new Intl.NumberFormat('de-DE', {
      style: 'currency',
      currency: 'EUR',
    });
  }, []);

  return (
    <VStack align="stretch" gap="3">
      <Heading size="3xl">Spendenquittung</Heading>

      <Text>
        Vielen Dank für deine Spende vom{' '}
        <strong>
          <DateString date={initialData.createdAt} />
        </strong>{' '}
        über <strong>{currency.format(initialData.amount / 100)}</strong>. Für
        deine Spendenquittung brauchen wir noch deinen vollständigen Namen und
        Anschrift.
      </Text>

      <FormikProvider value={formik}>
        <VStack gap="3" asChild>
          <form onSubmit={formik.handleSubmit}>
            <ConnectedField
              name="quittungName"
              autoComplete="name"
              label="Vor- und Nachname"
              required
            />

            <ConnectedField
              name="quittungStreet"
              autoComplete="address-line1"
              label="Straße und Hausnummer"
              required
            />

            <ConnectedField
              name="quittungCity"
              autoComplete="address-level2"
              label="PLZ und Ort"
              required
            />

            <Flex mt="2" justifyContent="flex-end">
              <Button
                type="submit"
                loading={isPending || data === 'navigate'}
                disabled={!formik.isValid || formik.isSubmitting || isSuccess}
              >
                Spendenquittung erstellen
              </Button>
            </Flex>
          </form>
        </VStack>
      </FormikProvider>
    </VStack>
  );
}

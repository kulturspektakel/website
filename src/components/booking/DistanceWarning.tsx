import {Alert} from '../chakra-snippets/alert';
import {Box, Textarea} from '@chakra-ui/react';
import {ConnectedField} from '../forms/ConnectedField';
import useIsDJ from './useIsDJ';
import {createServerFn} from '@tanstack/react-start';
import {useQuery} from '@tanstack/react-query';

const getDistance = createServerFn()
  .validator((data: string) => data)
  .handler(async ({data: origin}) => {
    const url = new URL(
      'https://maps.googleapis.com/maps/api/distancematrix/json',
    );

    url.searchParams.set('origins', origin);
    url.searchParams.set(
      'destinations',
      'Germeringer Str. 41, 82131 Gauting, Germany',
    );
    url.searchParams.set('mode', 'driving');
    url.searchParams.set('units', 'metric');
    url.searchParams.set('key', process.env.GOOGLE_MAPS_API_KEY_SERVER!);
    const response = await fetch(url.toString());
    const data: {
      destination_addresses: string[];
      origin_addresses: string[];
      rows: Array<{
        elements: Array<
          | {
              distance: {
                text: string;
                value: number;
              };
              duration: {
                text: string;
                value: number;
              };
              status: 'OK';
            }
          | {
              status: 'NOT_FOUND';
            }
        >;
      }>;
      status: 'OK';
    } = await response.json();

    return (
      data.rows.at(0)?.elements.find((element) => element.status === 'OK')
        ?.distance?.value ?? null
    );
  });

// From here on, applicants have to say why the trip works for them: about 1%
// of bands from 300 km or more end up playing, compared with ~10% locally.
const DISTANCE_REASON_THRESHOLD_METERS = 300_000;

export default function DistanceWarning(props: {origin?: string}) {
  const {data} = useQuery({
    queryKey: ['distance', props.origin],
    queryFn: () => getDistance({data: props.origin!}),
    enabled: !!props.origin,
  });

  if (!data || data < DISTANCE_REASON_THRESHOLD_METERS) {
    return null;
  }

  return <DistanceReason />;
}

// Separate component so the required check is only registered with Formik
// while the field is shown; unmounting unregisters it. The value is kept when
// the field unmounts (changing steps, retyping the city), so a reason may be
// stored for an application that ended up closer than the threshold.
function DistanceReason() {
  const isDJ = useIsDJ();

  return (
    <Alert status="warning" title="Anreisekosten" variant="surface">
      Unser Festival findet in Gauting statt und die meisten Bands kommen aus
      der Region. Bei einer weiten Anreise stehen die Fahrt- und
      Übernachtungskosten meist in keinem Verhältnis zu dem, was wir als kleines
      Festival bieten können. Bitte überlegt euch daher, ob sich die Anreise für
      euch lohnt.
      <Box mt="3" w="100%">
        <ConnectedField
          required
          name="distanceReason"
          as={Textarea}
          maxLength={1000}
          label={
            isDJ
              ? 'Warum passt die Anreise für dich trotzdem?'
              : 'Warum passt die Anreise für euch trotzdem?'
          }
          helperText="z.B. Tour oder andere Auftritte in der Gegend, Bezug zu Gauting oder München"
          validate={(value: string | undefined) =>
            value?.trim() ? undefined : 'Bitte kurz begründen'
          }
        />
      </Box>
    </Alert>
  );
}

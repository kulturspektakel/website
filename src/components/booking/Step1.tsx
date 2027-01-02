import {
  Box,
  HStack,
  Textarea,
  Text,
  Link as ChakraLink,
} from '@chakra-ui/react';
import DistanceWarning from './DistanceWarning';
import DuplicateApplicationWarning from './DuplicateApplicationWarning';
import useIsDJ from './useIsDJ';
import {useFormikContext} from 'formik';
// import {Alert} from '../chakra-snippets/alert';
import {ConnectedField} from '../forms/ConnectedField';
import {z} from 'zod';
import {BandRepertoire, GenreCategory} from '../../utils/enums';
import {BAND_GENRE_CATEGORY_OPTIONS} from '../../utils/genreCategories';

const baseSchema = z.object({
  bandname: z
    .string('Bitte Name eingeben')
    .trim()
    .min(1, 'Bitte Name eingeben'),
  genre: z.string().trim().optional(),
  description: z
    .string('Bitte Beschreibung eingeben')
    .trim()
    .min(1, 'Bitte Beschreibung eingeben'),
  city: z.string('Bitte Ort eingeben').trim().min(1, 'Bitte Ort eingeben'),
  // Required by DistanceWarning, and only when it's shown: the distance is
  // only known in the browser.
  distanceReason: z
    .string()
    .trim()
    .max(1000)
    .optional()
    .transform((v) => v || undefined),
});

// Catches typos like 44 instead of 4.
const MAX_ARTISTS = 30;

const djBaseSchema = baseSchema.extend({
  genreCategory: z.literal(GenreCategory.DJ),
});

const bandBaseSchema = baseSchema.extend({
  genreCategory: z.enum(
    Object.values(GenreCategory).filter((v) => v !== GenreCategory.DJ),
    {message: 'Bitte Musikrichtung wählen'},
  ),
  // Asked as two counts instead of "total" + "davon nicht männlich": applicants
  // kept entering their total twice, which read as an all-non-male band. The
  // server stores the sum as numberOfArtists.
  numberOfMaleArtists: z
    .number({message: 'Bitte Anzahl eingeben'})
    .int('Bitte ganze Zahl eingeben')
    .min(0, 'Anzahl ungültig')
    .max(MAX_ARTISTS, 'Anzahl zu hoch'),
  numberOfNonMaleArtists: z
    .number({message: 'Bitte Anzahl eingeben'})
    .int('Bitte ganze Zahl eingeben')
    .min(0, 'Anzahl ungültig')
    .max(MAX_ARTISTS, 'Anzahl zu hoch'),
  repertoire: z.enum(Object.values(BandRepertoire), {
    message: 'Bitte Repertoire wählen',
  }),
});

export const djSchema = djBaseSchema;
export const bandSchema = bandBaseSchema;

export const schema = z.discriminatedUnion('genreCategory', [
  djSchema,
  bandSchema,
]);

const REPERTOIRE: Map<BandRepertoire, string> = new Map([
  [BandRepertoire.ExclusivelyOwnSongs, 'ausschließlich eigene Songs'],
  [BandRepertoire.MostlyOwnSongs, 'hauptächlich eigene Songs'],
  [BandRepertoire.MostlyCoverSongs, 'haupstsächlich Cover-Songs'],
  [BandRepertoire.ExclusivelyCoverSongs, 'ausschließlich Cover-Songs'],
]);

export default function Step1() {
  const isDJ = useIsDJ();
  const {values} = useFormikContext<z.infer<typeof schema>>();

  return (
    <>
      <ConnectedField
        label={isDJ ? 'Künstler:innen-Name' : 'Bandname'}
        name="bandname"
        required
      />

      <DuplicateApplicationWarning bandname={values.bandname} />

      <HStack w="100%" alignItems="flex-start">
        <ConnectedField
          name={isDJ ? 'genre' : 'genreCategory'}
          required={!isDJ}
          label="Musikrichtung"
          options={isDJ ? undefined : BAND_GENRE_CATEGORY_OPTIONS}
        />
        {values.genreCategory !== 'DJ' && (
          <ConnectedField
            name="genre"
            placeholder="genaues Genre (optional)"
            // Invisible label so the input lines up with the select next to
            // it, also when an error pushes that column's height.
            label={<span aria-hidden>&nbsp;</span>}
          />
        )}
      </HStack>
      {values.genreCategory !== 'DJ' && (
        <>
          <ConnectedField
            name="repertoire"
            label="Ihr spielt&hellip;"
            required
            options={Array.from(REPERTOIRE.entries()).map(([value, label]) => ({
              value,
              label,
            }))}
          />
          {/* {(values.repertoire === BandRepertoire.MostlyCoverSongs ||
            values.repertoire === BandRepertoire.ExclusivelyCoverSongs) && (
            <Alert
              status="warning"
              borderRadius="md"
              alignItems="flex-start"
              title="Coverbands"
              variant="surface"
            >
              Wir möchten bevorzugt Bands mit eigenen Songs eine Bühne bieten.
              Reine Tribute-/Coverbands ohne eigene Interpretationen buchen wir
              nicht.
            </Alert>
          )} */}
        </>
      )}

      <ConnectedField
        label={isDJ ? 'Beschreibung' : 'Bandbeschreibung'}
        required
        helperText="Maximal 2.000 Zeichen, wir müssen das alles lesen!"
        name="description"
        maxLength={2000}
        as={Textarea}
        description={
          isDJ
            ? 'Erzähl uns was über dich! Was legst du auf? Wie lange machst du das schon?'
            : `Erzählt uns etwas über eure Band! Was macht ihr für Musik? Was
            ist eure Bandgeschichte?`
        }
      />

      <ConnectedField
        name="city"
        placeholder="Ort"
        label="Anreise aus&hellip;"
        required
      />

      <DistanceWarning origin={values.city} />

      {values.genreCategory !== 'DJ' && (
        <>
          <Box w="100%">
            <Text fontWeight="medium">
              Wie viele Personen seid ihr auf der Bühne?
            </Text>
            <Text fontSize="sm" color="offwhite.600" mt="1">
              Die Festival-Branche hat eine geringe Geschlechter&shy;diversität
              (
              <ChakraLink
                href="https://www.tagesspiegel.de/gesellschaft/panorama/kaum-frauen-auf-festivalbuhnen-5021074.html"
                target="_blank"
              >
                mehr Informationen
              </ChakraLink>
              ). Wir wählen die Bands nicht nach Geschlechter&shy;verteilung
              aus, trotzdem wollen wir einen besseren Überblick über die
              Situation bekommen. Personen und Gruppen die auf
              Festival&shy;bühnen unter&shy;repräsentiert sind möchten wir
              explizit ermutigen sich bei uns zu bewerben.
            </Text>
          </Box>
          <HStack w="100%" alignItems="flex-start">
            <ConnectedField
              label="weiblich / nicht-binär"
              helperText="und alle anderen, die nicht männlich sind"
              required
              name="numberOfNonMaleArtists"
              type="number"
              min={0}
              validate={(v: number | undefined) => {
                if ((values.numberOfMaleArtists ?? 0) + (v ?? 0) < 1) {
                  return 'Mindestens 1 Person';
                }
              }}
            />
            <ConnectedField
              label="männlich"
              required
              name="numberOfMaleArtists"
              type="number"
              min={0}
            />
          </HStack>
        </>
      )}
    </>
  );
}

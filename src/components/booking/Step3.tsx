import {Textarea} from '@chakra-ui/react';
import useIsDJ from './useIsDJ';
import {ConnectedField} from '../forms/ConnectedField';
import {EmailField} from '../forms/EmailField';
import {emailSchema} from '../../utils/emailSuggestion';
import {z} from 'zod';
import {useFormikContext} from 'formik';
import {useSearch} from '@tanstack/react-router';
import {
  BookingContactRole,
  HeardAboutBookingFrom,
  PreviouslyPlayed,
} from '../../utils/enums';
import {contactRoleLabel} from '../../utils/bookingLabels';

import {
  djSchema as step2DjSchema,
  bandSchema as step2BandSchema,
} from './Step2';

const commonStep3 = z.object({
  contactRole: z.enum(Object.values(BookingContactRole), {
    message: 'Bitte auswählen',
  }),
  contactName: z
    .string('Bitte Name eingeben')
    .trim()
    .min(1, 'Bitte Name eingeben'),
  email: emailSchema,
  contactPhone: z
    .string('Bitte Handynummer eingeben')
    .trim()
    .min(1, 'Bitte Handynummer eingeben'),
  knowsKultFrom: z.string().trim().optional(),
  hasPreviouslyPlayed: z
    .enum(Object.values(PreviouslyPlayed))
    .optional()
    .catch(undefined),
  heardAboutBookingFrom: z
    .enum(Object.values(HeardAboutBookingFrom))
    .optional()
    .catch(undefined),
});

export const djSchema = step2DjSchema.extend(commonStep3.shape);
export const bandSchema = step2BandSchema.extend(commonStep3.shape);

export const schema = z.discriminatedUnion('genreCategory', [
  djSchema,
  bandSchema,
]);

function contactRoleOptions(isSoloOrDJ: boolean) {
  return Object.values(BookingContactRole).map((value) => ({
    value,
    label: contactRoleLabel(value, isSoloOrDJ),
  }));
}

const HEARD_ABOUT: Map<HeardAboutBookingFrom, string> = new Map([
  [HeardAboutBookingFrom.BYon, 'BY-on'],
  [HeardAboutBookingFrom.Facebook, 'Facebook'],
  [HeardAboutBookingFrom.Instagram, 'Instagram'],
  [HeardAboutBookingFrom.Friends, 'Freunde / Bekannte'],
  [HeardAboutBookingFrom.Newspaper, 'Zeitung'],
  [HeardAboutBookingFrom.Website, 'Webseite'],
]);

const PLAYED_PREVIOUSLY: Map<PreviouslyPlayed, string> = new Map([
  [PreviouslyPlayed.Yes, 'Ja'],
  [PreviouslyPlayed.OtherFormation, 'Mit einer anderen Band'],
  [PreviouslyPlayed.No, 'Nein'],
]);

export default function Step3() {
  const isDJ = useIsDJ();
  const {values} = useFormikContext<{
    numberOfMaleArtists?: number;
    numberOfNonMaleArtists?: number;
  }>();
  const isSolo =
    (values.numberOfMaleArtists ?? 0) + (values.numberOfNonMaleArtists ?? 0) ===
    1;
  const search = useSearch({
    from: '/_main/booking_/$applicationType',
  });

  return (
    <>
      <ConnectedField
        label="Wer füllt die Bewerbung aus?"
        required
        name="contactRole"
        autoFocus
        options={contactRoleOptions(isDJ || isSolo)}
      />

      <ConnectedField
        label={isDJ ? `Vollständiger Name` : `Ansprechpartner*in`}
        required
        name="contactName"
      />

      <EmailField required label="Email-Adresse" name="email" />

      <ConnectedField
        required
        label="Handynummer"
        name="contactPhone"
        type="tel"
      />

      <ConnectedField
        label={isDJ ? 'Woher kennst du das Kult?' : `Woher kennt ihr das Kult?`}
        as={Textarea}
        name="knowsKultFrom"
        helperText={
          isDJ
            ? 'Was verbindet dich mit unserer Veranstaltung? Woher kennst du das Kulturspektakel? Was wolltest du uns schon immer mal erzählen?'
            : `Wart ihr schonmal da? Woher kennt ihr das Kulturspektakel? Was verbindet euch mit unserer Veranstaltung? Was wolltet ihr uns schon immer mal erzählen? `
        }
      />

      <ConnectedField
        label={
          isDJ
            ? 'Hast du schonmal bei uns aufgelegt?'
            : `Habt ihr schonmal bei uns gespielt?`
        }
        name="hasPreviouslyPlayed"
        options={Array.from(PLAYED_PREVIOUSLY.entries())
          .filter(
            ([v]) => !isDJ || (isDJ && v !== PreviouslyPlayed.OtherFormation),
          )
          .map(([value, label]) => ({value, label}))}
      />

      {!search?.utm_source && (
        <ConnectedField
          label={
            isDJ
              ? `Wie bist du auf unser Booking aufmerksam geworden?`
              : `Wie seid ihr auf unser Booking aufmerksam geworden?`
          }
          name="heardAboutBookingFrom"
          options={Array.from(HEARD_ABOUT.entries()).map(([value, label]) => ({
            value,
            label,
          }))}
        />
      )}
    </>
  );
}

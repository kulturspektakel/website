import {
  Text,
  HStack,
  VStack,
  IconButton,
  Input,
  Box,
  useFieldContext,
} from '@chakra-ui/react';
import {Field as FormikField} from 'formik';
import {useFormikContext} from 'formik';
import {useCombobox} from 'downshift';
import {useRef} from 'react';
import DropdownMenu from '../DropdownMenu';
import {FaXmark} from 'react-icons/fa6';
import {InputGroup} from '../chakra-snippets/input-group';
import {SpotifyCover} from './SpotifyCover';
import {createServerFn, useServerFn} from '@tanstack/react-start';
import {useTypeahead} from 'tomo-typeahead/react';
import {getSpotifyToken} from '../../server/spotify.server';

type SpotifyArtist = {
  id: string;
  name: string;
  genre: string | null;
  image: string | null;
};

const getSpotifyArtists = createServerFn()
  .validator((data: string) => data)
  .handler(async ({data: query}) => {
    const token = await getSpotifyToken();
    const res = await fetch(
      `https://api.spotify.com/v1/search?q=${encodeURIComponent(
        query,
      )}&type=artist&market=DE&limit=5`,
      {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      },
    );

    if (res.status === 429) {
      throw new Error('Spotify API limit reached');
    } else if (res.status === 401) {
      throw new Error('Spotify API token expired');
    } else if (res.status !== 200) {
      throw new Error(`Spotify API returned ${res.status}`);
    }

    // Spotify's February 2026 changes stripped the artist object down to
    // these fields — `genres`, `popularity` and `followers` are gone, so
    // `genre` is always null now. Both remaining fields are still read
    // defensively: a missing one used to throw out of the server fn and
    // surface as an opaque "Cannot read properties of undefined" in the form.
    const json: {
      artists: {
        items: Array<{
          external_urls: {spotify: string};
          href: string;
          id: string;
          images?: Array<{height: number; url: string; width: number}>;
          name: string;
          genres?: string[];
          type: string;
          uri: string;
        }>;
      };
    } = await res.json();

    return json.artists.items.map((artist) => ({
      name: artist.name,
      id: artist.id,
      image: artist.images?.at(-1)?.url ?? null,
      genre: artist.genres?.at(0) ?? null,
    }));
  });

export default function SpotifyDropdown({
  initialValue,
}: {
  initialValue?: string;
}) {
  const {values, setFieldValue, setFieldError, setFieldTouched} =
    useFormikContext<{
      spotifyArtist?: SpotifyArtist;
      bandname?: string;
    }>();

  const querySpotifyArtists = useServerFn(getSpotifyArtists);

  const {loading, data, setQuery} = useTypeahead<SpotifyArtist>({
    fetcher: (query) => querySpotifyArtists({data: query}),
    // tomo-typeahead doesn't catch nullstate failures (unlike `fetcher`), so a
    // Spotify outage would surface as an unhandled rejection. The prefill is
    // optional — fall back to no suggestions.
    nullstateFetcher: initialValue
      ? () =>
          querySpotifyArtists({
            data: values.spotifyArtist?.name ?? initialValue,
          }).catch(() => [])
      : undefined,
    minimumQueryLength: 1,
    keyExtractor: (item) => item.id,
    matchStringExtractor: (item) => item.name,
  });

  const ref = useRef<HTMLInputElement>(null);

  const {
    isOpen,
    highlightedIndex,
    getInputProps,
    getItemProps,
    getMenuProps,
    setInputValue,
    openMenu,
  } = useCombobox({
    defaultInputValue: values.spotifyArtist?.name,
    items: data,
    itemToString: (artist) => artist?.name ?? '',
    stateReducer: (_state, {type, changes}) => {
      switch (type) {
        case useCombobox.stateChangeTypes.InputClick:
          changes.isOpen = true;
          break;
      }
      return changes;
    },
    onInputValueChange: ({inputValue, type}) => {
      setQuery(inputValue ?? '');

      // Clear the selected artist when the user types or clears the input
      if (
        type === useCombobox.stateChangeTypes.InputChange ||
        type === useCombobox.stateChangeTypes.FunctionSetInputValue
      ) {
        if (!inputValue || inputValue !== values.spotifyArtist?.name) {
          setFieldValue('spotifyArtist', null);
          // Clear any existing error when the field is modified
          setFieldError('spotifyArtist', undefined);
          setFieldTouched('spotifyArtist', false);
        }
      }
    },
    onSelectedItemChange: ({selectedItem}) => {
      setFieldValue('spotifyArtist', selectedItem);
      ref.current?.blur();
    },
  });

  return (
    <>
      <InputGroup
        startOffset="-4px"
        w="100%"
        startElementProps={{ms: -2}}
        endElementProps={{me: -2}}
        startElement={
          <SpotifyCover image={values.spotifyArtist?.image} width="32px" />
        }
        endElement={
          values.spotifyArtist && (
            <IconButton
              onClick={() => setInputValue('')}
              size="xs"
              variant="ghost"
            >
              <FaXmark />
            </IconButton>
          )
        }
      >
        <FormikField
          as={Input}
          placeholder="Spotify-Profil suchen..."
          {...getInputProps({
            ref,
            onFocus: openMenu,
          })}
        />
      </InputGroup>
      <Box position="relative" w="full" mt="-2">
        <DropdownMenu
          getMenuProps={getMenuProps}
          getItemProps={getItemProps}
          isOpen={isOpen}
          loading={loading}
          data={data}
          highlightedIndex={highlightedIndex}
          itemRenderer={(artist) => (
            <HStack>
              <SpotifyCover image={artist.image} width="46px" />
              <VStack alignItems="flex-start" gap="0">
                <Text fontWeight="bold">{artist.name}</Text>
                {artist.genre && (
                  <Text mt="-1" textTransform="capitalize">
                    {artist.genre}
                  </Text>
                )}
              </VStack>
            </HStack>
          )}
          keyExtractor={(band) => band.id}
        />
      </Box>
    </>
  );
}

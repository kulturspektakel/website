import type {BoxProps} from '@chakra-ui/react';
import {Box, Input, Text} from '@chakra-ui/react';
import DateString from '../DateString';
import {useTypeahead} from 'tomo-typeahead/react';
import {FaMagnifyingGlass} from 'react-icons/fa6';
import {useRef} from 'react';
import {useCombobox} from 'downshift';
import DropdownMenu from '../DropdownMenu';
import {InputGroup} from '../chakra-snippets/input-group';
import {createServerFn, useServerFn} from '@tanstack/react-start';
import {desc, eq, or, sql} from 'drizzle-orm';
import {db} from '../../server/db.server';
import {area, bandPlaying} from '../../server/db/schema';
import {useNavigate} from '@tanstack/react-router';

const serverFn = createServerFn()
  .validator((query: string) => query)
  .handler(({data: query}) => {
    let q = query
      .replace(/[^\p{L}0-9- ]/gu, ' ')
      .trim()
      .replace(/\s\s*/g, '<->');
    if (!q) return [];
    q += ':*';

    // The DB runs under a C locale, so the `simple` text-search config only
    // lowercases ASCII — umlauts in band names keep their case and never match
    // what the user types. Normalise both sides with unaccent(lower(...)) so
    // "über"/"uber"/"Übertreibhaus" all find "Übertreibhaus".
    return db
      .select({
        id: bandPlaying.id,
        name: bandPlaying.name,
        slug: bandPlaying.slug,
        startTime: bandPlaying.startTime,
        areaName: area.displayName,
      })
      .from(bandPlaying)
      .innerJoin(area, eq(bandPlaying.areaId, area.id))
      .where(
        or(
          sql`to_tsvector('simple', unaccent(lower(${bandPlaying.name})))
            @@ to_tsquery('simple', unaccent(lower(${q})))`,
          // Word-based search misses names written differently: "mofazz" for
          // "Mo´fazz", "rustyroad" for "Rusty Road Runners", "days and
          // decades" for "Days n´ Decades". The stored match key has no
          // spaces, apostrophes or and/und/n, so also look for the query's key
          // in it (from 3 characters, so a letter or two doesn't match all).
          sql`length(normalize_band_name(${query})) >= 3
            and strpos(${bandPlaying.normalizedName}, normalize_band_name(${query})) > 0`,
        ),
      )
      .orderBy(desc(bandPlaying.startTime))
      .limit(10);
  });

export default function Search(props: BoxProps) {
  const queryBands = useServerFn(serverFn);
  const {loading, data, setQuery} = useTypeahead({
    fetcher: async (query) => queryBands({data: query}),
    keyExtractor: (item) => item.id,
    matchStringExtractor: (item) => item.name,
  });

  const navigate = useNavigate();
  const ref = useRef<HTMLInputElement>(null);

  const {isOpen, highlightedIndex, getInputProps, getItemProps, getMenuProps} =
    useCombobox({
      items: data,
      itemToString: (band) => band?.name ?? '',
      stateReducer: (_state, {type, changes}) => {
        if (
          type === useCombobox.stateChangeTypes.ItemClick ||
          type === useCombobox.stateChangeTypes.InputKeyDownEnter
        ) {
          changes.inputValue = '';
        }
        return changes;
      },
      onInputValueChange: (e) => setQuery(e.inputValue ?? ''),
      onSelectedItemChange: ({selectedItem}) => {
        if (selectedItem) {
          navigate({
            to: '/lineup/$year/$slug',
            params: {
              year: String(selectedItem.startTime.getFullYear()),
              slug: selectedItem.slug,
            },
          });
          ref.current?.blur();
        }
      },
    });

  return (
    <Box position="relative" {...props}>
      <InputGroup startElement={<FaMagnifyingGlass />} w={['full', undefined]}>
        <Input
          borderRadius="full"
          placeholder="Bands suchen..."
          type="search"
          {...getInputProps({ref})}
        />
      </InputGroup>
      <DropdownMenu
        getMenuProps={getMenuProps}
        getItemProps={getItemProps}
        isOpen={isOpen}
        loading={loading}
        data={data}
        highlightedIndex={highlightedIndex}
        // Wider than the input (the input is narrow on desktop), anchored to its
        // right edge since the search sits at the right end of the header.
        menuProps={{
          right: '0',
          w: 'max-content',
          minW: '100%',
          maxW: 'min(28rem, calc(100vw - 2rem))',
        }}
        itemRenderer={(band) => (
          <>
            <Text fontWeight="semibold" lineClamp={2}>
              {band.name}
            </Text>
            <Text textStyle="sm" opacity={0.8} lineClamp={1}>
              {band.startTime.getFullYear()}, {band.areaName}{' '}
              <DateString
                date={band.startTime}
                timeOnly
                options={{hour: '2-digit', minute: '2-digit'}}
              />
            </Text>
          </>
        )}
        keyExtractor={(band) => band.id}
      />
    </Box>
  );
}

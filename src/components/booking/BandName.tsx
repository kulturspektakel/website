import {Flex, HStack, Image, Text} from '@chakra-ui/react';
import {GenreCategory} from '../../utils/enums';
import {
  GENRE_CATEGORY_ICONS,
  GENRE_CATEGORY_LABELS,
} from '../../utils/genreCategories';
import {Avatar} from '../chakra-snippets/avatar';
import {CopyToClipboard} from '../CopyToClipboard';

// Band identity (image + name + genre) shown in the crew booking table's name
// column and reused as the detail modal's header so both stay in sync. The
// avatar falls back to the genre-category icon when the band has no image.
export function BandName({
  bandname,
  genre,
  genreCategory,
  imageUrl,
  size = 'sm',
  copyableName = false,
}: {
  bandname: string;
  genre: string | null;
  genreCategory: GenreCategory;
  imageUrl: string | null;
  size?: 'sm' | 'md';
  copyableName?: boolean;
}) {
  // Bands don't always fill in the free-text genre — fall back to the label of
  // the genre category they picked so the line below the name is never empty.
  const genreLabel = genre?.trim() || GENRE_CATEGORY_LABELS.get(genreCategory);

  const name = (
    <Text
      as="span"
      display="block"
      fontWeight="bold"
      truncate
      fontSize={size === 'md' ? 'lg' : 'md'}
      lineHeight="1.2"
    >
      {bandname}
    </Text>
  );
  const genreIcon = GENRE_CATEGORY_ICONS.get(genreCategory);
  return (
    <HStack gap="2" minW="0" align="center">
      <Avatar
        src={imageUrl ?? undefined}
        // A genre without an icon leaves the square empty.
        fallback={
          <Flex align="center" justify="center" boxSize="full">
            {genreIcon && <Image src={genreIcon} alt="" boxSize="70%" />}
          </Flex>
        }
        bg="bg.emphasized"
        size={size}
        shape="rounded"
        flexShrink="0"
      />
      <Flex direction="column" minW="0" gap="0.5">
        {copyableName ? (
          <CopyToClipboard text={bandname} maxW="full" w="fit-content">
            {name}
          </CopyToClipboard>
        ) : (
          name
        )}
        {genreLabel && (
          <Text
            fontSize="sm"
            color="fg.muted"
            fontWeight="normal"
            truncate
            lineHeight="1.2"
          >
            {genreLabel}
          </Text>
        )}
      </Flex>
    </HStack>
  );
}

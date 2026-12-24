import {Center, Spinner} from '@chakra-ui/react';

/** A section's spinner while its data loads. */
export function Loading() {
  return (
    <Center py="6">
      <Spinner />
    </Center>
  );
}

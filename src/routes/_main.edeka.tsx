import {Button, Heading, Image, List, Text, VStack} from '@chakra-ui/react';
import {createFileRoute} from '@tanstack/react-router';
import {createServerFn} from '@tanstack/react-start';
import {FaApple, FaGoogle} from 'react-icons/fa6';
import {seo} from '../utils/seo';
import {isGoogleWalletConfigured} from '../server/googleWallet/client.server';

// The Google button only once the issuer account is set up (see
// terraform/production.tf).
const loader = createServerFn().handler(() => ({
  googleWallet: isGoogleWalletConfigured(),
}));

export const Route = createFileRoute('/_main/edeka')({
  component: Edeka,
  loader: () => loader(),
  head: () =>
    seo({
      title: 'EDEKA Vereinskarte',
      description:
        'Mit der Kulturspektakel-Vereinskarte gehen 1 % jedes Einkaufs bei EDEKA Stefan Alex in Stockdorf ans Kulturspektakel, ohne Mehrkosten für dich.',
    }),
});

function Edeka() {
  const {googleWallet} = Route.useLoaderData();
  return (
    <VStack gap="6" maxW="xl" mx="auto" textAlign="center">
      <Heading size="3xl">EDEKA Vereinskarte</Heading>
      <Text>
        Mit unserer Vereinskarte unterstützt du das Kulturspektakel bei jedem
        Einkauf bei EDEKA Stefan Alex in Stockdorf (Gautinger Straße 23).
      </Text>
      <List.Root as="ol" gap="2" textAlign="left" ps="5">
        <List.Item>Beim Einkaufen die Karte an der Kasse scannen.</List.Item>
        <List.Item>
          1 % vom Einkaufswert wird unserem Vereinskonto gutgeschrieben.
        </List.Item>
        <List.Item>
          Einmal im Jahr wird das Guthaben an den Verein ausgezahlt.
        </List.Item>
      </List.Root>
      <Text>
        Dich kostet das nichts: EDEKA Stefan Alex zahlt das 1 % aus eigener
        Tasche.
      </Text>
      <VStack gap="1">
        <Button asChild>
          <a href="/api/edeka/wallet/apple">
            <FaApple /> Zu Apple Wallet hinzufügen
          </a>
        </Button>
        <Text fontSize="sm" opacity="0.5">
          Passiert nichts? Öffne den Link in Safari.
        </Text>
        {googleWallet && (
          <Button asChild mt="3">
            <a href="/api/edeka/wallet/google">
              <FaGoogle /> Zu Google Wallet hinzufügen
            </a>
          </Button>
        )}
      </VStack>
      <VStack gap="2">
        <Text fontSize="sm" opacity="0.7">
          Oder zeig einfach diesen Barcode vor:
        </Text>
        <Image
          src="/edeka/vereinskarte-barcode.png"
          alt="Barcode der Vereinskarte: 9941003051075"
          bg="white"
          borderRadius="md"
          p="2"
          w="100%"
          maxW="sm"
        />
      </VStack>
    </VStack>
  );
}

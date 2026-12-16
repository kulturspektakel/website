import {
  Flex,
  Image,
  Link as ChakraLink,
  Text,
  Box,
  Center,
  IconButton,
  HStack,
  VStack,
  DialogRoot,
  DialogContent,
  DialogBackdrop,
} from '@chakra-ui/react';
import {Link, useLocation, useNavigate} from '@tanstack/react-router';
import {useEffect, useState} from 'react';
import logo from './logo.svg';
import videoAv1 from './Header.av1.mp4';
import videoH264 from './Header.h264.mp4';
import videoPoster from './Header.poster.webp';
import DateString from '../DateString';
import {FaXmark, FaBars} from 'react-icons/fa6';

function Item({children, to}: {children: React.ReactNode; to: string}) {
  return (
    <ChakraLink
      asChild
      color="inherit"
      _focus={{
        outline: 'none',
        textDecoration: 'underline',
        textUnderlineOffset: '3px',
      }}
      lineHeight={1}
    >
      <Link to={to}>
        {({isActive}) => (
          <Text color={isActive ? 'brand.500' : undefined}>{children}</Text>
        )}
      </Link>
    </ChakraLink>
  );
}

function NavItems() {
  return (
    <>
      <Item to="/angebot">Angebot</Item>
      <Item to="/lineup">Lineup</Item>
      <Item to="/events">Veranstaltungen</Item>
      <Item to="/infos">Infos</Item>
    </>
  );
}

export default function Header({
  event,
}: {
  event: {
    start: Date;
    end: Date;
  };
}) {
  const pathname = useLocation().pathname;
  const isHome = pathname === '/';
  const [showNav, setShowNav] = useState(false);
  // Close nav on route change
  useEffect(() => setShowNav(false), [pathname]);
  const navigate = useNavigate();

  return (
    <Flex
      as="header"
      position="relative"
      w="100%"
      h={isHome ? 700 : ['60px', '60px', '90px']}
      bgColor={isHome ? 'brand.900' : undefined}
      mb={isHome ? '8' : undefined}
    >
      {isHome && (
        <Center
          position="absolute"
          left={0}
          right={0}
          top={0}
          bottom={0}
          flexDirection="column"
        >
          {/* AV1 where supported (~3.5 MB), H.264 everywhere else (~5 MB). The
              old HEVC file didn't play in Firefox or most Chrome on Windows. */}
          <video
            poster={videoPoster}
            autoPlay
            loop
            muted
            playsInline
            controls={false}
            style={{
              transition: 'opacity 1s ease-out',
              width: '100%',
              height: '100%',
              objectFit: 'cover',
              position: 'absolute',
            }}
          >
            <source src={videoAv1} type='video/mp4; codecs="av01.0.08M.10"' />
            <source src={videoH264} type='video/mp4; codecs="avc1.640028"' />
          </video>

          <Image
            src={logo}
            alt="Kulturspektakel Gauting Logo"
            zIndex={2}
            w={['80%', '60%', '40%']}
            objectFit="contain"
            maxH="50%"
            onContextMenu={(e) => {
              e.preventDefault();
              navigate({
                to: '/logo',
              });
            }}
          />
          {event && (
            <Box
              fontFamily="Shrimp"
              px="4"
              pt="0.3em"
              pb="1"
              lineHeight="100%"
              color="black"
              transform="rotate(-2deg)"
              fontSize={[30, 35, 40]}
              fontFeatureSettings='"ss01"'
              bg="white"
              whiteSpace="nowrap"
              mt="2"
              mixBlendMode="lighten"
              zIndex={2}
            >
              <DateString
                options={{month: 'long', year: 'numeric', day: '2-digit'}}
                date={event.start}
                to={event.end}
                until="-"
              />
            </Box>
          )}
          <Box
            bgColor="brand.900"
            position="absolute"
            left={0}
            right={0}
            top={0}
            bottom={0}
            opacity={0.4}
          />
        </Center>
      )}
      <Flex
        p={[2, 2, 4]}
        left={0}
        right={0}
        top={0}
        justify="space-between"
        alignItems="center"
        position="absolute"
        w="100%"
      >
        <Logo />
        <IconButton
          aria-label="Navigation öffnen"
          rounded="full"
          onClick={() => setShowNav(true)}
          display={['flex', 'none']}
        >
          <FaBars />
        </IconButton>
        <HStack
          as="nav"
          pr="3"
          gap={['4', '4', '8']}
          h="14"
          fontFamily="Shrimp"
          fontSize={['sm', 'lg', 'xl']}
          fontFeatureSettings='"ss01"'
          color={isHome ? 'white' : 'brand.900'}
          display={['none', 'flex']}
        >
          <NavItems />
        </HStack>
      </Flex>
      <DialogRoot
        open={showNav}
        onOpenChange={({open}) => !open && setShowNav(false)}
        motionPreset="none"
        size="full"
      >
        <DialogBackdrop bgColor="brand.900" opacity={1} />
        <DialogContent
          bgColor="transparent"
          boxShadow="none"
          // reversed, so that nav items are focused first
          flexDirection="column-reverse"
        >
          <VStack
            color="white"
            fontSize="xl"
            fontFamily="Shrimp"
            fontFeatureSettings='"ss01"'
            justify="center"
            height="100%"
            gap="8"
            flexGrow={1}
            pb="16"
          >
            <NavItems />
          </VStack>
          <Flex
            p={[2, 2, 4]}
            justify="space-between"
            alignItems="center"
            w="100%"
          >
            <Logo />
            <IconButton
              aria-label="Navigation schließen"
              rounded="full"
              onClick={() => setShowNav(false)}
            >
              <FaXmark />
            </IconButton>
          </Flex>
        </DialogContent>
      </DialogRoot>
    </Flex>
  );
}

function Logo() {
  const navigate = useNavigate();
  return (
    <Link
      to="/"
      onContextMenu={(e) => {
        e.preventDefault();
        navigate({
          to: '/logo',
        });
      }}
    >
      <Image
        src={'/logos/logo.svg'}
        alt="Kulturspektakel Gauting Logo"
        w="14"
      />
    </Link>
  );
}

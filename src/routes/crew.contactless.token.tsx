import {createHash} from 'crypto';
import {useState} from 'react';
import {createFileRoute} from '@tanstack/react-router';
import {createServerFn} from '@tanstack/react-start';
import {useMutation, useQuery} from '@tanstack/react-query';
import {
  Box,
  Container,
  Group,
  Heading,
  HStack,
  Input,
  InputAddon,
  Stack,
} from '@chakra-ui/react';
import {z} from 'zod';
import {crewAuth} from '../server/crewAuth';
import {Field} from '../components/chakra-snippets/field';
import {decodePayload, encodePayloadBytes} from '../utils/decodePayload';
import {
  byteArrayToString,
  formatSerial,
  stringToByteArray,
} from '../utils/cardUtils';
import {seo} from '../utils/seo';

// Card ids are 7 bytes, written as 14 uppercase hex digits.
const CARD_ID_HEX_LENGTH = 14;
const PAYLOAD_LENGTH = 23;

const generateToken = createServerFn()
  .middleware([crewAuth])
  .validator(
    z.object({
      cardId: z.string().regex(/^[0-9A-F]{14}$/),
      counter: z.number().int().min(0).max(0xffff),
      deposit: z.number().int().min(0).max(0xff),
      balance: z.number().int().min(0).max(0xffff),
    }),
  )
  .handler(({data}) => {
    const cardId = stringToByteArray(data.cardId);
    const bytes = encodePayloadBytes(
      cardId,
      data.counter,
      data.deposit,
      data.balance,
    );
    // The card's NFC password: the last 6 bytes of sha1(cardId + salt), PACK
    // (2 bytes) followed by PWD (4 bytes).
    const password = createHash('sha1')
      .update(cardId)
      .update(new TextEncoder().encode(process.env.CONTACTLESS_SALT))
      .digest()
      .subarray(14);
    return {
      bytes: formatSerial(byteArrayToString(bytes)),
      payload: bytes.toString('base64url'),
      password: formatSerial(byteArrayToString(password)),
    };
  });

const decodeToken = createServerFn()
  .middleware([crewAuth])
  .validator(z.string().length(PAYLOAD_LENGTH))
  .handler(({data}) => {
    try {
      return decodePayload('kultcard', data);
    } catch {
      throw new Error('Ungültige Signatur');
    }
  });

export const Route = createFileRoute('/crew/contactless/token')({
  component: TokenGenerator,
  head: () => seo({title: 'Token-Generator'}),
});

function TokenGenerator() {
  const [cardId, setCardId] = useState('');
  const [counter, setCounter] = useState(0);
  const [deposit, setDeposit] = useState(0);
  const [balance, setBalance] = useState(0);
  // What's typed into the payload field while it doesn't (yet) decode;
  // otherwise the field shows the payload generated from the fields above.
  const [payloadDraft, setPayloadDraft] = useState<string | null>(null);
  const [payloadError, setPayloadError] = useState<string | null>(null);

  const complete = cardId.length === CARD_ID_HEX_LENGTH;
  const {data} = useQuery({
    queryKey: ['contactlessToken', cardId, counter, deposit, balance],
    queryFn: () =>
      generateToken({data: {cardId, counter, deposit, balance}}),
    enabled: complete,
  });
  const token = complete ? data : undefined;

  const decode = useMutation({
    mutationFn: (payload: string) => decodeToken({data: payload}),
    onSuccess: (decoded) => {
      setCardId(decoded.cardId);
      setCounter(decoded.counter);
      setDeposit(decoded.deposit);
      setBalance(decoded.balance);
      setPayloadDraft(null);
    },
    onError: (e) => setPayloadError(e.message),
  });

  const onPayloadChange = (payload: string) => {
    setPayloadDraft(payload);
    setPayloadError(null);
    if (payload.length === PAYLOAD_LENGTH) {
      decode.mutate(payload);
    } else if (payload.length > 0) {
      setPayloadError(`Falsche Länge (${PAYLOAD_LENGTH} Zeichen erwartet)`);
    }
  };

  return (
    <Container maxW="2xl" py="6">
      <Heading size="2xl" mb="6">
        Token-Generator
      </Heading>
      <Stack gap="4">
        <Field
          label="Karten-ID"
          invalid={cardId.length > 0 && !complete}
          errorText="7 Bytes erwartet"
        >
          <Input
            placeholder="00:00:00:00:00:00:00"
            fontFamily="mono"
            value={formatSerial(cardId)}
            onChange={(e) =>
              setCardId(
                e.target.value
                  .toUpperCase()
                  .replace(/[^0-9A-F]/g, '')
                  .slice(0, CARD_ID_HEX_LENGTH),
              )
            }
          />
        </Field>
        <HStack gap="4" align="start">
          <NumberField
            label="Guthaben"
            value={balance}
            max={0xffff}
            onChange={setBalance}
          />
          <NumberField
            label="Pfand"
            value={deposit}
            max={0xff}
            onChange={setDeposit}
          />
          <NumberField
            label="Zähler"
            value={counter}
            max={0xffff}
            onChange={setCounter}
          />
        </HStack>

        {token && (
          <>
            <Annotated
              value={token.bytes}
              legend="└──────cardID──────┘ └cnt┘ └┘ └bal┘ └──signature─┘"
            />
            <Annotated value={token.password} legend="└PAK┘ └─password┘" />
          </>
        )}

        <Field invalid={payloadError != null} errorText={payloadError}>
          <Group attached w="full">
            <InputAddon>https://kult.cash/$$/</InputAddon>
            <Input
              fontFamily="mono"
              value={payloadDraft ?? token?.payload ?? ''}
              onChange={(e) => onPayloadChange(e.target.value.trim())}
            />
          </Group>
        </Field>
      </Stack>
    </Container>
  );
}

function NumberField({
  label,
  value,
  max,
  onChange,
}: {
  label: string;
  value: number;
  max: number;
  onChange: (value: number) => void;
}) {
  return (
    <Field label={label}>
      <Input
        type="number"
        min={0}
        max={max}
        value={value}
        onChange={(e) =>
          onChange(
            Math.min(max, Math.max(0, Math.trunc(Number(e.target.value)) || 0)),
          )
        }
      />
    </Field>
  );
}

// A byte string with a legend underneath naming its fields.
function Annotated({value, legend}: {value: string; legend: string}) {
  return (
    <Box
      as="pre"
      fontFamily="mono"
      fontSize="sm"
      bg="bg.muted"
      p="3"
      borderRadius="md"
      overflowX="auto"
    >
      {value}
      {'\n'}
      {legend}
    </Box>
  );
}

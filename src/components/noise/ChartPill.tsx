import {Box, HStack, IconButton} from '@chakra-ui/react';
import type {ReactNode, Ref} from 'react';
import {LuX} from 'react-icons/lu';

// The two looks: a stretch crew set aside, in the chart's neutral, and one over a limit, in
// the red the chart washes it in.
const TONES = {
  neutral: {color: 'gray.900', borderColor: 'gray.200'},
  limit: {color: 'red.700', borderColor: 'red.200'},
} as const;

// A label hung on a stretch of a chart along its bottom edge, saying what the stretch is —
// "Ignored", "Limit: 55 dB (LAeq,9h)". One component, so the two kinds are one shape and one height,
// and the only thing that differs is what they say, their tone, and whether they offer
// something to do.
//
// `left`/`top` are the pill's bottom-centre, in the positioned parent's pixels.
//
// Either the whole pill presses (`onClick` — the over-limit one, which opens the limits it
// names) or a button on its end does (`action` — the ignored one, whose press takes the
// range back and so wants a target of its own rather than the whole label). A pill with
// neither only informs, so it lets the pointer through rather than holding it up on its way
// across the trace.
export function ChartPill({
  ref,
  left,
  top,
  tone = 'neutral',
  children,
  action,
  onClick,
}: {
  ref?: Ref<HTMLDivElement>;
  left: number;
  top: number;
  tone?: keyof typeof TONES;
  children: ReactNode;
  // The way to undo what the stretch is, on the pill's end.
  action?: {label: string; onClick: () => void};
  onClick?: () => void;
}) {
  const {color, borderColor} = TONES[tone];
  return (
    <HStack
      ref={ref}
      position="absolute"
      left={`${left}px`}
      top={`${top}px`}
      transform="translate(-50%, -100%)"
      gap="0.5"
      ps="2.5"
      pe={action ? '0.5' : '2.5'}
      py="0.5"
      borderRadius="full"
      borderWidth="1px"
      bg="white"
      color={color}
      borderColor={borderColor}
      fontSize="xs"
      fontWeight="medium"
      whiteSpace="nowrap"
      cursor={onClick ? 'pointer' : 'default'}
      pointerEvents={action || onClick ? undefined : 'none'}
      {...(onClick && {
        as: 'button' as const,
        type: 'button' as const,
        onClick,
        _hover: {bg: 'gray.50'},
        focusVisibleRing: 'outside' as const,
      })}
    >
      {/* As tall as the action's button, so a pill is one height with or without it. A
          height and not `lineHeight="5"`: line heights aren't size tokens, so that reads as
          a unitless 5 — five times the font size. */}
      <Box as="span" h="5" display="flex" alignItems="center">
        {children}
      </Box>
      {action && (
        <IconButton
          aria-label={action.label}
          size="2xs"
          variant="ghost"
          cursor="pointer"
          color={color}
          _hover={{bg: 'gray.100'}}
          borderRadius="full"
          minW="5"
          h="5"
          onClick={action.onClick}
        >
          <LuX />
        </IconButton>
      )}
    </HStack>
  );
}

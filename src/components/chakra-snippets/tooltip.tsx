import {Tooltip as ChakraTooltip, Portal} from '@chakra-ui/react';
import * as React from 'react';
import {ToggleTip} from './toggle-tip';

export interface TooltipProps extends ChakraTooltip.RootProps {
  showArrow?: boolean;
  portalled?: boolean;
  portalRef?: React.RefObject<HTMLElement>;
  content: React.ReactNode;
  contentProps?: ChakraTooltip.ContentProps;
  disabled?: boolean;
  // Touch screens can't hover, and Ark never opens a tooltip on touch. With
  // this set, a tap instead opens the content as a toggle tip (a popover: tap
  // the trigger again or anywhere else to close). The tap doesn't reach
  // ancestors, so e.g. a table row's click handler doesn't also fire. Only for
  // informational triggers — not ones a tap already acts on.
  openOnTap?: boolean;
}

export const Tooltip = React.forwardRef<HTMLDivElement, TooltipProps>(
  function Tooltip(props, ref) {
    const {
      showArrow,
      children,
      disabled,
      portalled = true,
      content,
      contentProps,
      portalRef,
      openOnTap,
      ...rest
    } = props;

    // Each tooltip mounts its own Ark state machine + listeners. In lists/tables
    // with a tooltip per row that's the dominant mount/re-render cost, even
    // though most rows are never hovered. So for uncontrolled tooltips we defer
    // the entire machine until the first hover/focus: until then we render just
    // the child with lightweight activation handlers. The interaction that
    // mounts the tooltip also opens it (we start `open` true), so it appears on
    // that same hover rather than requiring a second one — the only visible
    // difference is the first show skips `openDelay`.
    //
    // Ark's own `lazyMount`/`unmountOnExit` don't help here: they only defer the
    // Content portal, while `Tooltip.Root` still spins up a Zag state machine +
    // trigger listeners per instance — which is the exact per-row cost we avoid
    // by not rendering `Tooltip.Root` at all until activation.
    //
    // `mode` is which machine the first interaction mounted: the tooltip for
    // hover/focus, the toggle tip for a touch tap (`openOnTap`). A trigger
    // that was tapped stays a toggle tip.
    const [mode, setMode] = React.useState<'hover' | 'tap' | null>(null);
    const [open, setOpen] = React.useState(false);
    // `click` carries no pointer type in every browser, so remember the one
    // from the `pointerdown` that started it.
    const pointerType = React.useRef('');

    // Consumers that drive `open`/`defaultOpen` themselves opt out of lazy
    // mounting and keep full control — they're one-off tooltips, not the
    // per-row case this optimises.
    const controlled =
      rest.open !== undefined || rest.defaultOpen !== undefined;

    if (disabled) return children;

    const el = children as React.ReactElement<{
      onPointerEnter?: React.PointerEventHandler;
      onPointerDown?: React.PointerEventHandler;
      onFocus?: React.FocusEventHandler;
      onClick?: React.MouseEventHandler;
    }>;

    if (!controlled && !mode && React.isValidElement(children)) {
      const activate = (next: 'hover' | 'tap') => {
        setMode(next);
        setOpen(true);
      };
      return React.cloneElement(el, {
        onPointerEnter: (e) => {
          el.props.onPointerEnter?.(e);
          // Skip touch: tooltips are hover/focus affordances and shouldn't pop
          // on a tap (matches Ark's default, which never opens on touch).
          if (e.pointerType !== 'touch') activate('hover');
        },
        onFocus: (e) => {
          el.props.onFocus?.(e);
          activate('hover');
        },
        ...(openOnTap && {
          onPointerDown: (e: React.PointerEvent) => {
            el.props.onPointerDown?.(e);
            pointerType.current = e.pointerType;
          },
          onClick: (e: React.MouseEvent) => {
            el.props.onClick?.(e);
            if (pointerType.current === 'touch') {
              e.stopPropagation();
              activate('tap');
            }
          },
        }),
      });
    }

    if (mode === 'tap' && React.isValidElement(children)) {
      return (
        <ToggleTip
          open={open}
          onOpenChange={(e) => setOpen(e.open)}
          positioning={rest.positioning}
          content={content}
        >
          {React.cloneElement(el, {
            onClick: (e: React.MouseEvent) => {
              el.props.onClick?.(e);
              e.stopPropagation();
            },
          })}
        </ToggleTip>
      );
    }

    // Once activated we own open/onOpenChange (starts open from the activating
    // interaction, then follows Ark's hover/focus + delays). Controlled
    // consumers keep their own open/onOpenChange via `rest`.
    const openProps: Partial<ChakraTooltip.RootProps> = controlled
      ? {}
      : {open, onOpenChange: (e) => setOpen(e.open)};

    return (
      <ChakraTooltip.Root {...rest} {...openProps}>
        <ChakraTooltip.Trigger asChild>{children}</ChakraTooltip.Trigger>
        <Portal disabled={!portalled} container={portalRef}>
          <ChakraTooltip.Positioner>
            <ChakraTooltip.Content ref={ref} {...contentProps}>
              {showArrow && (
                <ChakraTooltip.Arrow>
                  <ChakraTooltip.ArrowTip />
                </ChakraTooltip.Arrow>
              )}
              {content}
            </ChakraTooltip.Content>
          </ChakraTooltip.Positioner>
        </Portal>
      </ChakraTooltip.Root>
    );
  },
);

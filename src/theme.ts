import {
  createSystem,
  defaultConfig,
  defineRecipe,
  defineSlotRecipe,
  SystemConfig,
} from '@chakra-ui/react';
import {checkboxAnatomy} from '@chakra-ui/react/anatomy';

const overrides: SystemConfig = {
  theme: {
    slotRecipes: {
      alert: defineSlotRecipe({
        variants: {
          status: {
            info: {
              root: {colorPalette: 'gray'},
            },
          },
        },
        defaultVariants: {
          // @ts-ignore
          variant: 'subtle',
        },
      }),
      nativeSelect: defineSlotRecipe({
        slots: ['root'],
        base: {
          root: {
            bg: 'white',
            // Match the field's radius so the white root bg doesn't peek out
            // behind the field's rounded corners.
            borderRadius: 'l2',
          },
        },
      }),
      // White like the other form controls; checked keeps its solid fill,
      // whose `[data-state=checked]` selector outranks this. All slots must be
      // listed: the override's list replaces the default one, and a slot left
      // out loses its styles (the root's flex `gap`, for one).
      checkbox: defineSlotRecipe({
        slots: checkboxAnatomy.keys(),
        base: {
          control: {bg: 'white'},
        },
      }),
      radioCard: defineSlotRecipe({
        slots: ['item'],
        base: {
          item: {
            bg: 'white',
            _focus: {
              bg: 'white',
            },
          },
        },
      }),
      segmentGroup: defineSlotRecipe({
        slots: ['root', 'item', 'indicator'],
        base: {
          root: {
            w: 'full',
            maxW: 'full',
            fontWeight: 'bold',
            minW: 'full',
          },
          item: {
            flexGrow: 1,
            flexBasis: 0,
            hyphens: 'auto',
            lineHeight: '1rem',
            justifyContent: 'center',
            '&[data-state=checked]': {
              bg: 'brand.900',
              color: 'white',
            },
            '&[data-state=checked][data-ssr]': {
              bg: 'brand.900',
              color: 'white',
            },
            _before: {
              bg: 'offwhite.300',
            },
          },
          indicator: {
            color: 'white',
          },
        },
      }),
    },
    recipes: {
      input: defineRecipe({
        variants: {
          visual: {
            custom: {
              bg: 'white',
            },
          },
        },
        defaultVariants: {
          visual: 'custom',
        },
      }),
      textarea: defineRecipe({
        variants: {
          visual: {
            custom: {
              bg: 'white',
            },
          },
        },
        defaultVariants: {
          visual: 'custom',
        },
      }),
      link: defineRecipe({
        variants: {
          variant: {
            plain: {
              color: 'brand.500',
            },
          },
        },
      }),
      button: defineRecipe({
        variants: {
          variant: {
            subtle: {
              bg: 'offwhite.200',
              _hover: {
                bg: 'offwhite.300',
              },
            },
          },
        },
      }),
    },
    tokens: {
      colors: {
        brand: {
          500: {value: '#E12E2E'},
          900: {value: '#100A28'},
        },
        red: {
          500: {value: '#E12E2E'},
        },
        offwhite: {
          100: {value: '#f6f5f0'},
          200: {value: '#dbd8d3'},
          300: {value: '#d0cabc'},
          400: {value: '#b6b39f'},
          500: {value: '#9c9686'},
          600: {value: '#5a574e'},
        },
        gray: {
          100: {value: '{colors.offwhite.100}'},
          200: {value: '{colors.offwhite.200}'},
          300: {value: '{colors.offwhite.300}'},
          400: {value: '{colors.offwhite.400}'},
          500: {value: '{colors.offwhite.500}'},
        },
      },
      fontWeights: {
        normal: {value: 400},
        medium: {value: 600},
        bold: {value: 600},
      },
      fonts: {
        heading: {value: "'Space Grotesk', sans-serif;"},
        body: {value: "'Space Grotesk', sans-serif;"},
      },
    },
    semanticTokens: {
      colors: {
        bg: {
          DEFAULT: {
            value: '{colors.offwhite.100}',
          },
          subtle: {
            value: '{colors.offwhite.200}',
          },
          muted: {
            value: '{colors.offwhite.200}',
          },
          emphasized: {
            value: '{colors.offwhite.300}',
          },
          inverted: {
            value: '{colors.brand.900}',
          },
          info: {
            value: '{colors.brand.500}',
          },
        },
        fg: {
          muted: {
            value: '{colors.offwhite.600}',
          },
        },
        gray: {
          solid: {
            value: '{colors.brand.900}',
          },
          fg: {
            value: '{colors.brand.900}',
          },
          focusRing: {
            value: '{colors.brand.900}',
          },
          subtle: {
            value: '{colors.offwhite.200}',
          },
          muted: {
            value: '{colors.offwhite.300}',
          },
        },
      },
      shadows: {
        inset: {value: 'inset 0 0 0 1px {colors.offwhite.300}'},
      },
      radii: {
        l1: {value: '{radii.sm}'},
        l2: {value: '{radii.md}'},
        l3: {value: '{radii.lg}'},
      },
    },
  },
  globalCss: {
    '*': {
      fontSmooth: 'auto',
      // @ts-ignore
      WebkitFontSmoothing: 'auto',
      fontSynthesis: 'none',
    },
    'h1,h2,h3': {
      fontFamily: 'Shrimp !important',
      fontFeatureSettings: '"ss01"',
      lineHeight: '0.95 !important',
    },
    // iOS Safari zooms the page when an input with font-size < 16px is focused.
    // Force form controls to 16px on touch devices to suppress that zoom —
    // without disabling pinch-to-zoom (we don't touch the viewport meta).
    // `!important` wins over Chakra's per-size input recipe.
    'input, textarea, select': {
      '@media (pointer: coarse)': {fontSize: '16px !important'},
    },
  },
};

export default createSystem(defaultConfig, overrides);

import {createFileRoute, redirect} from '@tanstack/react-router';

// The Spülmobil's old page, printed and linked before it moved to /verleih.
// Like vegan.tsx, production answers this at the edge via the `routeRules`
// entries in vite.config.ts; this file covers `vite dev` (and any request the
// edge rule misses) and keeps the destination type-checked.
export const Route = createFileRoute('/spülmobil')({
  beforeLoad: () => {
    // /verleih is a Directus page, served by `_main.$slug`.
    throw redirect({to: '/$slug', params: {slug: 'verleih'}});
  },
});

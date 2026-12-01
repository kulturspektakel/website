import {createFileRoute, redirect} from '@tanstack/react-router';

// The umlaut-free spelling of the old /spülmobil URL; the Spülmobil now lives
// on /verleih. Like vegan.tsx, production answers this at the edge via the
// `routeRules` entry in vite.config.ts; this file covers `vite dev` and keeps
// the destination type-checked.
export const Route = createFileRoute('/spuelmobil')({
  beforeLoad: () => {
    // /verleih is a Directus page, served by `_main.$slug`.
    throw redirect({to: '/$slug', params: {slug: 'verleih'}});
  },
});

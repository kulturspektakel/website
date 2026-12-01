import {createFileRoute, redirect} from '@tanstack/react-router';

// The umlaut-free spelling of /spülmobil, for anyone who can't (or won't) type
// the ü. Like vegan.tsx, production answers this at the edge via the
// `routeRules` entry in vite.config.ts; this file covers `vite dev` and keeps the
// destination type-checked.
export const Route = createFileRoute('/spuelmobil')({
  beforeLoad: () => {
    throw redirect({to: '/spülmobil'});
  },
});

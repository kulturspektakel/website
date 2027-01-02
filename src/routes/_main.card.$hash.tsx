import {createFileRoute, Outlet} from '@tanstack/react-router';
import {validateBadgeSearch} from '../utils/badgeKeys';

export const Route = createFileRoute('/_main/card/$hash')({
  component: Outlet,
  validateSearch: validateBadgeSearch,
});

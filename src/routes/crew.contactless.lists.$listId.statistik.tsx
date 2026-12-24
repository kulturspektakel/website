import {createFileRoute, redirect} from '@tanstack/react-router';
import {validateSalesSearch} from '../utils/salesFilter';

// The stats page's old URL (and where an old `/crew/produkte/<id>/statistik`
// lands after vite.config.ts's redirect): forwards to `/stats`, keeping the
// filter in the search.
export const Route = createFileRoute(
  '/crew/contactless/lists/$listId/statistik',
)({
  validateSearch: validateSalesSearch,
  beforeLoad: ({params, search}) => {
    throw redirect({
      to: '/crew/contactless/lists/$listId/stats',
      params,
      search,
    });
  },
});

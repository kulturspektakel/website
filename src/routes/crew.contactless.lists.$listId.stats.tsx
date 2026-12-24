import {createFileRoute} from '@tanstack/react-router';
import {SalesStats} from '../components/produkte/SalesStats';
import {validateSalesSearch} from '../utils/salesFilter';

export const Route = createFileRoute('/crew/contactless/lists/$listId/stats')({
  validateSearch: validateSalesSearch,
  component: SalesStatsPage,
});

function SalesStatsPage() {
  const {listId} = Route.useParams();
  return <SalesStats productListId={Number(listId)} />;
}

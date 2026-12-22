import {createFileRoute} from '@tanstack/react-router';
import {SalesStats} from '../components/produkte/SalesStats';

export const Route = createFileRoute('/crew/produkte/$listId/statistik')({
  component: SalesStatsPage,
});

function SalesStatsPage() {
  const {listId} = Route.useParams();
  return <SalesStats productListId={Number(listId)} />;
}

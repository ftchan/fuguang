import { Page } from '../ui/components';
import { RecentNotes } from '../ui/RecentNotes';
export default function Recent() {
  return (
    <Page title="最近文档" back>
      <RecentNotes />
    </Page>
  );
}

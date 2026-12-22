import { Chat } from '../components/chat.tsx';
import { useTitle } from '../components/ui.tsx';
import { useApp, useText } from '../state.tsx';

export function Support() {
  useTitle('Support');
  const { user } = useApp();
  const { t } = useText();
  return <><h1>{t('Support')}</h1><p>{t('Write to us here. Answers appear on this page.')}</p><Chat path="/support/messages" customerId={user!.id} /></>;
}

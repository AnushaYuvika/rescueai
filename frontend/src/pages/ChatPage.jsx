import { useParams, useSearchParams } from 'react-router-dom';
import ChatWindow from '../components/ChatWindow';
import WakeBanner from '../components/WakeBanner';
import { usePageTitle } from '../hooks/usePageTitle';

// The link sent to the customer: /chat/<conversationId>?token=<secret>. It works without any login.
export default function ChatPage() {
  usePageTitle('Your delivery');
  const { id } = useParams();
  const [params] = useSearchParams();
  return (
    <div className="chat-page">
      <WakeBanner />
      <main id="main" className="chat-frame">
        <ChatWindow id={id} token={params.get('token') || ''} />
      </main>
    </div>
  );
}

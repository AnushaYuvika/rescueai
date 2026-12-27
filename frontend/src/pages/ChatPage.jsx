import { useParams, useSearchParams } from 'react-router-dom';
import ChatWindow from '../components/ChatWindow';
import WakeBanner from '../components/WakeBanner';

// The link we message to the customer: /chat/<conversationId>?token=<secret>
export default function ChatPage() {
  const { id } = useParams();
  const [params] = useSearchParams();
  return (
    <div className="chat-page">
      <WakeBanner />
      <div className="chat-frame">
        <ChatWindow id={id} token={params.get('token') || ''} />
      </div>
    </div>
  );
}

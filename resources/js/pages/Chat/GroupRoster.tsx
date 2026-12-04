import { Link } from '@inertiajs/react';
import { useEffect, useState } from 'react';
import type { SessionSignals } from '../../realtime/session';
import { errorCode, getRoster, type Roster } from '../Groups/groupApi';

interface Props {
    chatId: string;
    signals: SessionSignals;
    onRevoked: () => void;
}

export default function GroupRoster({ chatId, signals, onRevoked }: Props) {
    const [roster, setRoster] = useState<Roster>();
    const { connected, subscription, revision, isCurrentSubscription } = signals;
    const path = `/groups/${encodeURIComponent(chatId)}/members`;

    useEffect(() => {
        if (!connected || !isCurrentSubscription(subscription)) return;
        const lifetime = new AbortController();
        const current = () => !lifetime.signal.aborted && isCurrentSubscription(subscription);
        void getRoster(`/api${path}`, lifetime.signal).then((members) => {
            if (current()) setRoster(members);
        }).catch((error: unknown) => {
            if (current() && errorCode(error) === 'chat_unavailable') onRevoked();
        });
        return () => lifetime.abort();
    }, [connected, isCurrentSubscription, onRevoked, path, revision, subscription]);

    return (
        <section className="chat-panel" aria-labelledby="chat-members">
            <div className="chat-panel-head">
                <h2 id="chat-members">Участники</h2>
                {roster && <span className="chat-handle">{roster.member_handles.length}</span>}
            </div>
            <div className="chat-rail-body">
                {roster && (
                    <ul className="chat-roster">
                        {roster.member_handles.map((handle) => (
                            <li key={handle}>
                                <Link href={`/people/${encodeURIComponent(handle)}`}>{handle}</Link>
                                {handle === roster.owner_handle && <small>Владелец</small>}
                            </li>
                        ))}
                    </ul>
                )}
                <Link className="chat-tool" href={path}>Состав группы</Link>
            </div>
        </section>
    );
}

import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { apiRequest, StaleSessionError } from '../../account/api';
import { getSessionSnapshot, useSession, type Person } from '../../account/session';
import { useSessionSignals } from '../../realtime/session';

interface ChatPreview {
    seq: string;
    author: Person;
    body: string;
    created_at: string;
}

interface ChatRowBase {
    chat_id: string;
    last_message: ChatPreview | null;
}

export type ChatRow = ChatRowBase & (
    { kind: 'direct'; peer: Person } | { kind: 'group'; owner_handle: string }
);

type Status = 'waiting' | 'loading' | 'ready' | 'error';

interface Snapshot {
    status: Status;
    rows: readonly ChatRow[];
}

export interface ChatListState extends Snapshot {
    connected: boolean;
    refresh: () => void;
    revokeChat: (chatId: string) => void;
}

interface Options {
    onSnapshot?: (rows: readonly ChatRow[]) => void;
}

interface ListActions {
    refresh: () => void;
    revokeChat: (chatId: string) => void;
}

const empty: Snapshot = { rows: [], status: 'waiting' };

export function useChatList({ onSnapshot }: Options = {}): ChatListState {
    const { session, generation } = useSession();
    const channel = session?.channel_name;
    const { connected, subscription, revision, isCurrentSubscription } = useSessionSignals(session);
    const onSnapshotRef = useRef(onSnapshot);
    const actions = useRef<ListActions | null>(null);
    const [result, setResult] = useState<{ generation: number; snapshot: Snapshot } | null>(null);

    useLayoutEffect(() => {
        onSnapshotRef.current = onSnapshot;
    }, [onSnapshot]);

    useLayoutEffect(() => {
        if (!channel) {
            setResult(null);
            return;
        }

        let stopped = false;
        let pending = false;
        let active: AbortController | null = null;
        let retry: number | undefined;
        function currentSession() {
            const latest = getSessionSnapshot();
            return !stopped && latest.generation === generation && latest.session?.channel_name === channel;
        }

        function currentConnection() {
            return currentSession() && isCurrentSubscription(subscription);
        }

        function publish(update: (snapshot: Snapshot) => Snapshot) {
            setResult(previous => {
                const snapshot = previous?.generation === generation ? previous.snapshot : empty;
                return { generation, snapshot: update(snapshot) };
            });
        }

        function refresh() {
            if (!currentConnection()) {
                return;
            }
            window.clearTimeout(retry);
            pending = true;
            if (!active) {
                void read();
            }
        }

        async function read() {
            const controller = new AbortController();
            active = controller;
            pending = false;
            publish(snapshot => snapshot.status === 'ready' ? snapshot : { ...snapshot, status: 'loading' });

            try {
                const { items } = await apiRequest<{ items: ChatRow[] }>('/api/chats', { signal: controller.signal });
                if (currentConnection() && active === controller) {
                    // The HTTP snapshot already orders by time and numeric chat ID.
                    publish(() => ({ status: 'ready', rows: items }));
                    onSnapshotRef.current?.(items);
                }
            } catch (error) {
                if (!currentConnection() || active !== controller || error instanceof StaleSessionError) {
                    return;
                }
                publish(snapshot => ({ ...snapshot, status: 'error' }));
                retry = window.setTimeout(refresh, 1500);
            } finally {
                if (active === controller) {
                    active = null;
                    if (pending) {
                        refresh();
                    }
                }
            }
        }

        function revokeChat(chatId: string) {
            if (!currentSession()) {
                return;
            }
            active?.abort();
            active = null;
            publish(snapshot => ({ ...snapshot, rows: snapshot.rows.filter(row => row.chat_id !== chatId) }));
            refresh();
        }

        actions.current = { refresh, revokeChat };
        if (!connected) {
            publish(snapshot => ({ ...snapshot, status: 'waiting' }));
        }

        return () => {
            stopped = true;
            active?.abort();
            window.clearTimeout(retry);
            actions.current = null;
        };
    }, [channel, connected, generation, isCurrentSubscription, subscription]);

    useLayoutEffect(() => {
        if (connected) {
            actions.current?.refresh();
        }
    }, [channel, connected, generation, revision, subscription]);

    const refresh = useCallback(() => actions.current?.refresh(), []);
    const revokeChat = useCallback((chatId: string) => actions.current?.revokeChat(chatId), []);
    const snapshot = channel && result?.generation === generation ? result.snapshot : empty;

    return { ...snapshot, connected, refresh, revokeChat };
}

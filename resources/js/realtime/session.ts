import Echo from 'laravel-echo';
import Pusher from 'pusher-js';
import { useCallback, useEffect, useSyncExternalStore } from 'react';
import { apiRequest } from '../account/api';
import { getSessionSnapshot, type Session } from '../account/session';

interface SignalSnapshot {
    connected: boolean;
    subscription: number;
    revision: number;
}

export interface SessionSignals extends SignalSnapshot {
    isCurrentSubscription(subscription: number): boolean;
}

interface Connection {
    snapshot: SignalSnapshot;
    users: number;
    stop(): void;
}

const initial: SignalSnapshot = { connected: false, subscription: 0, revision: 0 };
const privatePrefix = 'private-';
const connections = new Map<string, Connection>();
const listeners = new Set<() => void>();
let subscriptionId = 0;

function subscribe(listener: () => void) {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
}

function openConnection(channelName: string, csrfToken: string, connection: Connection) {
    const key = import.meta.env.VITE_REVERB_APP_KEY;
    if (!channelName.startsWith(privatePrefix) || !key) return;

    const lifetime = new AbortController();
    const update = (change: Partial<SignalSnapshot>) => {
        if (lifetime.signal.aborted) return;
        connection.snapshot = { ...connection.snapshot, ...change };
        for (const listener of listeners) listener();
    };

    const secure = import.meta.env.VITE_REVERB_SCHEME === 'https'
        || (!import.meta.env.VITE_REVERB_SCHEME && location.protocol === 'https:');
    const port = Number(import.meta.env.VITE_REVERB_PORT || (secure ? 443 : 80));
    const sessionGeneration = getSessionSnapshot().generation;
    let retry: ReturnType<typeof setTimeout> | undefined;

    const client = new Pusher(key, {
        cluster: 'mt1',
        wsHost: import.meta.env.VITE_REVERB_HOST || location.hostname,
        wsPort: port,
        wssPort: port,
        forceTLS: secure,
        enabledTransports: ['ws', 'wss'],
        disableStats: true,
        channelAuthorization: {
            customHandler(params, callback) {
                const current = () => !lifetime.signal.aborted
                    && getSessionSnapshot().generation === sessionGeneration
                    && client.connection.socket_id === params.socketId;
                void apiRequest<{ auth: string }>('/broadcasting/auth', {
                    method: 'POST',
                    csrfToken,
                    body: { socket_id: params.socketId, channel_name: params.channelName },
                    signal: lifetime.signal,
                }).then((auth) => {
                    if (current()) callback(null, auth);
                }).catch(() => {
                    if (!current()) return;
                    callback(new Error('Не удалось авторизовать подписку.'), null);
                    retry = setTimeout(() => {
                        client.disconnect();
                        client.connect();
                    }, 1000);
                });
            },
        },
    });
    const echo = new Echo({ broadcaster: 'reverb', client });
    const stateChange = ({ current }: { current: string }) => {
        if (current === 'connected') return;
        clearTimeout(retry);
        if (connection.snapshot.connected) update({ connected: false });
    };
    client.connection.bind('state_change', stateChange);
    echo.private(channelName.slice(privatePrefix.length))
        .subscribed(() => update({
            connected: true,
            subscription: ++subscriptionId,
            revision: connection.snapshot.revision + 1,
        }))
        .listen('.changed', () => {
            if (connection.snapshot.connected) update({ revision: connection.snapshot.revision + 1 });
        });

    connection.stop = () => {
        lifetime.abort();
        clearTimeout(retry);
        client.connection.unbind('state_change', stateChange);
        echo.disconnect();
    };
}

export function useSessionSignals(session: Session | null): SessionSignals {
    const channelName = session?.channel_name;
    const csrfToken = session?.csrf_token;
    const read = useCallback(
        () => (channelName && connections.get(channelName)?.snapshot) || initial,
        [channelName],
    );
    const snapshot = useSyncExternalStore(subscribe, read, () => initial);
    const isCurrentSubscription = useCallback((subscription: number) => {
        const now = read();
        return getSessionSnapshot().session?.channel_name === channelName
            && now.connected && now.subscription === subscription;
    }, [channelName, read]);

    useEffect(() => {
        if (!channelName || !csrfToken) return;
        let connection = connections.get(channelName);
        if (!connection) {
            connection = { snapshot: initial, users: 0, stop: () => {} };
            connections.set(channelName, connection);
            openConnection(channelName, csrfToken, connection);
        }
        connection.users += 1;
        return () => {
            connection.users -= 1;
            if (connection.users === 0) {
                connection.stop();
                connections.delete(channelName);
            }
        };
    }, [channelName, csrfToken]);

    return { ...snapshot, isCurrentSubscription };
}

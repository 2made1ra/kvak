import { useEffect, useSyncExternalStore } from 'react';
import { randomUUID } from '../uuid';

export interface Session {
    handle: string;
    channel_name: string;
    csrf_token: string;
}

export type Person =
    | { handle: string }
    | { handle: string; display_name: string; about: string };

export interface SessionSnapshot {
    session: Session | null;
    status: 'loading' | 'authenticated' | 'anonymous' | 'error';
    generation: number;
}

const initial: SessionSnapshot = { session: null, status: 'loading', generation: 0 };
const listeners = new Set<() => void>();
const changeKey = 'kvak-session-changed';
let snapshot = initial;
let pending: { generation: number; promise: Promise<void> } | undefined;
let channel: BroadcastChannel | undefined;
let listening = false;

export function getSessionSnapshot() {
    return snapshot;
}

export function subscribeSession(listener: () => void) {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
}

function update(next: SessionSnapshot) {
    snapshot = next;
    for (const listener of listeners) listener();
}

function notifyTabs() {
    if (channel) {
        channel.postMessage('changed');
        return;
    }
    try {
        window.localStorage.setItem(changeKey, randomUUID());
    } catch {
        // Focus and restored-page checks still validate the session.
    }
}

function reset(status: 'anonymous' | 'loading') {
    update({ session: null, status, generation: snapshot.generation + 1 });
}

export function establishSession(session: Session) {
    startMonitoring();
    update({ session, status: 'authenticated', generation: snapshot.generation + 1 });
    notifyTabs();
}

export function invalidateSession() {
    if (snapshot.status === 'anonymous') return;
    reset('anonymous');
    if (typeof window !== 'undefined') {
        startMonitoring();
        notifyTabs();
    }
}

export function refreshSession(): Promise<void> {
    startMonitoring();
    const { generation } = snapshot;
    if (pending?.generation === generation) return pending.promise;

    const promise = (async () => {
        try {
            const response = await fetch('/api/session', {
                headers: { Accept: 'application/json' },
                cache: 'no-store',
                credentials: 'same-origin',
            });
            if (snapshot.generation !== generation) return;
            if (response.status === 401) {
                if (snapshot.session) invalidateSession();
                else if (snapshot.status !== 'anonymous') update({ ...snapshot, status: 'anonymous' });
                return;
            }
            if (!response.ok) throw new Error('Не удалось проверить сеанс.');
            const session: Session = await response.json();
            if (snapshot.generation !== generation) return;
            const previous = snapshot.session;
            const changed = snapshot.status !== 'loading' && previous?.channel_name !== session.channel_name;
            if (!previous || changed || previous.csrf_token !== session.csrf_token) {
                update({
                    session,
                    status: 'authenticated',
                    generation: changed ? generation + 1 : generation,
                });
            }
        } catch {
            if (snapshot.generation === generation && !snapshot.session && snapshot.status !== 'error') {
                update({ ...snapshot, status: 'error' });
            }
        } finally {
            if (pending?.generation === generation) pending = undefined;
        }
    })();
    pending = { generation, promise };
    return promise;
}

function checkAfterChange() {
    reset('loading');
    void refreshSession();
}

function startMonitoring() {
    if (listening || typeof window === 'undefined') return;
    listening = true;
    if (typeof window.BroadcastChannel === 'function') {
        try {
            channel = new window.BroadcastChannel(changeKey);
            channel.addEventListener('message', (event) => {
                if (event.data === 'changed') checkAfterChange();
            });
        } catch {
            channel = undefined;
        }
    }
    if (!channel) {
        window.addEventListener('storage', (event) => {
            if (event.key === changeKey) checkAfterChange();
        });
    }
    window.addEventListener('focus', () => void refreshSession());
    window.addEventListener('pageshow', (event) => {
        if (event.persisted) checkAfterChange();
    });
}

export function useSession() {
    useEffect(() => {
        startMonitoring();
        if (snapshot.status === 'loading') void refreshSession();
    }, []);

    return useSyncExternalStore(subscribeSession, getSessionSnapshot, () => initial);
}

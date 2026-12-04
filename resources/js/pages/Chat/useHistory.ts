import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { apiRequest, ApiError } from '../../account/api';
import { getSessionSnapshot, type Session } from '../../account/session';
import type { SessionSignals } from '../../realtime/session';
import { randomUUID } from '../../uuid';
import { compareSeq, type EarlierPage, type LatestPage, type Message, type NewerPage } from './contract';

interface PendingSend {
    operation_id: string;
    body: string;
    status: 'pending' | 'failed';
    error?: string;
}

function createHistory() {
    return {
        lifetime: new AbortController(),
        messages: new Map<string, Message>(),
        pending: new Map<string, PendingSend>(),
        displayed: null as Map<string, Message> | null,
        position: null as string | null,
        before: null as string | null,
        access: 'loading' as 'loading' | 'open' | 'unavailable' | 'revoked',
        earlier: false,
        historyError: '',
        earlierError: '',
        recovering: false,
    };
}

const pageSize = '20';
const requestTimeout = 15000;

export function useHistory(
    chatId: string,
    session: Session,
    generation: number,
    signals: SessionSignals,
    onUnavailable: () => void,
    isKnownGroup: () => boolean,
) {
    const { connected, subscription, revision, isCurrentSubscription } = signals;
    const [history] = useState(createHistory);
    const [, redraw] = useState(0);
    const endpoint = `/api/chats/${encodeURIComponent(chatId)}/messages`;
    const callbacks = useRef({ onUnavailable, isKnownGroup });
    const refresh = useRef<(() => void) | null>(null);

    useLayoutEffect(() => {
        callbacks.current = { onUnavailable, isKnownGroup };
    });
    useLayoutEffect(() => {
        history.lifetime = new AbortController();
        return () => history.lifetime.abort();
    }, [history]);

    const render = useCallback(() => redraw((previous) => previous + 1), []);
    const currentSession = useCallback(() => (
        !history.lifetime.signal.aborted && getSessionSnapshot().generation === generation
    ), [generation, history]);

    const loseAccess = useCallback(() => {
        if (history.access === 'revoked' || history.access === 'unavailable' || !currentSession()) return;
        history.access = history.displayed && callbacks.current.isKnownGroup() ? 'revoked' : 'unavailable';
        history.messages = history.displayed ?? new Map();
        history.pending.clear();
        history.lifetime.abort();
        callbacks.current.onUnavailable();
        render();
    }, [currentSession, history, render]);

    useEffect(() => {
        if (!connected || history.lifetime.signal.aborted) return;
        const lifetime = new AbortController();
        const current = () => currentSession() && !lifetime.signal.aborted && isCurrentSubscription(subscription);
        let queued = false;
        let reading = false;
        let timer: ReturnType<typeof setTimeout> | undefined;

        const read = <T,>(query: URLSearchParams) => apiRequest<T>(`${endpoint}?${query}`, {
            signal: AbortSignal.any([lifetime.signal, history.lifetime.signal, AbortSignal.timeout(requestTimeout)]),
        });

        async function pass() {
            if (reading || !current()) return;
            reading = true;
            clearTimeout(timer);
            timer = undefined;
            try {
                while (queued && current()) {
                    queued = false;
                    if (history.position === null) {
                        const page = await read<LatestPage>(new URLSearchParams({ limit: pageSize }));
                        if (!current()) return;
                        for (const item of page.items) history.messages.set(item.seq, item);
                        history.position = page.through;
                        history.before = page.next_before;
                        history.access = 'open';
                    } else {
                        let through: string | undefined;
                        do {
                            const query = new URLSearchParams({ after: history.position, limit: pageSize });
                            if (through !== undefined) query.set('through', through);
                            const page: NewerPage = await read<NewerPage>(query);
                            if (!current()) return;
                            through = page.through;
                            for (const item of page.items) history.messages.set(item.seq, item);
                            const last = page.items.at(-1);
                            if (last) history.position = last.seq;
                            else if (history.position !== through) throw new Error('История получена не полностью.');
                            history.historyError = '';
                            render();
                        } while (history.position !== through);
                    }
                    history.recovering = false;
                    history.historyError = '';
                    render();
                }
            } catch (error) {
                if (!current()) return;
                if (error instanceof ApiError && error.status === 404 && error.code === 'chat_unavailable') {
                    loseAccess();
                } else {
                    history.historyError = 'Не удалось обновить историю. Повторяем запрос.';
                    queued = true;
                    timer = setTimeout(() => { void pass(); }, 1000);
                    render();
                }
            } finally {
                reading = false;
            }
        }

        refresh.current = () => {
            queued = true;
            if (!timer) void pass();
        };
        history.recovering = history.position !== null;
        render();

        return () => {
            lifetime.abort();
            clearTimeout(timer);
            refresh.current = null;
        };
    }, [connected, currentSession, endpoint, history, isCurrentSubscription, loseAccess, render, subscription]);

    useEffect(() => {
        refresh.current?.();
    }, [connected, revision, subscription]);

    async function loadEarlier() {
        if (!history.before || history.earlier || !currentSession() || !isCurrentSubscription(subscription)) return;
        const current = () => currentSession() && isCurrentSubscription(subscription);
        const query = new URLSearchParams({ before: history.before, limit: pageSize });
        history.earlier = true;
        history.earlierError = '';
        render();
        try {
            const page = await apiRequest<EarlierPage>(`${endpoint}?${query}`, {
                signal: AbortSignal.any([history.lifetime.signal, AbortSignal.timeout(requestTimeout)]),
            });
            if (!current()) return;
            for (const item of page.items) history.messages.set(item.seq, item);
            history.before = page.next_before;
        } catch (error) {
            if (!current()) return;
            if (error instanceof ApiError && error.status === 404 && error.code === 'chat_unavailable') {
                loseAccess();
            } else {
                history.earlierError = 'Не удалось загрузить ранние сообщения.';
            }
        } finally {
            history.earlier = false;
            if (currentSession()) render();
        }
    }

    async function submit(operationId: string, body: string) {
        if (history.access !== 'open' || !currentSession()) return;
        const operation = { operation_id: operationId, body };
        history.pending.set(operationId, { ...operation, status: 'pending' });
        render();
        try {
            const { message } = await apiRequest<{ message: Message }>(endpoint, {
                method: 'POST',
                csrfToken: session.csrf_token,
                body: operation,
                signal: AbortSignal.any([history.lifetime.signal, AbortSignal.timeout(requestTimeout)]),
            });
            if (!currentSession()) return;
            history.messages.set(message.seq, message);
            history.pending.delete(operationId);
        } catch (error) {
            if (!currentSession()) return;
            if (error instanceof ApiError && error.status === 404 && error.code === 'chat_unavailable') {
                loseAccess();
                return;
            }
            let details = 'Подтверждение не получено';
            if (error instanceof ApiError) {
                details = error.code === 'operation_conflict'
                    ? 'Ключ отправки уже использован'
                    : 'Не удалось сохранить сообщение';
            }
            history.pending.set(operationId, { ...operation, status: 'failed', error: details });
        }
        render();
    }

    function markDisplayed(messages: Message[]) {
        if (history.access === 'open' && currentSession()) {
            history.displayed = new Map(messages.map((message) => [message.seq, message]));
        }
    }

    return {
        access: history.access,
        before: history.before,
        earlier: history.earlier,
        historyError: history.historyError,
        earlierError: history.earlierError,
        recovering: connected && history.recovering,
        messages: Array.from(history.messages.values()).sort((a, b) => compareSeq(a.seq, b.seq)),
        pending: Array.from(history.pending.values()),
        loseAccess,
        loadEarlier,
        markDisplayed,
        send(body: string) {
            if (!body || history.access !== 'open' || !currentSession()) return false;
            void submit(randomUUID(), body);
            return true;
        },
        retry(operationId: string) {
            const pending = history.pending.get(operationId);
            if (pending?.status === 'failed') void submit(operationId, pending.body);
        },
    };
}

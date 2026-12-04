import { router } from '@inertiajs/react';
import { useEffect, useRef, useState } from 'react';
import { openDirectChat } from '../pages/ChatList/openDirectChat';
import { ApiError, StaleSessionError } from './api';
import { getSessionSnapshot, useSession } from './session';

export default function OpenDirect({ handle, label = 'Написать' }: { handle: string; label?: string }) {
    const { session, generation } = useSession();
    const request = useRef<AbortController | null>(null);
    const [pending, setPending] = useState(false);
    const [error, setError] = useState('');
    useEffect(() => () => request.current?.abort(), []);

    async function open() {
        if (!session || request.current || getSessionSnapshot().generation !== generation) return;
        const controller = new AbortController();
        request.current = controller;
        setPending(true);
        setError('');
        try {
            const chatId = await openDirectChat(handle, session.csrf_token, controller.signal);
            if (controller.signal.aborted || getSessionSnapshot().generation !== generation) return;
            router.visit('/chats/' + chatId);
        } catch (cause) {
            if (controller.signal.aborted || cause instanceof StaleSessionError) return;
            setError(cause instanceof ApiError && cause.code === 'user_not_found'
                ? 'Пользователь не найден.'
                : 'Не удалось открыть диалог. Попробуйте ещё раз.');
        } finally {
            request.current = null;
            if (!controller.signal.aborted) setPending(false);
        }
    }

    return (
        <div className="account-action">
            <button type="button" className="account-button" onClick={open} disabled={!session || pending}>
                {pending ? 'Открываем диалог…' : label}
            </button>
            {error && <p className="account-error" role="alert">{error}</p>}
        </div>
    );
}

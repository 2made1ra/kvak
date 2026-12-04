import { Link, router } from '@inertiajs/react';
import { useState } from 'react';
import type { FormEvent } from 'react';
import { apiRequest } from '../../account/api';
import { refreshSession, useSession } from '../../account/session';
import GroupPage from './GroupPage';
import { errorCode } from './groupApi';
import { useGroupOperation } from './useGroupAccess';

function CreateGroupForm({ handle }: { handle: string }) {
    const run = useGroupOperation();
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');

    function submit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        void run(async (signal) => {
            setBusy(true);
            setError('');
            try {
                const { chat_id } = await apiRequest<{ chat_id: string }>('/api/groups', {
                    method: 'POST',
                    body: {},
                    signal,
                });
                if (!signal.aborted) {
                    router.visit(`/groups/${chat_id}/members`, {
                        replace: true,
                        onFinish: () => {
                            if (!signal.aborted) {
                                setBusy(false);
                            }
                        },
                    });
                }
            } catch (failure) {
                if (signal.aborted) {
                    return;
                }
                const code = errorCode(failure);
                if (code === 'unauthenticated' || code === 'session_changed') {
                    return;
                }
                if (code === 'csrf_failed') {
                    await refreshSession();
                }
                if (!signal.aborted) {
                    setBusy(false);
                    setError('Не удалось подтвердить создание группы. Проверьте список чатов перед повторной попыткой.');
                }
            }
        });
    }

    return (
        <div className="group-workspace">
            <section className="group-panel" aria-labelledby="create-group-heading">
                <h2 className="group-plate" id="create-group-heading">Состав новой группы</h2>
                <div className="group-panel-body">
                    <div className="group-owner-summary">
                        <strong>{handle}</strong>
                        <span className="group-role group-owner">Владелец</span>
                    </div>
                    <form className="group-form" onSubmit={submit}>
                        <p>Участников можно будет добавить после создания группы.</p>
                        <button type="submit" className="group-button group-primary" disabled={busy}>
                            {busy ? 'Создаём группу…' : 'Создать группу'}
                        </button>
                        {error && <p className="group-error" role="alert">{error}</p>}
                    </form>
                </div>
            </section>
            <Link className="group-back shell-carbon" href="/chats">К списку чатов <span aria-hidden="true">›</span></Link>
        </div>
    );
}

export default function Create() {
    const { session, generation } = useSession();

    return (
        <GroupPage title="Новая группа" status="Создание группы">
            {session && <CreateGroupForm key={generation} handle={session.handle} />}
        </GroupPage>
    );
}

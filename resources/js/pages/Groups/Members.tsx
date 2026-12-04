import { Link } from '@inertiajs/react';
import { useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { apiRequest } from '../../account/api';
import { handlePattern, profilePath } from '../../account/people';
import { refreshSession, useSession } from '../../account/session';
import GroupPage, { AccessNotice } from './GroupPage';
import { errorCode, getRoster } from './groupApi';
import type { Roster } from './groupApi';
import { useGroupOperation, useGroupRoster } from './useGroupAccess';

const memberErrors: Record<string, string> = {
    invalid_input: 'Введите полный ник, начиная с @.',
    user_not_found: 'Пользователь с таким ником не найден.',
    owner_membership_required: 'Владельца нельзя исключить из группы.',
};

interface ManagerProps {
    path: string;
    owner: string;
    onRoster: (roster: Roster) => void;
    refresh: () => void;
}

function MemberManager({ path, owner, onRoster, refresh }: ManagerProps) {
    const [method, setMethod] = useState<'PUT' | 'DELETE'>('PUT');
    const [nick, setNick] = useState('');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const [feedback, setFeedback] = useState('');
    const [refreshNeeded, setRefreshNeeded] = useState(false);
    const dialog = useRef<HTMLDialogElement>(null);
    const run = useGroupOperation();
    const adding = method === 'PUT';

    function updateMember() {
        void run(async (signal) => {
            setBusy(true);
            setError('');
            setFeedback('');
            let committed = false;
            try {
                await apiRequest<void>(`${path}/${encodeURIComponent(nick)}`, { method, signal });
                committed = true;
                const roster = await getRoster(path, signal);
                if (!signal.aborted) {
                    onRoster(roster);
                    setNick('');
                    setFeedback(adding ? `${nick} теперь в группе.` : `${nick} исключён из состава группы.`);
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
                if (['chat_unavailable', 'csrf_failed', 'not_owner'].includes(code)) {
                    if (!signal.aborted) {
                        refresh();
                    }
                    return;
                }
                if (committed) {
                    setError('Изменение сохранено. Не удалось обновить состав группы.');
                    setRefreshNeeded(true);
                } else {
                    setError(memberErrors[code] ?? 'Не удалось подтвердить изменение. Повторите попытку.');
                }
            } finally {
                if (!signal.aborted) {
                    setBusy(false);
                }
            }
        });
    }

    function submit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        setError('');
        setFeedback('');
        if (!handlePattern.test(nick)) {
            setError(memberErrors.invalid_input);
            return;
        }
        if (!adding && nick === owner) {
            setError(memberErrors.owner_membership_required);
            return;
        }
        if (adding) {
            updateMember();
        } else {
            dialog.current?.showModal();
        }
    }

    function selectMethod(next: 'PUT' | 'DELETE') {
        setMethod(next);
        setError('');
        setFeedback('');
    }

    return (
        <section className="group-panel" aria-labelledby="group-management-title">
            <h2 className="group-plate group-tool-plate" id="group-management-title">Управление</h2>
            <div className="group-panel-body">
                <div className="group-modes" role="group" aria-label="Действие с участником">
                    <button type="button" className="group-button" aria-pressed={adding} disabled={busy || refreshNeeded} onClick={() => selectMethod('PUT')}>Добавить</button>
                    <button type="button" className="group-button" aria-pressed={!adding} disabled={busy || refreshNeeded} onClick={() => selectMethod('DELETE')}>Исключить</button>
                </div>
                <form className="group-form" noValidate onSubmit={submit}>
                    <div>
                        <label className="group-label" htmlFor="group-nick">Ник пользователя</label>
                        <input
                            type="text"
                            className="group-input"
                            id="group-nick"
                            autoCapitalize="none"
                            autoComplete="off"
                            spellCheck={false}
                            placeholder="@ник"
                            disabled={busy || refreshNeeded}
                            value={nick}
                            onChange={(event) => {
                                setNick(event.target.value);
                                setError('');
                                setFeedback('');
                            }}
                            aria-describedby="group-nick-hint"
                            aria-errormessage={error && !refreshNeeded ? 'group-nick-error' : undefined}
                            aria-invalid={!!error && !refreshNeeded}
                        />
                        <p className="group-hint" id="group-nick-hint">Укажите точный ник с учётом регистра.</p>
                    </div>
                    {error && <p className="group-error" id="group-nick-error" role="alert">{error}</p>}
                    {refreshNeeded ? (
                        <button type="button" className="group-button" onClick={refresh}>Обновить состав</button>
                    ) : (
                        <button type="submit" className={`group-button ${adding ? 'group-primary' : 'group-danger'}`} disabled={busy}>
                            {busy ? 'Сохраняем…' : adding ? 'Добавить в группу' : 'Исключить из группы'}
                        </button>
                    )}
                </form>
                <p className="group-feedback" role="status">{feedback}</p>
            </div>
            <dialog ref={dialog} className="group-dialog" aria-labelledby="group-remove-title" aria-describedby="group-remove-detail">
                <h2 className="group-plate group-tool-plate" id="group-remove-title">Исключить участника?</h2>
                <div className="group-panel-body">
                    <p id="group-remove-detail">Исключить {nick} из группы?</p>
                    <div className="group-dialog-actions">
                        <form method="dialog">
                            <button type="submit" className="group-button" autoFocus>Отмена</button>
                        </form>
                        <button
                            type="button"
                            className="group-button group-danger"
                            onClick={() => {
                                dialog.current?.close();
                                updateMember();
                            }}
                        >
                            Исключить
                        </button>
                    </div>
                </div>
            </dialog>
        </section>
    );
}

interface MembersContentProps {
    roster: Roster;
    path: string;
    handle: string;
    chatId: string;
    updateRoster: (roster: Roster) => void;
    refresh: () => void;
}

function MembersContent({ roster, path, handle: viewer, chatId, updateRoster, refresh }: MembersContentProps) {
    const owner = roster.owner_handle;
    const canManage = viewer === owner;

    return (
        <div className="group-workspace">
            <section className="group-panel" aria-labelledby="group-roster-title">
                <div className="group-plate">
                    <h2 id="group-roster-title">Состав группы</h2>
                    <span className="group-count">
                        <span className="sr-only">Участников: </span>
                        {roster.member_handles.length}
                    </span>
                </div>
                <ul className="group-roster" aria-label="Участники группы">
                    {roster.member_handles.map((handle) => (
                        <li key={handle}>
                            <span className="group-avatar" aria-hidden="true">{handle[1]}</span>
                            <div className="group-member">
                                <Link href={profilePath(handle)}>{handle}</Link>
                                {handle === viewer && <span className="group-you">Вы</span>}
                            </div>
                            {handle === owner && <span className="group-role group-owner">Владелец</span>}
                        </li>
                    ))}
                </ul>
            </section>
            <aside className="group-rail" aria-label="Действия группы">
                {canManage ? (
                    <MemberManager path={path} owner={owner} onRoster={updateRoster} refresh={refresh} />
                ) : (
                    <section className="group-panel" aria-labelledby="group-read-only-title">
                        <h2 className="group-plate" id="group-read-only-title">Доступ к составу</h2>
                        <div className="group-panel-body group-read-only">
                            <strong>Только просмотр</strong>
                            <p>Добавлять и исключать участников может владелец группы <strong>{owner}</strong>.</p>
                        </div>
                    </section>
                )}
                <Link className="group-back shell-carbon" href={`/chats/${chatId}`}>К переписке <span aria-hidden="true">›</span></Link>
            </aside>
        </div>
    );
}

function GroupMembers({ chatId }: { chatId: string }) {
    const path = `/api/groups/${chatId}/members`;
    const { session, generation } = useSession();
    const { access, refresh, updateRoster } = useGroupRoster(path, session ? generation : undefined);

    return (
        <GroupPage
            title={access.status === 'ready' ? `Группа №${chatId}` : 'Состав группы'}
            chatId={chatId}
            canOpenChat={access.status === 'ready'}
            status={access.status === 'ready' ? 'Состав группы загружен' : 'Группы'}
        >
            {access.status === 'loading' && <p className="group-panel group-panel-body" role="status">Загружаем состав группы…</p>}
            {access.status === 'error' && <AccessNotice code={access.code} retry={refresh} />}
            {access.status === 'ready' && session && (
                <MembersContent
                    roster={access.roster}
                    path={path}
                    chatId={chatId}
                    updateRoster={updateRoster}
                    handle={session.handle}
                    refresh={refresh}
                />
            )}
        </GroupPage>
    );
}

export default function Members({ chat_id }: { chat_id: string }) {
    return <GroupMembers key={chat_id} chatId={chat_id} />;
}

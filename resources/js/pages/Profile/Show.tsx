import { Head, Link } from '@inertiajs/react';
import { useEffect, useRef, useState } from 'react';
import logo from '../../../images/logo.png';
import { ApiError, apiRequest, StaleSessionError } from '../../account/api';
import OpenDirect from '../../account/OpenDirect';
import { profileApiPath, profilePath } from '../../account/people';
import { refreshSession, useSession, type Person } from '../../account/session';
import AppShell from '../../layouts/AppShell';

type ProfileState = { status: 'loading' | 'missing' | 'error' } | { status: 'ready'; person: Person };

function ShareProfile({ handle }: { handle: string }) {
    const field = useRef<HTMLInputElement>(null);
    const [note, setNote] = useState('');
    const url = new URL(profilePath(handle), window.location.origin).href;

    async function copy() {
        try {
            await navigator.clipboard.writeText(url);
            setNote('Ссылка скопирована.');
        } catch {
            field.current?.focus();
            field.current?.select();
            setNote('Ссылка выделена.');
        }
    }

    return (
        <aside className="account-panel">
            <h2>Ссылка на профиль</h2>
            <div className="account-form">
                <label htmlFor="profile-url">Адрес профиля</label>
                <input id="profile-url" value={url} ref={field} readOnly onFocus={(event) => event.target.select()} />
                <button type="button" className="account-button account-secondary" onClick={copy}>Скопировать ссылку</button>
                <p role="status">{note}</p>
            </div>
        </aside>
    );
}

function Profile({ handle }: { handle: string }) {
    const { session, status } = useSession();
    const [profile, setProfile] = useState<ProfileState>({ status: 'loading' });
    const [revision, setRevision] = useState(0);

    useEffect(() => {
        if (status !== 'authenticated' && status !== 'anonymous') return;
        let request: AbortController | null = null;

        async function read() {
            request?.abort();
            const controller = new AbortController();
            request = controller;
            setProfile({ status: 'loading' });
            try {
                const person = await apiRequest<Person>(profileApiPath(handle), { access: 'public', signal: controller.signal });
                setProfile({ status: 'ready', person });
            } catch (cause) {
                if (controller.signal.aborted || cause instanceof StaleSessionError) return;
                setProfile({ status: cause instanceof ApiError && cause.status === 404 ? 'missing' : 'error' });
            }
        }

        void read();
        window.addEventListener('focus', read);
        return () => {
            window.removeEventListener('focus', read);
            request?.abort();
        };
    }, [handle, revision, status]);

    if (status === 'error' || profile.status === 'error') {
        return (
            <section className="account-notice">
                <h1>Не удалось открыть профиль</h1>
                <button type="button" className="account-button" onClick={() => {
                    if (status === 'error') void refreshSession();
                    else setRevision((previous) => previous + 1);
                }}>Повторить</button>
            </section>
        );
    }
    if (profile.status === 'missing') {
        return (
            <section className="account-notice">
                <h1>Профиль не найден</h1>
                <p>Проверьте ник в ссылке, включая регистр букв.</p>
                {session && <Link className="account-button" href="/search">Перейти к поиску</Link>}
            </section>
        );
    }
    if (profile.status !== 'ready') return <p className="account-notice" role="status">Загружаем профиль…</p>;

    const { person } = profile;
    const owner = session?.handle === person.handle;

    return (
        <>
            <section className="account-banner account-identity" aria-labelledby="profile-title">
                <img src={logo} alt="" width="64" height="64" />
                <div>
                    <p>{owner ? 'Мой профиль' : 'Профиль участника'}</p>
                    <h1 id="profile-title">{person.handle}</h1>
                </div>
                {owner ? (
                    <Link className="account-button" href="/settings">Редактировать профиль</Link>
                ) : session ? (
                    <OpenDirect handle={person.handle} label="Написать сообщение" />
                ) : (
                    <Link className="account-button" href="/login">Войти</Link>
                )}
            </section>
            <div className="account-grid">
                <section className="account-panel" aria-labelledby="profile-data">
                    <h2 id="profile-data">Личные данные</h2>
                    <div className="account-panel-content">
                        {'display_name' in person ? (
                            <dl className="account-details">
                                <div><dt>Ник</dt><dd className="account-handle">{person.handle}</dd></div>
                                <div><dt>Имя</dt><dd>{person.display_name || 'Не указано'}</dd></div>
                                <div><dt>О себе</dt><dd className="account-about">{person.about || 'Пока без описания'}</dd></div>
                            </dl>
                        ) : (
                            <div className="account-closed">
                                <h3>Профиль закрыт</h3>
                                <p>Для просмотра доступен только ник.</p>
                            </div>
                        )}
                    </div>
                </section>
                <ShareProfile handle={person.handle} />
            </div>
        </>
    );
}

export default function Show({ handle }: { handle: string }) {
    return (
        <AppShell>
            <Head title={handle} />
            <Profile key={handle} handle={handle} />
        </AppShell>
    );
}

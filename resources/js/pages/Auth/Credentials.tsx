import { Link, router, usePage } from '@inertiajs/react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import terminal from '../../../images/terminal.svg';
import { ApiError, apiRequest, StaleSessionError } from '../../account/api';
import { demoAccounts, demoPassword } from '../../account/demo';
import { handlePattern, profilePath } from '../../account/people';
import { establishSession, useSession, type Session } from '../../account/session';

interface CredentialsProps {
    registration?: boolean;
    initialHandle?: string;
}

const showDemoAccess = import.meta.env.VITE_ENABLE_DEMO_ACCESS !== 'false';

export default function Credentials({ registration = false, initialHandle = '' }: CredentialsProps) {
    const { csrf_token: csrfToken } = usePage<{ csrf_token: string }>().props;
    const { session, status } = useSession();
    const [handle, setHandle] = useState(initialHandle);
    const [password, setPassword] = useState('');
    const [demoHandle, setDemoHandle] = useState<string>(() => showDemoAccess ? demoAccounts[0].handle : '');
    const [visible, setVisible] = useState(false);
    const [pending, setPending] = useState(false);
    const [created, setCreated] = useState('');
    const [error, setError] = useState<{ field?: 'handle' | 'password'; message: string } | null>(null);
    const request = useRef<AbortController | null>(null);

    useEffect(() => () => request.current?.abort(), []);

    async function submit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        if (request.current) return;
        if (!handlePattern.test(handle)) {
            setError({ field: 'handle', message: 'Введите полный ник в допустимом формате, например @mira.' });
            return;
        }
        if (password.length === 0) {
            setError({ field: 'password', message: 'Введите пароль.' });
            return;
        }
        const controller = new AbortController();
        request.current = controller;
        setError(null);
        setPending(true);
        const options = {
            method: 'POST',
            body: { handle, password },
            csrfToken,
            access: 'public',
            signal: controller.signal,
        } as const;
        try {
            if (registration) {
                const account = await apiRequest<{ handle: string }>('/api/accounts', options);
                setCreated(account.handle);
                setPassword('');
            } else {
                const next = await apiRequest<Session>('/api/session', options);
                establishSession(next);
                router.visit('/chats', { replace: true });
            }
        } catch (cause) {
            if (controller.signal.aborted || cause instanceof StaleSessionError) return;
            if (cause instanceof ApiError && cause.code === 'handle_taken') {
                setError({ field: 'handle', message: 'Этот ник уже занят.' });
            } else if (cause instanceof ApiError && cause.code === 'invalid_credentials') {
                setError({ message: 'Неверный ник или пароль.' });
            } else if (cause instanceof ApiError && cause.code === 'csrf_failed') {
                setError({ message: 'Сеанс обновился. Отправьте форму ещё раз.' });
                router.reload({ only: ['csrf_token'] });
            } else if (cause instanceof ApiError && cause.code === 'invalid_input') {
                setError({ message: 'Проверьте ник и пароль.' });
            } else {
                setError({ message: 'Не удалось отправить форму. Попробуйте ещё раз.' });
            }
        } finally {
            request.current = null;
            if (!controller.signal.aborted) setPending(false);
        }
    }

    const heading = registration ? 'Регистрация' : 'Вход';
    const submitLabel = registration ? 'Создать аккаунт' : 'Войти';
    const asideHeading = showDemoAccess ? 'Демодоступ' : 'Нет аккаунта?';
    return (
        <>
            <div className="shell-banner-edge">
                <section className="shell-banner account-credentials-banner" aria-labelledby="account-heading">
                    <div className="shell-banner-copy">
                        <h1 id="account-heading">{heading}</h1>
                        <p>{registration ? 'Выберите свой ник и пароль.' : 'Войдите, чтобы открыть свои чаты.'}</p>
                    </div>
                    <img className="shell-banner-art" src={terminal} width="320" height="200" alt="" />
                </section>
            </div>
            {created ? (
                <section className="account-notice" aria-labelledby="created-title">
                    <h2 id="created-title">Аккаунт создан</h2>
                    <p>Войдите с ником <strong>{created}</strong> и своим паролем.</p>
                    <Link className="account-button" href={'/login?handle=' + encodeURIComponent(created)}>Перейти ко входу</Link>
                </section>
            ) : session ? (
                <section className="account-notice" aria-labelledby="signed-in-title">
                    <h2 id="signed-in-title">Вы вошли как {session.handle}</h2>
                    <Link className="account-button" href="/chats">Открыть чаты</Link>
                </section>
            ) : (
                <div className="account-grid">
                    <section className="account-panel" aria-labelledby="credential-title">
                        <h2 id="credential-title">{registration ? 'Данные аккаунта' : 'Данные для входа'}</h2>
                        <form className="account-form" onSubmit={submit} noValidate>
                            <label htmlFor="handle">Ник</label>
                            <input id="handle" name="handle" autoComplete="username" autoCapitalize="none"
                                spellCheck={false} placeholder="@mira" value={handle} required
                                aria-invalid={error?.field === 'handle'} aria-describedby={error?.field === 'handle' ? 'credentials-error' : undefined}
                                onChange={(event) => setHandle(event.target.value)} />
                            <label htmlFor="password">Пароль</label>
                            <div className="account-field-row">
                                <input id="password" name="password" type={visible ? 'text' : 'password'}
                                    autoComplete={registration ? 'new-password' : 'current-password'} value={password} required
                                    aria-invalid={error?.field === 'password'}
                                    aria-describedby={error?.field === 'password' ? 'credentials-error' : undefined}
                                    onChange={(event) => setPassword(event.target.value)} />
                                <button type="button" className="account-button account-secondary"
                                    aria-controls="password" onClick={() => setVisible(!visible)}>
                                    {visible ? 'Скрыть пароль' : 'Показать пароль'}
                                </button>
                            </div>
                            {error && <p id="credentials-error" className="account-error" role="alert">{error.message}</p>}
                            <button type="submit" className="account-button" disabled={pending || status === 'loading'}>
                                {pending ? 'Отправляем…' : submitLabel}
                            </button>
                        </form>
                    </section>
                    <aside className="account-panel">
                        <h2>{registration ? 'Правила ника' : asideHeading}</h2>
                        <div className="account-panel-content">
                            {registration ? (
                                <>
                                    <p>Начните с @, затем введите строчную латинскую букву или цифру. Дальше допустимы латинские буквы, цифры, дефис и подчёркивание.</p>
                                    <p>Регистр важен. <code>@mira</code> и <code>@miRa</code> — разные ники.</p>
                                    <Link href="/login">Уже есть аккаунт? Войти</Link>
                                </>
                            ) : (
                                <>
                                    {showDemoAccess && (
                                        <>
                                            <div className="account-form account-demo-form">
                                                <label htmlFor="demo-account">Демоаккаунт</label>
                                                <select id="demo-account" value={demoHandle} onChange={(event) => setDemoHandle(event.target.value)}>
                                                    {demoAccounts.map((account) => (
                                                        <option key={account.handle} value={account.handle}>{account.name} · {account.handle}</option>
                                                    ))}
                                                </select>
                                                <button type="button" className="account-button account-secondary" disabled={pending}
                                                    onClick={() => {
                                                        setHandle(demoHandle);
                                                        setPassword(demoPassword);
                                                        setVisible(false);
                                                        setError(null);
                                                    }}>
                                                    Подставить данные
                                                </button>
                                            </div>
                                            <a href={profilePath('@mira')} target="_blank" rel="noopener">Открыть профиль @mira в новой вкладке</a>
                                        </>
                                    )}
                                    <Link href="/register">Создать аккаунт</Link>
                                </>
                            )}
                        </div>
                    </aside>
                </div>
            )}
        </>
    );
}

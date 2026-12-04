import { Link, router, usePage } from '@inertiajs/react';
import { Fragment, useState, type ReactNode } from 'react';
import logo from '../../images/logo.png';
import { ApiError, apiRequest, StaleSessionError } from '../account/api';
import { profilePath } from '../account/people';
import { invalidateSession, refreshSession, useSession } from '../account/session';
import '../../css/account.css';

interface AppShellProps {
    children: ReactNode;
    navigation?: ReactNode;
    status?: string;
    requiresSession?: boolean;
}

export default function AppShell({ children, navigation, status, requiresSession = false }: AppShellProps) {
    const { session, status: sessionStatus, generation } = useSession();
    const { url } = usePage();
    const pathname = url.split('?')[0];
    const [logoutGeneration, setLogoutGeneration] = useState<number | null>(null);
    const [error, setError] = useState<{ generation: number; message: string } | null>(null);

    async function logout() {
        setLogoutGeneration(generation);
        setError(null);
        try {
            await apiRequest<void>('/api/session', { method: 'DELETE' });
            invalidateSession();
            router.visit('/login', { replace: true });
        } catch (cause) {
            if (cause instanceof ApiError && cause.code === 'unauthenticated') {
                router.visit('/login', { replace: true });
            } else if (!(cause instanceof StaleSessionError)) {
                setError({ generation, message: 'Не удалось выйти. Попробуйте ещё раз.' });
            }
        } finally {
            setLogoutGeneration(null);
        }
    }

    return (
        <div className="shell">
            <div className="shell-faceplate">
                <header className="shell-masthead shell-carbon">
                    <Link href={session ? '/chats' : '/'} className="shell-brand" aria-label="квак">
                        <img src={logo} width="48" height="48" alt="" />
                        <span>квак</span>
                    </Link>
                    {sessionStatus === 'loading' ? (
                        <span className="account-shell-note" role="status">Проверяем сеанс…</span>
                    ) : (
                        <nav className="account-nav" aria-label="Главное меню">
                            {session ? (
                                <>
                                    <Link href="/chats" aria-current={pathname.startsWith('/chats') ? 'page' : undefined}>
                                        Чаты
                                    </Link>
                                    <Link href="/search" aria-current={pathname === '/search' ? 'page' : undefined}>Поиск</Link>
                                    <Link href={profilePath(session.handle)} aria-label="Мой профиль">
                                        {session.handle}
                                    </Link>
                                    {pathname.startsWith('/chats') && (
                                        <a href={url} target="_blank" rel="noopener">Открыть в новой вкладке</a>
                                    )}
                                    <button type="button" onClick={logout} disabled={logoutGeneration === generation}>Выйти</button>
                                </>
                            ) : (
                                <>
                                    <Link href="/login" aria-current={pathname === '/' || pathname === '/login' ? 'page' : undefined}>
                                        Войти
                                    </Link>
                                    <Link href="/register" aria-current={pathname === '/register' ? 'page' : undefined}>
                                        Регистрация
                                    </Link>
                                </>
                            )}
                        </nav>
                    )}
                    {session && navigation}
                </header>
                <main className="shell-content">
                    {error?.generation === generation && <p className="account-notice account-error" role="alert">{error.message}</p>}
                    {requiresSession && !session ? (
                        <section className="account-notice" aria-labelledby="session-gate-title">
                            {sessionStatus === 'loading' && <h1 id="session-gate-title">Проверяем сеанс</h1>}
                            {sessionStatus === 'error' && (
                                <>
                                    <h1 id="session-gate-title">Не удалось проверить сеанс</h1>
                                    <button type="button" className="account-button" onClick={() => void refreshSession()}>
                                        Повторить
                                    </button>
                                </>
                            )}
                            {sessionStatus === 'anonymous' && (
                                <>
                                    <h1 id="session-gate-title">Требуется вход</h1>
                                    <p>Войдите в аккаунт, чтобы открыть эту страницу.</p>
                                    <Link className="account-button" href="/login">Войти</Link>
                                </>
                            )}
                        </section>
                    ) : <Fragment key={generation}>{children}</Fragment>}
                </main>
                {status && (!requiresSession || session) && (
                    <footer className="shell-status shell-carbon">
                        <span className="shell-status-light" aria-hidden="true" />
                        {status}
                    </footer>
                )}
            </div>
        </div>
    );
}

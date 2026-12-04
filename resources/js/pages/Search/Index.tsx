import { Head, Link } from '@inertiajs/react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ApiError, apiRequest, StaleSessionError } from '../../account/api';
import { demoAccounts } from '../../account/demo';
import OpenDirect from '../../account/OpenDirect';
import { handlePattern, personName, profilePath } from '../../account/people';
import { useSession, type Person } from '../../account/session';
import AppShell from '../../layouts/AppShell';

type Result =
    | { state: 'idle' | 'loading' | 'empty' }
    | { state: 'error'; message: string; invalid?: boolean }
    | { state: 'found'; person: Person };

function Search() {
    const { session } = useSession();
    const [handle, setHandle] = useState('');
    const [result, setResult] = useState<Result>({ state: 'idle' });
    const request = useRef<AbortController | null>(null);

    useEffect(() => () => request.current?.abort(), []);

    async function search(query: string) {
        request.current?.abort();
        if (!handlePattern.test(query)) {
            setResult({ state: 'error', invalid: true, message: 'Введите полный ник, например @mira.' });
            return;
        }
        const controller = new AbortController();
        request.current = controller;
        setResult({ state: 'loading' });
        try {
            const { items } = await apiRequest<{ items: Person[] }>('/api/users?handle=' + encodeURIComponent(query), {
                signal: controller.signal,
            });
            setResult(items[0] ? { state: 'found', person: items[0] } : { state: 'empty' });
        } catch (cause) {
            if (controller.signal.aborted || cause instanceof StaleSessionError) return;
            const invalid = cause instanceof ApiError && cause.code === 'invalid_input';
            setResult({ state: 'error', invalid, message: invalid
                ? 'Проверьте формат ника.'
                : 'Не удалось выполнить поиск. Попробуйте ещё раз.' });
        } finally {
            if (request.current === controller) request.current = null;
        }
    }

    function submit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        void search(handle);
    }

    return (
        <>
            <section className="account-banner" aria-labelledby="search-title">
                <h1 id="search-title">Поиск</h1>
                <p>Найдите собеседника по нику.</p>
            </section>
            <section className="account-panel account-single" aria-labelledby="search-form-title">
                <h2 id="search-form-title">Поиск по нику</h2>
                <form className="account-form" onSubmit={submit} noValidate>
                    <label htmlFor="query">Ник пользователя</label>
                    <div className="account-field-row">
                        <input id="query" name="handle" autoComplete="off" autoCapitalize="none" spellCheck={false}
                            required value={handle} placeholder="@mira" aria-describedby="search-hint"
                            aria-invalid={result.state === 'error' && result.invalid}
                            onChange={(event) => {
                                request.current?.abort();
                                setResult({ state: 'idle' });
                                setHandle(event.target.value);
                            }} />
                        <button className="account-button" type="submit">Найти</button>
                    </div>
                    <p className="account-hint" id="search-hint">Введите ник целиком. Регистр важен.</p>
                </form>
            </section>
            <section className="account-panel account-single" aria-labelledby="search-result-title">
                <h2 id="search-result-title">Результат поиска</h2>
                <div className="account-panel-content">
                    {result.state === 'found' ? (
                        <div className="account-result" aria-live="polite">
                            <div>
                                <h3>{personName(result.person)}</h3>
                                {personName(result.person) !== result.person.handle && <p className="account-handle">{result.person.handle}</p>}
                                {'about' in result.person && result.person.about && <p className="account-about">{result.person.about}</p>}
                            </div>
                            <div className="account-actions">
                                <Link className="account-button account-secondary" href={profilePath(result.person.handle)}>Открыть профиль</Link>
                                {result.person.handle !== session?.handle && <OpenDirect key={result.person.handle} handle={result.person.handle} />}
                            </div>
                        </div>
                    ) : (
                        <>
                            {result.state === 'idle' && <p>Введите полный ник и нажмите «Найти».</p>}
                            {result.state === 'loading' && <p role="status">Ищем…</p>}
                            {result.state === 'empty' && <p role="status">Совпадений нет. Проверьте полный ник, знак @ и регистр букв.</p>}
                            {result.state === 'error' && <p role="alert" className="account-error">{result.message}</p>}
                        </>
                    )}
                </div>
            </section>
            <section className="account-panel account-single" aria-labelledby="search-demo-title">
                <h2 id="search-demo-title">Быстрый поиск</h2>
                <div className="account-panel-content">
                    <div className="account-actions" role="group" aria-label="Демо-ники">
                        {demoAccounts.map((account) => (
                            <button type="button" className="account-button account-secondary account-handle"
                                key={account.handle} onClick={() => {
                                    setHandle(account.handle);
                                    void search(account.handle);
                                }}>
                                {account.handle}
                            </button>
                        ))}
                    </div>
                </div>
            </section>
        </>
    );
}

export default function Index() {
    return (
        <AppShell requiresSession>
            <Head title="Поиск" />
            <Search />
        </AppShell>
    );
}

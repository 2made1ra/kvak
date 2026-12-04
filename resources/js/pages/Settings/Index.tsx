import { Head, Link } from '@inertiajs/react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ApiError, apiRequest, StaleSessionError } from '../../account/api';
import { profileApiPath, profilePath, type Settings } from '../../account/people';
import { useSession } from '../../account/session';
import AppShell from '../../layouts/AppShell';

const visibilityLabels: Record<Settings['visibility'], string> = {
    self: 'Только мне',
    everyone: 'Всем',
    shared_groups: 'Участникам общих групп',
};
const visibilityOptions = Object.entries(visibilityLabels) as [Settings['visibility'], string][];

function SettingsForm({ initial, path }: { initial: Settings; path: string }) {
    const [saved, setSaved] = useState(initial);
    const [draft, setDraft] = useState(initial);
    const [pending, setPending] = useState(false);
    const [confirmed, setConfirmed] = useState(false);
    const [error, setError] = useState('');
    const request = useRef<AbortController | null>(null);
    useEffect(() => () => request.current?.abort(), []);

    const dirty = draft.display_name !== saved.display_name || draft.about !== saved.about ||
        draft.visibility !== saved.visibility;

    function edit(fields: Partial<Settings>) {
        setConfirmed(false);
        setError('');
        setDraft((current) => ({ ...current, ...fields }));
    }

    async function save(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        if (!dirty || request.current) return;
        const { display_name, about, visibility } = draft;
        const controller = new AbortController();
        request.current = controller;
        setPending(true);
        setConfirmed(false);
        setError('');
        try {
            const next = await apiRequest<Settings>(path, {
                method: 'PUT',
                body: { display_name, about, visibility },
                signal: controller.signal,
            });
            setSaved(next);
            setDraft(next);
            setConfirmed(true);
        } catch (cause) {
            if (controller.signal.aborted || cause instanceof StaleSessionError) return;
            setError(cause instanceof ApiError && cause.code === 'not_owner'
                ? 'Настройки доступны только владельцу профиля.'
                : 'Не удалось сохранить настройки. Попробуйте ещё раз.');
        } finally {
            request.current = null;
            if (!controller.signal.aborted) setPending(false);
        }
    }

    return (
        <div className="account-grid">
            <section className="account-panel" aria-labelledby="settings-form-title">
                <h2 id="settings-form-title">Личные данные</h2>
                <form className="account-form" onSubmit={save}>
                    <fieldset className="account-form-fields" disabled={pending}>
                        <label htmlFor="display-name">Имя</label>
                        <input id="display-name" name="display_name" value={draft.display_name}
                            onChange={(event) => edit({ display_name: event.target.value })} />
                        <label htmlFor="about">О себе</label>
                        <textarea id="about" name="about" rows={3} value={draft.about}
                            onChange={(event) => edit({ about: event.target.value })} />
                        <fieldset className="account-visibility">
                            <legend>Видимость профиля</legend>
                            {visibilityOptions.map(([value, label]) => (
                                <label className="account-choice" key={value}>
                                    <input type="radio" name="visibility" value={value} checked={draft.visibility === value}
                                        onChange={() => edit({ visibility: value })} />
                                    {label}
                                </label>
                            ))}
                        </fieldset>
                    </fieldset>
                    <div className="account-actions">
                        <button className="account-button" type="submit" disabled={pending || !dirty}>
                            {pending ? 'Сохраняем…' : 'Сохранить'}
                        </button>
                        <Link className="account-button account-secondary" href={profilePath(saved.handle)}>Закрыть</Link>
                    </div>
                    {confirmed && <p role="status">Настройки сохранены.</p>}
                    {error && <p role="alert" className="account-error">{error}</p>}
                </form>
            </section>
            <aside className="account-panel">
                <h2>Предпросмотр</h2>
                <div className="account-panel-content account-preview">
                    <div>
                        <h3>{draft.display_name || draft.handle}</h3>
                        {draft.display_name && <p className="account-handle">{draft.handle}</p>}
                    </div>
                    <dl className="account-details">
                        <div><dt>О себе</dt><dd className="account-about">{draft.about || 'Пока без описания'}</dd></div>
                        <div><dt>Видимость</dt><dd>{visibilityLabels[draft.visibility]}</dd></div>
                    </dl>
                    <Link href={profilePath(saved.handle)}>Посмотреть профиль</Link>
                </div>
            </aside>
        </div>
    );
}

function SettingsPage({ handle }: { handle: string }) {
    const path = profileApiPath(handle) + '/settings';
    const [settings, setSettings] = useState<Settings | null>(null);
    const [error, setError] = useState('');
    const [revision, setRevision] = useState(0);

    useEffect(() => {
        const controller = new AbortController();
        void (async () => {
            try {
                setSettings(await apiRequest<Settings>(path, { signal: controller.signal }));
            } catch (cause) {
                if (controller.signal.aborted || cause instanceof StaleSessionError) return;
                setError(cause instanceof ApiError && cause.code === 'not_owner'
                    ? 'Настройки доступны только владельцу профиля.'
                    : 'Не удалось загрузить настройки.');
            }
        })();
        return () => controller.abort();
    }, [path, revision]);

    return (
        <>
            <section className="account-banner" aria-labelledby="settings-title">
                <h1 id="settings-title">Настройки профиля</h1>
                <p className="account-handle">{handle}</p>
            </section>
            {settings ? <SettingsForm initial={settings} path={path} /> : error ? (
                <div className="account-notice">
                    <p role="alert" className="account-error">{error}</p>
                    <button type="button" className="account-button" onClick={() => {
                        setError('');
                        setRevision((previous) => previous + 1);
                    }}>Повторить</button>
                </div>
            ) : <p className="account-notice" role="status">Загружаем настройки…</p>}
        </>
    );
}

function OwnSettings() {
    const { session } = useSession();
    return session && <SettingsPage key={session.handle} handle={session.handle} />;
}

export default function Index() {
    return (
        <AppShell requiresSession>
            <Head title="Настройки профиля" />
            <OwnSettings />
        </AppShell>
    );
}

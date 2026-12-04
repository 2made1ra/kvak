import { Head, Link } from '@inertiajs/react';
import type { ReactNode } from 'react';
import AppShell from '../../layouts/AppShell';
import './groups.css';

interface GroupPageProps {
    title: string;
    status: string;
    chatId?: string;
    canOpenChat?: boolean;
    children: ReactNode;
}

export default function GroupPage({ title, status, chatId, canOpenChat, children }: GroupPageProps) {
    const chatPath = chatId && canOpenChat ? `/chats/${chatId}` : undefined;

    return (
        <AppShell requiresSession status={status}>
            <Head title={title} />
            <div className="group-crumb-bar">
                <nav className="group-crumbs" aria-label="Путь к странице">
                    <Link href="/chats">Чаты</Link>
                    <span aria-hidden="true">›</span>
                    {chatPath && (
                        <>
                            <Link href={chatPath}>Группа №{chatId}</Link>
                            <span aria-hidden="true">›</span>
                        </>
                    )}
                    <strong aria-current="page">{chatId ? 'Состав группы' : 'Создание группы'}</strong>
                </nav>
            </div>
            <div className="group-hero-rim">
                <section className="group-hero" aria-labelledby="group-title">
                    <h1 id="group-title">{chatPath ? <Link href={chatPath}>{title}</Link> : title}</h1>
                    <span className="group-hero-art" aria-hidden="true" />
                </section>
            </div>
            {children}
        </AppShell>
    );
}

interface AccessNoticeProps {
    code: string;
    retry: () => void;
}

export function AccessNotice({ code, retry }: AccessNoticeProps) {
    if (code === 'chat_unavailable') {
        return (
            <section className="group-panel group-panel-body group-access-notice">
                <p role="alert">Состав группы недоступен.</p>
                <Link className="group-back shell-carbon" href="/chats">К списку чатов <span aria-hidden="true">›</span></Link>
            </section>
        );
    }

    return (
        <section className="group-panel group-panel-body group-access-notice">
            <p role="alert">{code === 'session_changed' ? 'Сессия изменилась.' : 'Не удалось загрузить страницу.'}</p>
            <button className="group-button" type="button" onClick={retry}>Обновить</button>
        </section>
    );
}

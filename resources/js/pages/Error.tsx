import { Head, Link } from '@inertiajs/react';
import AppShell from '../layouts/AppShell';

interface ErrorProps {
    error: { status: number };
}

export default function Error({ error }: ErrorProps) {
    const title = error.status === 404 ? 'Страница не найдена' : 'Не удалось открыть страницу';

    return (
        <AppShell>
            <Head title={title} />
            <div className="shell-banner-edge">
                <div className="shell-banner shell-banner-error">
                    <div className="shell-banner-copy">
                        <h1>{title}</h1>
                        <Link href="/">На главную</Link>
                    </div>
                </div>
            </div>
        </AppShell>
    );
}

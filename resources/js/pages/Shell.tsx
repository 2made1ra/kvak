import { Head } from '@inertiajs/react';
import terminal from '../../images/terminal.svg';
import AppShell from '../layouts/AppShell';

export default function Shell() {
    return (
        <AppShell status="Приложение запущено">
            <Head title="Учебный чат" />
            <div className="shell-banner-edge">
                <section className="shell-banner" aria-labelledby="shell-title">
                    <div className="shell-banner-copy">
                        <h1 id="shell-title">Учебный чат</h1>
                        <p>Вход и переписка пока недоступны.</p>
                    </div>
                    <img className="shell-banner-art" src={terminal} width="320" height="200" alt="" />
                </section>
            </div>
        </AppShell>
    );
}

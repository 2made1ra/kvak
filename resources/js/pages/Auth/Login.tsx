import { Head, usePage } from '@inertiajs/react';
import AppShell from '../../layouts/AppShell';
import Credentials from './Credentials';

export default function Login() {
    const { url } = usePage();
    const handle = new URL(url, 'http://localhost').searchParams.get('handle') ?? '';
    return (
        <AppShell>
            <Head title="Вход" />
            <Credentials key={handle} initialHandle={handle} />
        </AppShell>
    );
}

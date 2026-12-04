import { Head } from '@inertiajs/react';
import AppShell from '../../layouts/AppShell';
import Credentials from './Credentials';

export default function Register() {
    return (
        <AppShell>
            <Head title="Регистрация" />
            <Credentials registration />
        </AppShell>
    );
}

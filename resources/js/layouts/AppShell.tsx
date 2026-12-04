import { Link } from '@inertiajs/react';
import type { ReactNode } from 'react';
import logo from '../../images/logo.png';

interface AppShellProps {
    children: ReactNode;
    navigation?: ReactNode;
    status?: string;
}

export default function AppShell({ children, navigation, status }: AppShellProps) {
    return (
        <div className="shell">
            <div className="shell-faceplate">
                <header className="shell-masthead shell-carbon">
                    <Link href="/" className="shell-brand">
                        <img src={logo} width="48" height="48" alt="" />
                        <span>квак</span>
                    </Link>
                    {navigation}
                </header>
                <main className="shell-content">{children}</main>
                {status && (
                    <footer className="shell-status shell-carbon">
                        <span className="shell-status-light" aria-hidden="true" />
                        {status}
                    </footer>
                )}
            </div>
        </div>
    );
}

import '../css/app.css';
import { createInertiaApp } from '@inertiajs/react';
import type { ComponentType } from 'react';

const pages = import.meta.glob<{ default: ComponentType }>([
    './pages/**/*.tsx',
    '!./pages/**/*.test.tsx',
    '!./pages/**/*.spec.tsx',
]);

void createInertiaApp({
    async resolve(name) {
        const load = pages[`./pages/${name}.tsx`];
        if (!load) {
            throw new Error(`Страница «${name}» не найдена.`);
        }
        return (await load()).default;
    },
    serverHead: true,
    title: (title) => (title ? `${title} · квак` : 'квак'),
    progress: { color: '#f68d1f' },
});

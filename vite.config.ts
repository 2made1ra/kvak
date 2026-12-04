import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import laravel from 'laravel-vite-plugin';
import { defineConfig } from 'vite-plus';

export default defineConfig({
    plugins: [
        laravel({
            input: 'resources/js/app.tsx',
            refresh: false,
            detectTls: false,
        }),
        react(),
        tailwindcss(),
    ],
    server: {
        host: 'localhost',
        watch: { ignored: ['**/storage/**'] },
    },
});

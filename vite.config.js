import { defineConfig } from 'vite';
import laravel from 'laravel-vite-plugin';

export default defineConfig({
    plugins: [
        laravel({
            input: [
                'resources/css/app.css',
                'resources/css/style_main.css',
                'resources/js/app.js',
                'resources/js/preview.js',
                'resources/js/editor/page-menu.js',
            ],
            refresh: true,
        }),
    ],
});

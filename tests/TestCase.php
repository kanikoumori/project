<?php

namespace Tests;

use Illuminate\Foundation\Testing\TestCase as BaseTestCase;
use RuntimeException;

abstract class TestCase extends BaseTestCase
{
    public function createApplication()
    {
        $app = parent::createApplication();

        if (!$app->environment('testing')) {
            throw new RuntimeException(
                'P2-05 safety guard: testing environment required.'
            );
        }

        $config = $app->make('config');

        if ($config->get('database.default') !== 'sqlite') {
            throw new RuntimeException(
                'P2-05 safety guard: only SQLite is allowed.'
            );
        }

        // Reject database URLs before Laravel resolves a connection.
        $processUrl = getenv('DB_URL');

        $configuredUrl = $config->get(
            'database.connections.sqlite.url'
        );

        foreach ([$processUrl, $configuredUrl] as $rawUrl) {
            if (
                $rawUrl !== false &&
                $rawUrl !== null &&
                $rawUrl !== ''
            ) {
                throw new RuntimeException(
                    'P2-05 safety guard: database URL is not allowed.'
                );
            }
        }

        if (
            $config->get('database.connections.sqlite.database')
                !== ':memory:'
        ) {
            throw new RuntimeException(
                'P2-05 safety guard: in-memory database required.'
            );
        }

        $connection = $app->make('db')->connection();

        if ($connection->getDriverName() !== 'sqlite') {
            throw new RuntimeException(
                'P2-05 safety guard: unexpected database driver.'
            );
        }

        if ($connection->getDatabaseName() !== ':memory:') {
            throw new RuntimeException(
                'P2-05 safety guard: in-memory database required.'
            );
        }

        $url = $connection->getConfig('url');

        if ($url !== null && $url !== '') {
            throw new RuntimeException(
                'P2-05 safety guard: database URL is not allowed.'
            );
        }

        $databases = $connection->select('PRAGMA database_list');

        foreach ($databases as $database) {
            if ($database->file !== '') {
                throw new RuntimeException(
                    'P2-05 safety guard: file-backed database detected.'
                );
            }
        }

        return $app;
    }
}

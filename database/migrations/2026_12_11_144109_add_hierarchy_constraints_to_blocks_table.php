<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

return new class extends Migration
{
    public $withinTransaction = false;

    public function up(): void
    {
        $driver = DB::connection()->getDriverName();

        if ($driver === 'pgsql') {
            DB::transaction(function () {
                DB::statement(
                    'LOCK TABLE blocks IN ACCESS EXCLUSIVE MODE'
                );

                $this->validateHierarchy('pgsql');

                DB::statement(
                    'ALTER TABLE blocks
                     ADD CONSTRAINT blocks_page_id_id_unique
                     UNIQUE (page_id, id)'
                );

                DB::statement(
                    'ALTER TABLE blocks
                     ADD CONSTRAINT blocks_page_parent_foreign
                     FOREIGN KEY (page_id, parent_id)
                     REFERENCES blocks (page_id, id)
                     ON DELETE CASCADE'
                );

                DB::statement(
                    'ALTER TABLE blocks
                     DROP CONSTRAINT blocks_parent_id_foreign'
                );

                DB::statement(
                    'ALTER TABLE blocks
                     ADD CONSTRAINT blocks_parent_not_self_check
                     CHECK (parent_id IS NULL OR parent_id <> id)'
                );

                $this->createIndexes('pgsql');
            });

            return;
        }

        if ($driver === 'sqlite') {
            $this->rebuildSqlite(true);

            return;
        }

        throw new RuntimeException(
            'Unsupported database driver: '.$driver
        );
    }

    public function down(): void
    {
        $driver = DB::connection()->getDriverName();

        if ($driver === 'pgsql') {
            DB::transaction(function () {
                DB::statement(
                    'LOCK TABLE blocks IN ACCESS EXCLUSIVE MODE'
                );

                $this->dropIndexes();

                DB::statement(
                    'ALTER TABLE blocks
                     ADD CONSTRAINT blocks_parent_id_foreign
                     FOREIGN KEY (parent_id)
                     REFERENCES blocks (id)
                     ON DELETE CASCADE'
                );

                DB::statement(
                    'ALTER TABLE blocks
                     DROP CONSTRAINT blocks_page_parent_foreign'
                );

                DB::statement(
                    'ALTER TABLE blocks
                     DROP CONSTRAINT blocks_parent_not_self_check'
                );

                DB::statement(
                    'ALTER TABLE blocks
                     DROP CONSTRAINT blocks_page_id_id_unique'
                );
            });

            return;
        }

        if ($driver === 'sqlite') {
            $this->rebuildSqlite(false);

            return;
        }

        throw new RuntimeException(
            'Unsupported database driver: '.$driver
        );
    }

    private function validateHierarchy(string $driver): void
    {
        if ($driver === 'sqlite') {
            $this->rejectRows(
                'SELECT id FROM blocks
                 WHERE settings IS NOT NULL
                   AND json_valid(settings) = 0',
                'Invalid settings JSON'
            );
        }

        $this->rejectRows(
            'SELECT child.id
             FROM blocks child
             LEFT JOIN blocks parent
                ON parent.id = child.parent_id
             WHERE child.parent_id IS NOT NULL
               AND parent.id IS NULL',
            'Missing parent reference'
        );

        $this->rejectRows(
            'SELECT child.id
             FROM blocks child
             JOIN blocks parent
                ON parent.id = child.parent_id
             WHERE child.page_id <> parent.page_id',
            'Cross-page parent reference'
        );

        $this->rejectRows(
            'SELECT id FROM blocks WHERE parent_id = id',
            'Self parent reference'
        );

        $this->rejectRows(
            "SELECT child.id
             FROM blocks child
             JOIN blocks parent
                ON parent.id = child.parent_id
             WHERE parent.type <> 'container'",
            'Invalid parent block type'
        );

        $this->rejectRows(
            'WITH RECURSIVE ancestry
                (start_id, ancestor_id) AS (
                    SELECT id, parent_id
                    FROM blocks
                    WHERE parent_id IS NOT NULL

                    UNION

                    SELECT a.start_id, b.parent_id
                    FROM ancestry a
                    JOIN blocks b
                        ON b.id = a.ancestor_id
                    WHERE b.parent_id IS NOT NULL
                )
             SELECT start_id
             FROM ancestry
             WHERE start_id = ancestor_id',
            'Circular parent reference'
        );

        $role = $this->roleExpression($driver);

        $this->rejectRows(
            "SELECT page_id
             FROM blocks
             WHERE type = 'container'
               AND {$role} IN ('header', 'footer')
             GROUP BY page_id, {$role}
             HAVING COUNT(*) > 1",
            'Duplicate layout role'
        );

        $this->rejectRows(
            "SELECT id FROM blocks
             WHERE type = 'container'
               AND {$role} IN ('header', 'footer')
               AND parent_id IS NOT NULL",
            'Nested header or footer'
        );
    }

    private function rejectRows(
        string $sql,
        string $message
    ): void {
        if (DB::selectOne($sql.' LIMIT 1') !== null) {
            throw new RuntimeException($message);
        }
    }

    private function roleExpression(string $driver): string
    {
        return $driver === 'pgsql'
            ? "(settings->>'role')"
            : "json_extract(settings, '$.role')";
    }

    private function createIndexes(string $driver): void
    {
        $role = $this->roleExpression($driver);

        DB::statement(
            "CREATE UNIQUE INDEX blocks_unique_layout_role
             ON blocks (page_id, {$role})
             WHERE type = 'container'
               AND {$role} IN ('header', 'footer')"
        );

        DB::statement(
            'CREATE INDEX blocks_parent_order_index
             ON blocks (page_id, parent_id, sort_order)'
        );

        DB::statement(
            'CREATE INDEX blocks_parent_id_index
             ON blocks (parent_id)'
        );
    }

    private function dropIndexes(): void
    {
        DB::statement(
            'DROP INDEX blocks_unique_layout_role'
        );

        DB::statement(
            'DROP INDEX blocks_parent_order_index'
        );

        DB::statement(
            'DROP INDEX blocks_parent_id_index'
        );
    }

    private function rebuildSqlite(bool $upgrade): void
    {
        $connection = DB::connection();

        if ($connection->transactionLevel() !== 0 ||
            $connection->getPdo()->inTransaction()) {
            throw new RuntimeException(
                'SQLite rebuild requires no active transaction'
            );
        }

        $originalForeignKeys = (int) DB::selectOne(
            'PRAGMA foreign_keys'
        )->foreign_keys;

        if ($originalForeignKeys !== 1) {
            throw new RuntimeException(
                'SQLite foreign keys must be enabled'
            );
        }

        try {
            DB::statement('PRAGMA foreign_keys = OFF');

            if ((int) DB::selectOne(
                'PRAGMA foreign_keys'
            )->foreign_keys !== 0) {
                throw new RuntimeException(
                    'Could not disable SQLite foreign keys'
                );
            }

            DB::transaction(function () use ($upgrade) {
                if ($upgrade) {
                    $this->validateHierarchy('sqlite');
                }

                if (DB::selectOne(
                    "SELECT name FROM sqlite_master
                     WHERE name = 'blocks_hierarchy_new'"
                ) !== null) {
                    throw new RuntimeException(
                        'Temporary rebuild table already exists'
                    );
                }

                $oldCount = DB::table('blocks')->count();

                $oldSequence = DB::table('sqlite_sequence')
                    ->where('name', 'blocks')
                    ->value('seq');

                $maxId = DB::table('blocks')->max('id');

                $sequence = max(
                    (int) $oldSequence,
                    (int) $maxId,
                    0
                );

                $constraints = $upgrade
                    ? '
                        CONSTRAINT blocks_page_id_id_unique
                            UNIQUE (page_id, id),

                        CONSTRAINT blocks_page_parent_foreign
                            FOREIGN KEY (page_id, parent_id)
                            REFERENCES blocks_hierarchy_new
                                (page_id, id)
                            ON DELETE CASCADE,

                        CONSTRAINT blocks_parent_not_self_check
                            CHECK (
                                parent_id IS NULL
                                OR parent_id <> id
                            )
                    '
                    : '
                        CONSTRAINT blocks_parent_id_foreign
                            FOREIGN KEY (parent_id)
                            REFERENCES blocks_hierarchy_new (id)
                            ON DELETE CASCADE
                    ';

                DB::statement(
                    "CREATE TABLE blocks_hierarchy_new (
                        id INTEGER PRIMARY KEY
                            AUTOINCREMENT NOT NULL,
                        page_id INTEGER NOT NULL,
                        type VARCHAR NOT NULL,
                        data TEXT,
                        sort_order INTEGER NOT NULL DEFAULT ('0'),
                        created_at DATETIME,
                        updated_at DATETIME,
                        parent_id INTEGER,
                        settings TEXT,

                        FOREIGN KEY (page_id)
                            REFERENCES pages (id)
                            ON DELETE CASCADE
                            ON UPDATE NO ACTION,

                        {$constraints}
                    )"
                );

                $columns = 'id, page_id, type, data, sort_order,
                    created_at, updated_at, parent_id, settings';

                DB::statement(
                    "INSERT INTO blocks_hierarchy_new ({$columns})
                     SELECT {$columns} FROM blocks"
                );

                if (DB::table('blocks_hierarchy_new')->count()
                    !== $oldCount) {
                    throw new RuntimeException(
                        'SQLite rebuild row count mismatch'
                    );
                }

                $this->rejectRows(
                    "SELECT {$columns} FROM blocks
                     EXCEPT
                     SELECT {$columns} FROM blocks_hierarchy_new",
                    'SQLite rebuild source data mismatch'
                );

                $this->rejectRows(
                    "SELECT {$columns} FROM blocks_hierarchy_new
                     EXCEPT
                     SELECT {$columns} FROM blocks",
                    'SQLite rebuild destination data mismatch'
                );

                DB::statement('DROP TABLE blocks');

                DB::statement(
                    'ALTER TABLE blocks_hierarchy_new
                     RENAME TO blocks'
                );

                if ($upgrade) {
                    $this->createIndexes('sqlite');
                }

                DB::table('sqlite_sequence')
                    ->whereIn('name', [
                        'blocks',
                        'blocks_hierarchy_new',
                    ])
                    ->delete();

                if ($oldSequence !== null || $oldCount > 0) {
                    DB::table('sqlite_sequence')->insert([
                        'name' => 'blocks',
                        'seq' => $sequence,
                    ]);
                }

                if (DB::table('blocks')->count() !== $oldCount) {
                    throw new RuntimeException(
                        'SQLite final row count mismatch'
                    );
                }

                if (count(DB::select(
                    'PRAGMA foreign_key_check'
                )) !== 0) {
                    throw new RuntimeException(
                        'SQLite foreign key check failed'
                    );
                }

                $integrity = DB::selectOne(
                    'PRAGMA integrity_check'
                )->integrity_check;

                if ($integrity !== 'ok') {
                    throw new RuntimeException(
                        'SQLite integrity check failed'
                    );
                }
            });
        } finally {
            DB::statement('PRAGMA foreign_keys = ON');

            if ((int) DB::selectOne(
                'PRAGMA foreign_keys'
            )->foreign_keys !== 1) {
                throw new RuntimeException(
                    'Could not restore SQLite foreign keys'
                );
            }
        }
    }
};

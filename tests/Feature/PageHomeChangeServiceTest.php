<?php

namespace Tests\Feature;

use App\Models\Page;
use App\Models\Site;
use App\Models\User;
use App\Services\PageHomeService;
use DomainException;
use Illuminate\Auth\Access\AuthorizationException;
use Illuminate\Database\Eloquent\ModelNotFoundException;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Str;
use RuntimeException;
use Tests\TestCase;

class PageHomeChangeServiceTest extends TestCase
{
    use RefreshDatabase;

    private const MAX_REVISION = 9007199254740991;

    private function createSite(
        User $owner,
        string $slug = 'home-test'
    ): Site {
        return Site::create([
            'user_id' => $owner->id,
            'title' => 'Home Test',
            'slug' => $slug,
            'status' => 'draft',
        ]);
    }

    private function createPage(
        User $owner,
        Site $site,
        string $slug
    ): Page {
        return app(PageHomeService::class)->createPage(
            $owner,
            $site,
            [
                'title' => 'Page ' . $slug,
                'slug' => $slug,
            ]
        );
    }

    private function fixture(): array
    {
        $owner = User::factory()->create();
        $site = $this->createSite($owner);

        $old = $this->createPage($owner, $site, 'old');
        $new = $this->createPage($owner, $site, 'new');

        return [$owner, $site, $old, $new];
    }

    private function change(
        User $owner,
        Site $site,
        Page $target
    ): Page {
        $currentHome = $site->pages()
            ->where('is_home', true)
            ->first();

        $currentTarget = $site->pages()
            ->whereKey($target->getKey())
            ->first();

        return app(PageHomeService::class)->changeHomePage(
            $owner,
            $site,
            $target,
            (int) ($currentTarget?->revision ?? $target->revision),
            (int) ($currentHome?->getKey() ?? $target->getKey()),
            (int) ($currentHome?->revision ?? 0)
        );
    }

    private function pageState(): array
    {
        return DB::table('pages')
            ->orderBy('id')
            ->get()
            ->map(fn ($row) => (array) $row)
            ->all();
    }

    private function publicationState(): array
    {
        return DB::table('page_publications')
            ->orderBy('id')
            ->get()
            ->map(fn ($row) => (array) $row)
            ->all();
    }

    private function setRevision(
        Page $page,
        int $revision
    ): void {
        $page->revision = $revision;

        $this->assertTrue($page->save());
    }

    private function assertHome(
        Site $site,
        Page $expected
    ): void {
        $ids = $site->pages()
            ->where('is_home', true)
            ->pluck('id')
            ->all();

        $this->assertSame([$expected->id], $ids);
    }

    private function assertRejectedWithoutChanges(
        callable $operation,
        string $exceptionClass,
        ?string $message = null
    ): void {
        $beforePages = $this->pageState();
        $beforePublications = $this->publicationState();

        try {
            $operation();

            $this->fail('Expected operation rejection.');
        } catch (\Throwable $e) {
            $this->assertInstanceOf($exceptionClass, $e);

            if ($message !== null) {
                $this->assertSame($message, $e->getMessage());
            }
        }

        $this->assertSame($beforePages, $this->pageState());
        $this->assertSame(
            $beforePublications,
            $this->publicationState()
        );
    }

    // HOME-01
    public function test_home_01_changes_home_page(): void
    {
        [$owner, $site, $old, $new] = $this->fixture();

        $result = $this->change($owner, $site, $new);

        $this->assertSame($new->id, $result->id);
        $this->assertTrue($result->is_home);
        $this->assertFalse($old->fresh()->is_home);
        $this->assertHome($site, $new);
        $this->assertSame(2, $site->pages()->count());
    }

    // HOME-02
    public function test_home_02_same_home_is_noop(): void
    {
        [$owner, $site, $old, $new] = $this->fixture();

        $before = $this->pageState();
        $updates = 0;

        Event::listen(
            'eloquent.updating: ' . Page::class,
            function () use (&$updates): void {
                $updates++;
            }
        );

        $result = $this->change($owner, $site, $old);

        $this->assertSame($old->id, $result->id);
        $this->assertSame(0, $updates);
        $this->assertSame($before, $this->pageState());
        $this->assertHome($site, $old);
    }

    // HOME-03
    public function test_home_03_increments_both_revisions(): void
    {
        [$owner, $site, $old, $new] = $this->fixture();

        $this->setRevision($old, 5);
        $this->setRevision($new, 9);

        $result = $this->change($owner, $site, $new);

        $this->assertSame(6, $old->fresh()->revision);
        $this->assertSame(10, $new->fresh()->revision);
        $this->assertSame(10, $result->revision);
    }

    // HOME-04
    public function test_home_04_preserves_third_page(): void
    {
        [$owner, $site, $old, $new] = $this->fixture();

        $third = $this->createPage($owner, $site, 'third');
        $before = $third->fresh()->getRawOriginal();

        $this->change($owner, $site, $new);

        $this->assertSame(
            $before,
            $third->fresh()->getRawOriginal()
        );

        $this->assertHome($site, $new);
    }

    // HOME-05
    public function test_home_05_preserves_other_site(): void
    {
        [$owner, $site, $old, $new] = $this->fixture();

        $other = $this->createSite($owner, 'other-site');
        $otherHome = $this->createPage($owner, $other, 'home');
        $otherPage = $this->createPage($owner, $other, 'page');

        $beforeSite = $other->fresh()->getRawOriginal();
        $beforeHome = $otherHome->fresh()->getRawOriginal();
        $beforePage = $otherPage->fresh()->getRawOriginal();

        $this->change($owner, $site, $new);

        $this->assertSame(
            $beforeSite,
            $other->fresh()->getRawOriginal()
        );

        $this->assertSame(
            $beforeHome,
            $otherHome->fresh()->getRawOriginal()
        );

        $this->assertSame(
            $beforePage,
            $otherPage->fresh()->getRawOriginal()
        );

        $this->assertHome($other, $otherHome);
    }

    // HOME-06
    public function test_home_06_rejects_non_owner(): void
    {
        [$owner, $site, $old, $new] = $this->fixture();

        $other = User::factory()->create();

        $this->assertRejectedWithoutChanges(
            fn () => $this->change($other, $site, $new),
            AuthorizationException::class
        );
    }

    // HOME-07
    public function test_home_07_rejects_missing_page(): void
    {
        [$owner, $site, $old, $new] = $this->fixture();

        $new->delete();

        $this->assertRejectedWithoutChanges(
            fn () => $this->change($owner, $site, $new),
            ModelNotFoundException::class
        );
    }

    // HOME-08
    public function test_home_08_rejects_missing_home(): void
    {
        [$owner, $site, $old, $new] = $this->fixture();

        $old->is_home = false;
        $this->assertTrue($old->save());

        $this->assertRejectedWithoutChanges(
            fn () => $this->change($owner, $site, $new),
            DomainException::class,
            'HOME_INTEGRITY_ERROR'
        );
    }

    // HOME-09
    public function test_home_09_rejects_old_revision_limit(): void
    {
        [$owner, $site, $old, $new] = $this->fixture();

        $this->setRevision($old, self::MAX_REVISION);

        $this->assertRejectedWithoutChanges(
            fn () => $this->change($owner, $site, $new),
            DomainException::class,
            'REVISION_LIMIT_REACHED'
        );
    }

    // HOME-10
    public function test_home_10_rejects_new_revision_limit(): void
    {
        [$owner, $site, $old, $new] = $this->fixture();

        $this->setRevision($new, self::MAX_REVISION);

        $this->assertRejectedWithoutChanges(
            fn () => $this->change($owner, $site, $new),
            DomainException::class,
            'REVISION_LIMIT_REACHED'
        );
    }

    // HOME-11
    public function test_home_11_accepts_revision_below_limit(): void
    {
        [$owner, $site, $old, $new] = $this->fixture();

        $this->setRevision($old, self::MAX_REVISION - 1);
        $this->setRevision($new, self::MAX_REVISION - 1);

        $this->change($owner, $site, $new);

        $this->assertSame(
            self::MAX_REVISION,
            $old->fresh()->revision
        );

        $this->assertSame(
            self::MAX_REVISION,
            $new->fresh()->revision
        );

        $this->assertHome($site, $new);
    }

    // HOME-12
    public function test_home_12_accepts_unpublished_page(): void
    {
        [$owner, $site, $old, $new] = $this->fixture();

        $this->assertSame('draft', $new->status);
        $this->assertSame(0, DB::table('page_publications')->count());

        $result = $this->change($owner, $site, $new);

        $this->assertTrue($result->is_home);
        $this->assertSame('draft', $result->status);
        $this->assertSame(0, DB::table('page_publications')->count());
    }

    // HOME-13
    public function test_home_13_preserves_publication_snapshots(): void
    {
        [$owner, $site, $old, $new] = $this->fixture();

        foreach ([$old, $new] as $page) {
            DB::table('page_publications')->insert([
                'site_id' => $site->id,
                'page_id' => $page->id,
                'published_slug' => $page->slug,
                'snapshot' => json_encode([
                    'title' => $page->title,
                    'blocks' => [],
                ], JSON_THROW_ON_ERROR),
                'source_revision' => $page->revision,
                'publication_key' => (string) Str::uuid(),
                'published_at' => '2026-12-01 10:00:00',
                'unpublished_at' => $page->id === $new->id
                    ? '2026-12-02 10:00:00'
                    : null,
                'created_at' => '2026-12-01 10:00:00',
                'updated_at' => '2026-12-02 10:00:00',
            ]);
        }

        $before = $this->publicationState();

        $this->assertCount(2, $before);

        $this->change($owner, $site, $new);

        $this->assertSame(
            $before,
            $this->publicationState()
        );

        $this->assertHome($site, $new);
    }

    // HOME-14
    public function test_home_14_rolls_back_after_old_home_update(): void
    {
        [$owner, $site, $old, $new] = $this->fixture();

        $observed = false;

        Event::listen(
            'eloquent.updated: ' . Page::class,
            function (Page $page) use ($old, &$observed): void {
                if ($page->id === $old->id && !$page->is_home) {
                    $stored = Page::query()->findOrFail($old->id);

                    $observed = !$stored->is_home
                        && $stored->revision === 1;

                    throw new RuntimeException('HOME-14 injected failure');
                }
            }
        );

        $this->assertRejectedWithoutChanges(
            fn () => $this->change($owner, $site, $new),
            RuntimeException::class,
            'HOME-14 injected failure'
        );

        $this->assertTrue($observed);
        $this->assertHome($site, $old);
    }

    // HOME-15
    public function test_home_15_rolls_back_after_new_home_update(): void
    {
        [$owner, $site, $old, $new] = $this->fixture();

        $observed = false;

        Event::listen(
            'eloquent.updated: ' . Page::class,
            function (Page $page) use ($old, $new, &$observed): void {
                if ($page->id === $new->id && $page->is_home) {
                    $storedOld = Page::query()->findOrFail($old->id);
                    $storedNew = Page::query()->findOrFail($new->id);

                    $observed = !$storedOld->is_home
                        && $storedNew->is_home
                        && $storedOld->revision === 1
                        && $storedNew->revision === 1;

                    throw new RuntimeException('HOME-15 injected failure');
                }
            }
        );

        $this->assertRejectedWithoutChanges(
            fn () => $this->change($owner, $site, $new),
            RuntimeException::class,
            'HOME-15 injected failure'
        );

        $this->assertTrue($observed);
        $this->assertHome($site, $old);
    }

    // HOME-19
    public function test_home_19_rejects_page_from_other_site(): void
    {
        [$owner, $site, $old, $new] = $this->fixture();

        $other = $this->createSite($owner, 'other-site');
        $foreign = $this->createPage($owner, $other, 'foreign');

        $this->assertRejectedWithoutChanges(
            fn () => $this->change($owner, $site, $foreign),
            ModelNotFoundException::class
        );
    }

    // HOME-20
    public function test_home_20_same_home_at_limit_is_noop(): void
    {
        [$owner, $site, $old, $new] = $this->fixture();

        $this->setRevision($old, self::MAX_REVISION);

        $before = $this->pageState();

        $result = $this->change($owner, $site, $old);

        $this->assertSame(self::MAX_REVISION, $result->revision);
        $this->assertSame($before, $this->pageState());
        $this->assertHome($site, $old);
    }

    // HOME-21
    public function test_home_21_rolls_back_when_old_save_returns_false(): void
    {
        [$owner, $site, $old, $new] = $this->fixture();

        $observed = false;

        Event::listen(
            'eloquent.updating: ' . Page::class,
            function (Page $page) use ($old, &$observed) {
                if ($page->id === $old->id && !$page->is_home) {
                    $observed = true;

                    return false;
                }

                return null;
            }
        );

        $this->assertRejectedWithoutChanges(
            fn () => $this->change($owner, $site, $new),
            DomainException::class,
            'HOME_UPDATE_FAILED'
        );

        $this->assertTrue($observed);
        $this->assertHome($site, $old);
    }

    // HOME-22
    public function test_home_22_rolls_back_when_new_save_returns_false(): void
    {
        [$owner, $site, $old, $new] = $this->fixture();

        $observed = false;

        Event::listen(
            'eloquent.updating: ' . Page::class,
            function (Page $page) use ($old, $new, &$observed) {
                if ($page->id === $new->id && $page->is_home) {
                    $storedOld = Page::query()->findOrFail($old->id);

                    $observed = !$storedOld->is_home
                        && $storedOld->revision === 1;

                    return false;
                }

                return null;
            }
        );

        $this->assertRejectedWithoutChanges(
            fn () => $this->change($owner, $site, $new),
            DomainException::class,
            'HOME_UPDATE_FAILED'
        );

        $this->assertTrue($observed);
        $this->assertHome($site, $old);
    }

    // HOME-23
    public function test_home_23_uses_current_database_revisions(): void
    {
        [$owner, $site, $old, $new] = $this->fixture();

        $staleTarget = $new->fresh();

        DB::table('pages')
            ->where('id', $old->id)
            ->update(['revision' => 4]);

        DB::table('pages')
            ->where('id', $new->id)
            ->update(['revision' => 7]);

        $this->assertSame(0, $staleTarget->revision);

        $result = $this->change($owner, $site, $staleTarget);

        $this->assertSame(5, $old->fresh()->revision);
        $this->assertSame(8, $new->fresh()->revision);
        $this->assertSame(8, $result->revision);
    }

    public function test_stale_target_revision_is_rejected(): void
    {
        [$owner, $site, $old, $new] = $this->fixture();
        $this->setRevision($new, 2);

        $this->assertRejectedWithoutChanges(
            fn () => app(PageHomeService::class)->changeHomePage(
                $owner, $site, $new, 1, $old->id, 0
            ),
            \App\Services\PageHomeRevisionException::class,
            'REVISION_CONFLICT'
        );
    }

    public function test_stale_home_revision_is_rejected(): void
    {
        [$owner, $site, $old, $new] = $this->fixture();
        $this->setRevision($old, 3);

        $this->assertRejectedWithoutChanges(
            fn () => app(PageHomeService::class)->changeHomePage(
                $owner, $site, $new, 0, $old->id, 2
            ),
            \App\Services\PageHomeRevisionException::class,
            'REVISION_CONFLICT'
        );
    }

    public function test_stale_home_id_is_rejected(): void
    {
        [$owner, $site, $old, $new] = $this->fixture();

        $this->assertRejectedWithoutChanges(
            fn () => app(PageHomeService::class)->changeHomePage(
                $owner, $site, $new, 0, $new->id, 0
            ),
            \App\Services\PageHomeRevisionException::class,
            'REVISION_CONFLICT'
        );
    }

    public function test_same_home_still_checks_revision(): void
    {
        [$owner, $site, $old, $new] = $this->fixture();
        $this->setRevision($old, 2);

        $this->assertRejectedWithoutChanges(
            fn () => app(PageHomeService::class)->changeHomePage(
                $owner, $site, $old, 1, $old->id, 2
            ),
            \App\Services\PageHomeRevisionException::class,
            'REVISION_CONFLICT'
        );
    }

    public function test_revision_conflict_precedes_revision_limit(): void
    {
        [$owner, $site, $old, $new] = $this->fixture();
        $this->setRevision($new, self::MAX_REVISION);

        $this->assertRejectedWithoutChanges(
            fn () => app(PageHomeService::class)->changeHomePage(
                $owner, $site, $new, 0, $old->id, 0
            ),
            \App\Services\PageHomeRevisionException::class,
            'REVISION_CONFLICT'
        );
    }

}

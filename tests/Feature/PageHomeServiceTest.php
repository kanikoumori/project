<?php

namespace Tests\Feature;

use App\Models\Page;
use App\Models\Site;
use App\Models\User;
use App\Services\PageHomeService;
use DomainException;
use Illuminate\Auth\Access\AuthorizationException;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Event;
use Illuminate\Validation\ValidationException;
use RuntimeException;
use Tests\TestCase;

class PageHomeServiceTest extends TestCase
{
    use RefreshDatabase;

    private function createSite(
        User $owner,
        string $slug = 'test-site'
    ): Site {
        return Site::create([
            'user_id' => $owner->id,
            'title' => 'Test Site',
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

    // SVC-01
    public function test_first_page_becomes_home(): void
    {
        $owner = User::factory()->create();
        $site = $this->createSite($owner);

        $page = $this->createPage($owner, $site, 'first');

        $this->assertTrue($page->fresh()->is_home);
        $this->assertSame(1, $site->pages()->count());
        $this->assertSame(
            1,
            $site->pages()->where('is_home', true)->count()
        );
    }

    // SVC-02
    public function test_second_page_is_not_home(): void
    {
        $owner = User::factory()->create();
        $site = $this->createSite($owner);

        $first = $this->createPage($owner, $site, 'first');
        $second = $this->createPage($owner, $site, 'second');

        $this->assertTrue($first->fresh()->is_home);
        $this->assertFalse($second->fresh()->is_home);
        $this->assertSame(2, $site->pages()->count());
        $this->assertSame(
            1,
            $site->pages()->where('is_home', true)->count()
        );
    }

    // SVC-03
    public function test_existing_home_is_preserved(): void
    {
        $owner = User::factory()->create();
        $site = $this->createSite($owner);

        $first = $this->createPage($owner, $site, 'first');
        $before = $first->fresh()->getRawOriginal();

        $second = $this->createPage($owner, $site, 'second');
        $third = $this->createPage($owner, $site, 'third');

        $this->assertSame(
            $before,
            $first->fresh()->getRawOriginal()
        );

        $this->assertFalse($second->fresh()->is_home);
        $this->assertFalse($third->fresh()->is_home);
        $this->assertSame(3, $site->pages()->count());
        $this->assertSame(
            1,
            $site->pages()->where('is_home', true)->count()
        );
    }

    // SVC-04
    public function test_home_state_is_independent_per_site(): void
    {
        $owner = User::factory()->create();

        $siteA = $this->createSite($owner, 'site-a');
        $siteB = $this->createSite($owner, 'site-b');

        $pageA = $this->createPage($owner, $siteA, 'first-a');
        $pageB = $this->createPage($owner, $siteB, 'first-b');

        $this->assertTrue($pageA->fresh()->is_home);
        $this->assertTrue($pageB->fresh()->is_home);

        $this->assertSame(
            1,
            $siteA->pages()->where('is_home', true)->count()
        );

        $this->assertSame(
            1,
            $siteB->pages()->where('is_home', true)->count()
        );
    }

    // SVC-05
    public function test_missing_home_rejects_creation(): void
    {
        $owner = User::factory()->create();
        $site = $this->createSite($owner);

        $existing = $site->pages()->create([
            'title' => 'Existing',
            'slug' => 'existing',
            'sort_order' => 0,
            'is_home' => false,
            'status' => 'draft',
        ]);

        $before = $existing->fresh()->getRawOriginal();

        try {
            $this->createPage($owner, $site, 'new');
            $this->fail('Expected home integrity exception.');
        } catch (DomainException $e) {
            $this->assertSame(
                'HOME_INTEGRITY_ERROR',
                $e->getMessage()
            );
        }

        $this->assertSame(1, $site->pages()->count());

        $this->assertSame(
            $before,
            $existing->fresh()->getRawOriginal()
        );

        $this->assertDatabaseMissing('pages', [
            'site_id' => $site->id,
            'slug' => 'new',
        ]);
    }

    // SVC-06
    public function test_duplicate_slug_is_rejected(): void
    {
        $owner = User::factory()->create();
        $site = $this->createSite($owner);

        $existing = $this->createPage(
            $owner,
            $site,
            'duplicate'
        );

        $before = $existing->fresh()->getRawOriginal();

        try {
            $this->createPage($owner, $site, 'duplicate');
            $this->fail('Expected validation exception.');
        } catch (ValidationException $e) {
            $this->assertArrayHasKey('slug', $e->errors());
        }

        $this->assertSame(1, $site->pages()->count());

        $this->assertSame(
            $before,
            $existing->fresh()->getRawOriginal()
        );
    }

    // SVC-07
    public function test_same_slug_is_allowed_on_other_site(): void
    {
        $owner = User::factory()->create();

        $siteA = $this->createSite($owner, 'site-a');
        $siteB = $this->createSite($owner, 'site-b');

        $pageA = $this->createPage($owner, $siteA, 'same');
        $pageB = $this->createPage($owner, $siteB, 'same');

        $this->assertNotSame($pageA->id, $pageB->id);
        $this->assertSame('same', $pageA->fresh()->slug);
        $this->assertSame('same', $pageB->fresh()->slug);
        $this->assertSame(1, $siteA->pages()->count());
        $this->assertSame(1, $siteB->pages()->count());
    }

    // SVC-08
    public function test_non_owner_cannot_create_page(): void
    {
        $owner = User::factory()->create();
        $other = User::factory()->create();

        $site = $this->createSite($owner);
        $existing = $this->createPage($owner, $site, 'first');

        $before = $existing->fresh()->getRawOriginal();

        try {
            $this->createPage($other, $site, 'forbidden');
            $this->fail('Expected authorization exception.');
        } catch (AuthorizationException $e) {
            $this->assertNotNull($e);
        }

        $this->assertSame(1, $site->pages()->count());

        $this->assertSame(
            $before,
            $existing->fresh()->getRawOriginal()
        );

        $this->assertDatabaseMissing('pages', [
            'site_id' => $site->id,
            'slug' => 'forbidden',
        ]);
    }

    // SVC-09
    public function test_initial_page_attributes(): void
    {
        $owner = User::factory()->create();
        $site = $this->createSite($owner);

        $page = $this->createPage(
            $owner,
            $site,
            'initial'
        )->fresh();

        $this->assertSame(0, $page->revision);
        $this->assertSame('draft', $page->status);
        $this->assertSame(0, $page->sort_order);
        $this->assertSame($site->id, $page->site_id);
        $this->assertSame('Page initial', $page->title);
        $this->assertSame('initial', $page->slug);
        $this->assertTrue($page->is_home);
    }

    // SVC-10
    public function test_creation_rolls_back_on_exception(): void
    {
        $owner = User::factory()->create();
        $site = $this->createSite($owner);

        $existing = $this->createPage($owner, $site, 'first');
        $before = $existing->fresh()->getRawOriginal();

        $insertObserved = false;

        Event::listen(
            'eloquent.created: ' . Page::class,
            function (Page $page) use (
                $site,
                &$insertObserved
            ): void {
                if (
                    $page->site_id === $site->id &&
                    $page->slug === 'rollback'
                ) {
                    $insertObserved = Page::query()
                        ->whereKey($page->id)
                        ->exists();

                    throw new RuntimeException(
                        'SVC-10 injected failure'
                    );
                }
            }
        );

        try {
            $this->createPage($owner, $site, 'rollback');
            $this->fail('Expected injected exception.');
        } catch (RuntimeException $e) {
            $this->assertSame(
                'SVC-10 injected failure',
                $e->getMessage()
            );
        }

        $this->assertTrue($insertObserved);

        $this->assertDatabaseMissing('pages', [
            'site_id' => $site->id,
            'slug' => 'rollback',
        ]);

        $this->assertSame(1, $site->pages()->count());

        $this->assertSame(
            $before,
            $existing->fresh()->getRawOriginal()
        );

        $this->assertSame(
            1,
            $site->pages()->where('is_home', true)->count()
        );
    }

// SORT-02
    public function test_sort_order_increases_on_creation(): void
    {
        $owner = User::factory()->create();
        $site = $this->createSite($owner);

        $first = $this->createPage($owner, $site, 'first');
        $second = $this->createPage($owner, $site, 'second');
        $third = $this->createPage($owner, $site, 'third');

        $this->assertSame(0, $first->fresh()->sort_order);
        $this->assertSame(1, $second->fresh()->sort_order);
        $this->assertSame(2, $third->fresh()->sort_order);

        $this->assertTrue($first->fresh()->is_home);
        $this->assertFalse($second->fresh()->is_home);
        $this->assertFalse($third->fresh()->is_home);
    }

    // SORT-03
    public function test_sort_order_uses_maximum_not_count(): void
    {
        $owner = User::factory()->create();
        $site = $this->createSite($owner);

        $first = $this->createPage($owner, $site, 'first');
        $second = $this->createPage($owner, $site, 'second');

        $second->update(['sort_order' => 5]);

        $beforeFirst = $first->fresh()->getRawOriginal();
        $beforeSecond = $second->fresh()->getRawOriginal();

        $third = $this->createPage($owner, $site, 'third');

        $this->assertSame(6, $third->fresh()->sort_order);
        $this->assertSame($beforeFirst, $first->fresh()->getRawOriginal());
        $this->assertSame($beforeSecond, $second->fresh()->getRawOriginal());
    }

    // SORT-04
    public function test_sort_order_is_independent_per_site(): void
    {
        $owner = User::factory()->create();

        $siteA = $this->createSite($owner, 'site-a');
        $siteB = $this->createSite($owner, 'site-b');

        $pageA = $this->createPage($owner, $siteA, 'first');
        $pageA->update(['sort_order' => 100]);

        $firstB = $this->createPage($owner, $siteB, 'first');
        $secondB = $this->createPage($owner, $siteB, 'second');

        $this->assertSame(0, $firstB->fresh()->sort_order);
        $this->assertSame(1, $secondB->fresh()->sort_order);
        $this->assertSame(100, $pageA->fresh()->sort_order);
    }

    // SORT-05
    public function test_sort_order_overflow_rejects_creation(): void
    {
        $owner = User::factory()->create();
        $site = $this->createSite($owner);

        $existing = $this->createPage($owner, $site, 'first');
        $existing->update(['sort_order' => 2147483646]);

        $last = $this->createPage($owner, $site, 'last');

        $this->assertSame(2147483647, $last->fresh()->sort_order);

        $beforeExisting = $existing->fresh()->getRawOriginal();
        $beforeLast = $last->fresh()->getRawOriginal();

        try {
            $this->createPage($owner, $site, 'overflow');
            $this->fail('Expected sort order validation exception.');
        } catch (ValidationException $e) {
            $this->assertArrayHasKey('sort_order', $e->errors());
        }

        $this->assertSame(2, $site->pages()->count());
        $this->assertSame($beforeExisting, $existing->fresh()->getRawOriginal());
        $this->assertSame($beforeLast, $last->fresh()->getRawOriginal());

        $this->assertDatabaseMissing('pages', [
            'site_id' => $site->id,
            'slug' => 'overflow',
        ]);

        $this->assertSame(
            1,
            $site->pages()->where('is_home', true)->count()
        );
    }
}

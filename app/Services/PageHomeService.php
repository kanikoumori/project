<?php

namespace App\Services;

use App\Models\Page;
use App\Models\Site;
use App\Models\User;
use DomainException;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Gate;
use Illuminate\Validation\ValidationException;

class PageHomeService
{
    private const MAX_REVISION = 9007199254740991;

    /**
     * Create a page while preserving the site's home-page invariant.
     */
    public function createPage(
        User $actor,
        Site $site,
        array $attributes
    ): Page {
        return DB::transaction(function () use (
            $actor,
            $site,
            $attributes
        ) {
            $lockedSite = $this->lockSite($site);

            Gate::forUser($actor)->authorize(
                'update',
                $lockedSite
            );

            $state = $this->assertHomeIntegrity($lockedSite);

            // Recheck slug uniqueness after acquiring the site lock.
            if ($lockedSite->pages()
                ->where('slug', $attributes['slug'])
                ->exists()) {
                throw ValidationException::withMessages([
                    'slug' => ['The slug is already in use.'],
                ]);
            }

            $maxSortOrder = $lockedSite->pages()->max('sort_order');

            if ($maxSortOrder !== null && (int) $maxSortOrder >= 2147483647) {
                throw ValidationException::withMessages([
                    'sort_order' => ['The sort order limit has been reached.'],
                ]);
            }

            $nextSortOrder = $maxSortOrder === null
                ? 0
                : (int) $maxSortOrder + 1;

            $page = $lockedSite->pages()->create([
                'title' => $attributes['title'],
                'slug' => $attributes['slug'],
                'sort_order' => $nextSortOrder,
                'is_home' => $state['page_count'] === 0,
                'status' => 'draft',
            ]);

            $this->assertHomeIntegrity($lockedSite);

            return $page;
        });
    }

    /**
     * Change the site's home page in one transaction.
     *
     * This service does not publish or unpublish pages.
     */
    public function changeHomePage(
        User $actor,
        Site $site,
        Page $targetPage
    ): Page {
        return DB::transaction(function () use (
            $actor,
            $site,
            $targetPage
        ) {
            $lockedSite = $this->lockSite($site);

            Gate::forUser($actor)->authorize(
                'update',
                $lockedSite
            );

            $this->assertHomeIntegrity($lockedSite);

            $target = $lockedSite->pages()
                ->whereKey($targetPage->getKey())
                ->firstOrFail();

            $currentHome = $lockedSite->pages()
                ->where('is_home', true)
                ->firstOrFail();

            $pageIds = array_values(array_unique([
                $currentHome->getKey(),
                $target->getKey(),
            ]));

            $lockedPages = $lockedSite->pages()
                ->whereIn('id', $pageIds)
                ->orderBy('id')
                ->lockForUpdate()
                ->get()
                ->keyBy('id');

            if ($lockedPages->count() !== count($pageIds)) {
                throw new DomainException('HOME_INTEGRITY_ERROR');
            }

            $oldHome = $lockedPages->get(
                $currentHome->getKey()
            );

            $newHome = $lockedPages->get(
                $target->getKey()
            );

            if (
                !($oldHome instanceof Page)
                || !($newHome instanceof Page)
                || (string) $oldHome->site_id !== (string) $lockedSite->id
                || (string) $newHome->site_id !== (string) $lockedSite->id
                || !$oldHome->is_home
            ) {
                throw new DomainException('HOME_INTEGRITY_ERROR');
            }

            Gate::forUser($actor)->authorize(
                'update',
                $oldHome
            );

            Gate::forUser($actor)->authorize(
                'update',
                $newHome
            );

            $this->assertHomeIntegrity($lockedSite);

            // Request revision checks must be added here
            // when the formal API contract is connected.

            if ($oldHome->getKey() === $newHome->getKey()) {
                return $newHome;
            }

            if ($newHome->is_home) {
                throw new DomainException('HOME_INTEGRITY_ERROR');
            }

            if (
                $oldHome->revision >= self::MAX_REVISION
                || $newHome->revision >= self::MAX_REVISION
            ) {
                throw new DomainException('REVISION_LIMIT_REACHED');
            }

            // Clear the old home first to preserve the unique index.
            $oldHome->is_home = false;
            $oldHome->revision = $oldHome->revision + 1;

            if (!$oldHome->save()) {
                throw new DomainException('HOME_UPDATE_FAILED');
            }

            $newHome->is_home = true;
            $newHome->revision = $newHome->revision + 1;

            if (!$newHome->save()) {
                throw new DomainException('HOME_UPDATE_FAILED');
            }

            $this->assertHomeIntegrity($lockedSite);

            return $newHome->refresh();
        });
    }

    /**
     * Acquire the site lock before changing page membership
     * or home-page state.
     *
     * Must be called inside a transaction.
     */
    private function lockSite(Site $site): Site
    {
        return Site::query()
            ->whereKey($site->getKey())
            ->lockForUpdate()
            ->firstOrFail();
    }

    /**
     * Verify that an empty site has no home page and that
     * a non-empty site has exactly one home page.
     *
     * The caller must hold the site lock.
     */
    private function assertHomeIntegrity(Site $site): array
    {
        $pageCount = $site->pages()->count();

        $homeCount = $site->pages()
            ->where('is_home', true)
            ->count();

        $expectedHomeCount = $pageCount === 0 ? 0 : 1;

        if ($homeCount !== $expectedHomeCount) {
            throw new DomainException('HOME_INTEGRITY_ERROR');
        }

        return [
            'page_count' => $pageCount,
            'home_count' => $homeCount,
        ];
    }
}

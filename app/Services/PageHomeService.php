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
        Page $targetPage,
        int $revision,
        int $expectedHomePageId,
        int $expectedHomeRevision
    ): Page {
        return DB::transaction(function () use (
            $actor,
            $site,
            $targetPage,
            $revision,
            $expectedHomePageId,
            $expectedHomeRevision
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

            foreach ([$oldHome, $newHome] as $page) {
                $id = $page->getKey();

                if (
                    !is_int($id)
                    || $id < 1
                    || $id > self::MAX_REVISION
                    || !is_int($page->revision)
                    || $page->revision < 0
                    || $page->revision > self::MAX_REVISION
                ) {
                    throw new DomainException('HOME_INTEGRITY_ERROR');
                }
            }

            $revisionError = static fn (
                string $code,
                Page $page
            ): PageHomeRevisionException =>
                new PageHomeRevisionException($code, [
                    'page_id' => $page->getKey(),
                    'current_revision' => $page->revision,
                    'current_home_page_id' => $oldHome->getKey(),
                    'current_home_revision' => $oldHome->revision,
                    'target_page_id' => $newHome->getKey(),
                    'target_revision' => $newHome->revision,
                ]);

            if ($oldHome->getKey() !== $expectedHomePageId) {
                throw $revisionError(
                    'REVISION_CONFLICT',
                    $oldHome
                );
            }

            if ($newHome->revision !== $revision) {
                throw $revisionError(
                    'REVISION_CONFLICT',
                    $newHome
                );
            }

            if ($oldHome->revision !== $expectedHomeRevision) {
                throw $revisionError(
                    'REVISION_CONFLICT',
                    $oldHome
                );
            }

            // A valid same-home request does not change revision.
            if ($oldHome->getKey() === $newHome->getKey()) {
                return $newHome;
            }

            if ($newHome->is_home) {
                throw new DomainException('HOME_INTEGRITY_ERROR');
            }

            if ($newHome->revision >= self::MAX_REVISION) {
                throw $revisionError(
                    'REVISION_LIMIT_REACHED',
                    $newHome
                );
            }

            if ($oldHome->revision >= self::MAX_REVISION) {
                throw $revisionError(
                    'REVISION_LIMIT_REACHED',
                    $oldHome
                );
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
     * Delete a page while preserving the home-page invariant.
     */
    public function deletePage(
        User $actor,
        Page $targetPage,
        int $revision
    ): array {
        return DB::transaction(function () use (
            $actor,
            $targetPage,
            $revision
        ) {
            $lockedSite = Site::query()
                ->whereKey($targetPage->site_id)
                ->lockForUpdate()
                ->firstOrFail();

            Gate::forUser($actor)->authorize(
                'update',
                $lockedSite
            );

            $this->assertHomeIntegrity($lockedSite);

            $target = $lockedSite->pages()
                ->whereKey($targetPage->getKey())
                ->firstOrFail();

            $home = $lockedSite->pages()
                ->where('is_home', true)
                ->firstOrFail();

            $successor = null;

            if ($target->getKey() === $home->getKey()) {
                $successor = $lockedSite->pages()
                    ->where('id', '<>', $target->getKey())
                    ->orderByRaw(
                        'CASE WHEN created_at IS NULL THEN 1 ELSE 0 END'
                    )
                    ->orderBy('created_at')
                    ->orderBy('id')
                    ->first();
            }

            $ids = array_values(array_unique(array_filter([
                $target->getKey(),
                $home->getKey(),
                $successor?->getKey(),
            ], fn ($id) => $id !== null)));

            $lockedPages = $lockedSite->pages()
                ->whereIn('id', $ids)
                ->orderBy('id')
                ->lockForUpdate()
                ->get()
                ->keyBy('id');

            if ($lockedPages->count() !== count($ids)) {
                throw new DomainException('HOME_INTEGRITY_ERROR');
            }

            $lockedTarget = $lockedPages->get(
                $target->getKey()
            );

            $lockedHome = $lockedPages->get(
                $home->getKey()
            );

            $nextHome = $successor === null
                ? null
                : $lockedPages->get($successor->getKey());

            if (
                !($lockedTarget instanceof Page)
                || !($lockedHome instanceof Page)
                || !$lockedHome->is_home
                || ($successor !== null
                    && !($nextHome instanceof Page))
            ) {
                throw new DomainException('HOME_INTEGRITY_ERROR');
            }

            $this->assertHomeIntegrity($lockedSite);

            Gate::forUser($actor)->authorize(
                'delete',
                $lockedTarget
            );

            if ($lockedTarget->revision !== $revision) {
                return [
                    'success' => false,
                    'code' => 'REVISION_CONFLICT',
                    'message' => 'The page has already been updated.',
                    'current_revision' => $lockedTarget->revision,
                ];
            }

            if ($lockedTarget->revision >= self::MAX_REVISION) {
                return [
                    'success' => false,
                    'code' => 'REVISION_LIMIT_REACHED',
                    'message' => 'The revision limit has been reached.',
                    'current_revision' => $lockedTarget->revision,
                ];
            }

            $publication = $lockedTarget->publication()
                ->lockForUpdate()
                ->first();

            if (
                $publication !== null
                && $publication->unpublished_at === null
            ) {
                return [
                    'success' => false,
                    'code' => 'PAGE_IS_PUBLISHED',
                    'message' => 'Unpublish the page before deleting it.',
                ];
            }

            if ($nextHome !== null) {
                Gate::forUser($actor)->authorize(
                    'update',
                    $nextHome
                );

                if ($nextHome->revision >= self::MAX_REVISION) {
                    return [
                        'success' => false,
                        'code' => 'REVISION_LIMIT_REACHED',
                        'message' => 'The successor revision limit has been reached.',
                        'page_id' => $nextHome->getKey(),
                        'current_revision' => $nextHome->revision,
                    ];
                }
            }

            $deletedId = $lockedTarget->getKey();

            $homeId = $lockedTarget->is_home
                ? $nextHome?->getKey()
                : $lockedHome->getKey();

            foreach ([$deletedId, $homeId] as $id) {
                if (
                    $id !== null
                    && (!is_int($id)
                        || $id < 1
                        || $id > self::MAX_REVISION)
                ) {
                    throw new DomainException(
                        'INVALID_PAGE_RESPONSE_ID'
                    );
                }
            }

            // Delete the previous home before promoting its successor.
            if (!$lockedTarget->delete()) {
                throw new DomainException('PAGE_DELETE_FAILED');
            }

            if ($nextHome !== null) {
                $nextHome->is_home = true;
                $nextHome->revision++;

                if (!$nextHome->save()) {
                    throw new DomainException('HOME_UPDATE_FAILED');
                }
            }

            $this->assertHomeIntegrity($lockedSite);

            return [
                'success' => true,
                'deleted_page_id' => $deletedId,
                'home_page_id' => $homeId,
            ];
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

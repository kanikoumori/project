<x-app-layout>

    <div class="max-w-7xl mx-auto p-8">

        {{-- タイトル --}}
        <div class="flex justify-between items-center mb-8">

            <h1 class="text-3xl font-bold">
                ページ管理
            </h1>   

            <button     
                onclick="openPageModal()"
                class="bg-blue-600 text-white px-4 py-2 rounded hover:bg-blue-700">
                + 新規ページ作成
            </button>

        </div>

        {{-- ページ一覧 --}}
        <div id="page-list-container" class="space-y-6">

            @forelse($pages as $page)

                {{-- 削除可能状態の判定 --}}
                @php
                    $publicationStatus = data_get($page, 'publication.status');

                    $publicationKnown = in_array(
                        $publicationStatus,
                        ['never_published', 'published', 'unpublished'],
                        true
                    );

                    $publicationDeleteAllowed = in_array(
                        $publicationStatus,
                        ['never_published', 'unpublished'],
                        true
                    );

                    $pageRevision = data_get($page, 'revision');
                    $revisionAvailable = $pageRevision !== null && $pageRevision !== '';

                    $deleteAllowed = $publicationKnown
                        && $publicationDeleteAllowed
                        && $revisionAvailable;
                @endphp

                <div
                    data-page-card
                    data-page-id="{{ $page->id }}"
                    class="bg-white rounded-lg shadow p-6 hover:shadow-lg transition cursor-pointer"
                    onclick="location.href='{{ route('editor.show', $page->id) }}'">

                    <div class="flex justify-between items-start">

                        <div>


                            <div class="flex items-center gap-2 mb-2">

                                <h2 class="text-xl font-semibold">
                                    {{ $page->title }}
                                </h2>

                                <span
                                    data-home-badge
                                    @if (!$page->is_home) hidden @endif
                                    class="{{ $page->is_home ? 'inline-block' : 'hidden' }} px-2 py-1 text-xs bg-blue-100 text-blue-700 rounded">
                                    トップページ
                                </span>

                            </div>

                            <p class="text-gray-500 mb-2">
                                slug : {{ $page->slug }}
                            </p>

                            <p class="text-sm text-gray-400">
                                更新日 : {{ $page->updated_at }}
                            </p>

                        </div>

                            @if ($publicationStatus === 'published')
                                <span data-publication-badge class="inline-block px-3 py-1 text-sm bg-green-100 text-green-700 rounded">
                                    公開済み
                                </span>
                            @elseif (in_array($publicationStatus, ['never_published', 'unpublished'], true))
                                <span data-publication-badge class="inline-block px-3 py-1 text-sm bg-yellow-100 text-yellow-700 rounded">
                                    未公開
                                </span>
                            @else
                                <span data-publication-badge class="inline-block px-3 py-1 text-sm bg-gray-100 text-gray-600 rounded">
                                    状態不明
                                </span>
                            @endif

                    </div>

                    <div class="flex gap-2 mt-4">

                        <button
                            type="button"
                            data-page-home
                            data-page-id="{{ $page->id }}"
                            data-page-title="{{ $page->title ?? '' }}"
                            @if ($page->is_home) hidden @endif
                            disabled
                            title="ページ一覧の最新情報を確認しています"
                            onclick="event.stopPropagation(); openHomeModal(
                                @js($page->id),
                                @js($page->title ?? '未設定')
                            )"
                            class="bg-gray-300 text-gray-500 px-3 py-1 rounded cursor-not-allowed">
                            TOPに設定
                        </button>

                        <button
                            onclick="event.stopPropagation(); openEditModal(
                                @js($page->id),
                                @js($page->title ?? ''),
                                @js($page->slug ?? ''),
                                @js($page->revision ?? null)
                            )"
                            class="bg-green-500 text-white px-3 py-1 rounded hover:bg-green-600">

                            編集

                        </button>

                        <button
                        type="button"
                        data-page-delete
                        data-page-id="{{ $page->id }}"
                        data-page-title="{{ $page->title ?? '未設定' }}"
                        data-page-revision=""
                        data-page-publication=""
                        onclick="event.stopPropagation(); openDeleteModalFromButton(this)"
                        @if (!$deleteAllowed)
                            disabled
                            title="公開状態またはrevisionを確認できないため削除できません"
                        @endif
                        class="bg-red-500 text-white px-3 py-1 rounded
                            {{ $deleteAllowed ? 'hover:bg-red-600' : 'opacity-50 cursor-not-allowed' }}">

                        削除

                    </button>

                    </div>

                </div>

            @empty

                <div class="bg-white rounded-lg shadow p-6 text-center">
                    <p class="text-gray-500 text-lg">
                        作成されたページはありません
                    </p>

                <p class="text-sm text-gray-400 mt-2">
                    「新規ページ作成」から最初のページを作成してください
                </p>
            </div>

            @endforelse

        </div>

    </div>

<!-- 新規ページ作成モーダル -->

<!-- 編集モーダル -->
<div
    id="editModal"
    onclick="closeEditModal()"
    class="hidden fixed inset-0 bg-black/50 items-center justify-center z-50">

    <div
        onclick="event.stopPropagation()"
        class="bg-white rounded-lg shadow-lg w-full max-w-md p-6">

        <h2 class="text-2xl font-bold mb-4">
            ページ編集
        </h2>

        <form id="editPageForm">
            <input type="hidden" id="editPageId">


            <div
                id="editErrorMessage"
                class="hidden text-red-600 text-sm mb-4">
            </div>

            <div class="mb-4">

                <label for="editTitle" class="block mb-1">
                    ページ名
                </label>

                <input
                    id="editTitle"
                    type="text"
                    class="w-full border rounded p-2">

            </div>

            <div class="mb-4">

                <label for="editSlug" class="block mb-1">
                    slug
                </label>

                <input
                    id="editSlug"
                    type="text"
                    class="w-full border rounded p-2">

            </div>

            <div class="flex justify-end gap-2">

                <button
                    type="button"
                    onclick="closeEditModal()"
                    class="bg-gray-300 px-4 py-2 rounded">

                    キャンセル

                </button>

                <button
                    type="submit"
                    class="bg-indigo-600 text-white px-4 py-2 rounded">

                    保存

                </button>

            </div>

        </form>

    </div>

</div>
<!-- 削除モーダル -->
<div
    id="deleteModal"
    onclick="closeDeleteModal()"
    class="hidden fixed inset-0 bg-black/50 items-center justify-center z-50">

    <div
        onclick="event.stopPropagation()"
        class="bg-white rounded-lg shadow-lg w-full max-w-md p-6">

        <h2 class="text-xl font-bold text-red-600 mb-3">
            ページ削除
        </h2>

        <p class="text-gray-600 mb-4">
            このページを削除してもよろしいですか？
        </p>

        <p class="text-sm text-gray-400 mb-6">
            対象: <span id="deleteTargetTitle"></span>
        </p>

        <div
            id="deleteErrorMessage"
            class="hidden text-red-600 text-sm mb-4">
        </div>

        <div class="flex justify-end gap-2">

            <button
                type="button"
                onclick="closeDeleteModal()"
                class="bg-gray-300 px-4 py-2 rounded">

                キャンセル
            </button>

            <button
                type="button"
                onclick="confirmDelete()"
                class="bg-red-600 text-white px-4 py-2 rounded">

                削除
            </button>

        </div>

    </div>
</div>


<!-- トップページ設定モーダル -->
<div
    id="homeModal"
    onclick="closeHomeModal()"
    class="hidden fixed inset-0 bg-black/50 items-center justify-center z-50">

    <div
        onclick="event.stopPropagation()"
        class="bg-white rounded-lg shadow-lg w-full max-w-md p-6">

        <h2 class="text-xl font-bold mb-4">
            トップページ設定
        </h2>

        <p class="text-gray-700 mb-4">
            設定対象：
            <span id="homeTargetTitle"></span>
        </p>

        <div
            id="homeChangeNotice"
            class="bg-gray-50 rounded p-3 text-sm text-gray-600 mb-6">
            P-01で最新のページ一覧を確認してからTOPを変更します。
        </div>

        <div class="flex justify-end gap-2">

            <button
                type="button"
                onclick="closeHomeModal()"
                class="bg-gray-300 px-4 py-2 rounded">

                閉じる

            </button>

            <button
                id="confirmHomeButton"
                type="button"
                onclick="confirmHomeChange()"
                disabled
                title="ページ一覧の最新情報を確認しています"
                class="bg-gray-300 text-gray-500 px-4 py-2 rounded cursor-not-allowed">
                TOPを変更
            </button>

        </div>

    </div>

</div>

<div
    id="pageModal"
    onclick="closePageModal()"
    class="hidden fixed inset-0 bg-black/50 items-center justify-center z-50">

    <div
        onclick="event.stopPropagation()"
        class="bg-white rounded-lg shadow-lg w-full max-w-md p-6">

        <h2 class="text-2xl font-bold mb-4">
            新規ページ作成
        </h2>

        <form id="createPageForm">

            <div class="mb-4">

                <label for="pageTitle" class="block mb-1">
                    ページ名
                </label>

                <input
                    id="pageTitle"
                    name="title"
                    type="text"
                    class="w-full border rounded p-2"
                    placeholder="TOPページ">

            </div>

            <div class="mb-4">

                <label for="pageSlug" class="block mb-1">
                    slug
                </label>

                <input
                    id="pageSlug"
                    name="slug"
                    type="text"
                    class="w-full border rounded p-2"
                    placeholder="home">

            </div>

            <div class="flex justify-end gap-2">

                <button
                    id="createCancelButton"
                    type="button"
                    onclick="closePageModal()"
                    class="bg-gray-300 px-4 py-2 rounded">
                    キャンセル
                </button>

                <button
                    id="createPageSubmitButton"
                    type="submit"
                    class="bg-blue-600 text-white px-4 py-2 rounded">

                    作成

                </button>

            </div>

        </form>

    </div>

</div>
{{-- TODO: JS肥大化時は resources/js/pages へ移動 --}}
<script>
const pageListUrl = @js(route('pages.index', $site));
let deleteTarget = null;
let deleteTargetRevision = null;
let deleteTargetPublication = null;
let deleteResultUnknown = false;
let deleteRetryBlocked = false;
let deleteRequestInProgress = false;

let homeTarget = null;
let homeRequestInProgress = false;
let homeResultUnknown = false;
let homeRetryBlocked = false;

// P-01で検証済みの最新ページ情報
let currentPageMap = new Map();
let currentHomePageId = null;
let currentHomeRevision = null;
let pageListVerified = false;
let editTargetRevision = null;

let editRequestInProgress = false;
let editResultUnknown = false;
let editRetryBlocked = false;

let createRequestInProgress = false;
let createResultUnknown = false;
let createRetryBlocked = false;

// P-01の公開状態・revisionを画面へ反映
function failClosedPageList(message) {
    document.querySelectorAll('[data-page-delete]').forEach((button) => {
        button.disabled = true;
        button.title = 'ページ一覧の最新情報を確認できないため削除できません';
        button.classList.add('opacity-50', 'cursor-not-allowed');
        button.classList.remove('hover:bg-red-600');
    });

    document.querySelectorAll('[data-publication-badge]').forEach((badge) => {
        badge.textContent = '状態不明';
        badge.className =
            'inline-block px-3 py-1 text-sm bg-gray-100 text-gray-600 rounded';
    });

    document.querySelectorAll('[data-page-home]').forEach((button) => {
        button.disabled = true;
        button.title = 'ページ一覧の最新情報を確認できないためTOPを変更できません';
        button.className =
            'bg-gray-300 text-gray-500 px-3 py-1 rounded cursor-not-allowed';
    });

    document.querySelectorAll('[data-home-badge]').forEach((badge) => {
        badge.hidden = false;
        badge.textContent = '状態不明';
        badge.className =
            'inline-block px-2 py-1 text-xs bg-gray-100 text-gray-600 rounded';
    });

    pageListVerified = false;
    currentPageMap = new Map();
    currentHomePageId = null;
    currentHomeRevision = null;

    const confirmHomeButton = document.getElementById('confirmHomeButton');

    if (confirmHomeButton) {
        confirmHomeButton.disabled = true;
        confirmHomeButton.title = '最新のページ一覧を確認できません';
    }

    const container = document.getElementById('page-list-container');

    if (container) {
        let notice = document.getElementById('page-list-error');

        if (!notice) {
            notice = document.createElement('p');
            notice.id = 'page-list-error';
            notice.className = 'text-red-600 text-sm';
            container.prepend(notice);
        }

        notice.textContent = message ||
            'ページ一覧を取得できませんでした。再読み込みして確認してください。';
    }
}

async function refreshPageList(deletedPageId = null, expectedHomePageId = null) {
    try {
        const deletionRefresh =
            deletedPageId !== null ||
            expectedHomePageId !== null;

        if (
            deletionRefresh &&
            (
                !Number.isSafeInteger(deletedPageId) ||
                deletedPageId <= 0 ||
                !(
                    expectedHomePageId === null ||
                    (
                        Number.isSafeInteger(expectedHomePageId) &&
                        expectedHomePageId > 0
                    )
                )
            )
        ) {
            throw new Error('削除後の一覧更新引数が不正です。');
        }

        const response = await fetch(pageListUrl, {
            method: 'GET',
            credentials: 'same-origin',
            headers: {
                'Accept': 'application/json'
            }
        });

        if (response.status !== 200) {
            throw new Error('P-01の取得に失敗しました。HTTP ' + response.status);
        }

        const pages = await response.json();

        if (!Array.isArray(pages)) {
            throw new Error('P-01の応答が配列ではありません。');
        }

        const pageMap = new Map();

        for (const page of pages) {
            if (
                page === null ||
                typeof page !== 'object' ||
                Array.isArray(page) ||
                typeof page.id !== 'number' ||
                !Number.isSafeInteger(page.id) ||
                page.id <= 0 ||
                typeof page.revision !== 'number' ||
                !Number.isSafeInteger(page.revision) ||
                page.revision < 0 ||
                typeof page.is_home !== 'boolean'
            ) {
                throw new Error('P-01に不正なページ情報があります。');
            }

            const publication = page.publication;

            if (
                publication === null ||
                typeof publication !== 'object' ||
                Array.isArray(publication) ||
                !['never_published', 'published', 'unpublished']
                    .includes(publication.status) ||
                !(publication.published_slug === null ||
                    typeof publication.published_slug === 'string') ||
                !(publication.public_url === null ||
                    typeof publication.public_url === 'string') ||
                !(publication.source_revision === null ||
                    (typeof publication.source_revision === 'number' &&
                    Number.isSafeInteger(publication.source_revision) &&
                    publication.source_revision >= 0)) ||
                typeof publication.has_unpublished_changes !== 'boolean'
            ) {
                throw new Error('P-01の公開状態情報が不正です。');
            }

            const hasPublicationHistory =
                publication.published_slug !== null &&
                publication.source_revision !== null;

            if (
                publication.source_revision !== null &&
                publication.source_revision > page.revision
            ) {
                throw new Error('P-01の公開元リビジョンが現在のリビジョンを超えています。');
            }
            if (
                hasPublicationHistory &&
                publication.has_unpublished_changes !==
                    (page.revision !== publication.source_revision)
            ) {
                throw new Error('P-01の未公開変更状態が不正です。');
            }

            if (
                publication.status === 'never_published' &&
                (
                    publication.published_slug !== null ||
                    publication.public_url !== null ||
                    publication.source_revision !== null ||
                    publication.has_unpublished_changes !== false
                )
            ) {
                throw new Error('P-01の未公開履歴なし状態が不正です。');
            }

            if (
                publication.status === 'published' &&
                (
                    !hasPublicationHistory ||
                    typeof publication.published_slug !== 'string' ||
                    typeof publication.public_url !== 'string'
                )
            ) {
                throw new Error('P-01の公開中状態が不正です。');
            }

            if (
                publication.status === 'unpublished' &&
                (
                    !hasPublicationHistory ||
                    typeof publication.published_slug !== 'string' ||
                    publication.public_url !== null
                )
            ) {
                throw new Error('P-01の公開停止状態が不正です。');
            }

            if (pageMap.has(page.id)) {
                throw new Error('P-01に重複したページIDがあります。');
            }

            pageMap.set(page.id, page);
        }

        // 通常取得・削除後取得の両方でTOP状態を検証
        const verifiedHomePages = pages.filter((page) => page.is_home);

        if (
            (pages.length === 0 && verifiedHomePages.length !== 0) ||
            (pages.length > 0 && verifiedHomePages.length !== 1)
        ) {
            throw new Error('P-01のTOPページ状態が不正です。');
        }

        const verifiedHomePageId =
            verifiedHomePages.length === 1 ? verifiedHomePages[0].id : null;

        const verifiedHomeRevision =
            verifiedHomePages.length === 1 ? verifiedHomePages[0].revision : null;

        const cards = Array.from(
            document.querySelectorAll('[data-page-card]')
        );

        let cardsToUpdate = cards;

        if (deletionRefresh) {
            if (pageMap.has(deletedPageId)) {
                throw new Error('削除対象ページがP-01に残っています。');
            }

            const homePages = pages.filter((page) => page.is_home);

            if (
                (pages.length === 0 && homePages.length !== 0) ||
                (pages.length > 0 && homePages.length !== 1)
            ) {
                throw new Error('P-01のTOPページ状態が不正です。');
            }

            const actualHomePageId =
                homePages.length === 1 ? homePages[0].id : null;

            if (actualHomePageId !== expectedHomePageId) {
                throw new Error('DELETE応答とP-01のTOPページIDが一致しません。');
            }

            if (cards.length !== pages.length + 1) {
                throw new Error('削除後の画面とP-01のページ件数が一致しません。');
            }

            const observedCardIds = new Set();
            let deletedCard = null;
            cardsToUpdate = [];

            for (const card of cards) {
                const id = Number(card.dataset.pageId);

                if (
                    !Number.isSafeInteger(id) ||
                    id <= 0 ||
                    observedCardIds.has(id)
                ) {
                    throw new Error('画面に不正または重複したページIDがあります。');
                }

                observedCardIds.add(id);

                if (id === deletedPageId) {
                    deletedCard = card;
                    continue;
                }

                if (!pageMap.has(id)) {
                    throw new Error('残存カードとP-01のページIDが一致しません。');
                }

                const badge = card.querySelector('[data-publication-badge]');
                const deleteButton = card.querySelector('[data-page-delete]');
                const homeBadge = card.querySelector('[data-home-badge]');
                const homeButton = card.querySelector('[data-page-home]');

                if (!badge || !deleteButton || !homeBadge || !homeButton) {
                    throw new Error('残存ページカードの必要な要素がありません。');
                }

                cardsToUpdate.push(card);
            }

            if (
                deletedCard === null ||
                cardsToUpdate.length !== pages.length
            ) {
                throw new Error('削除対象カードまたは残存カードの数が不正です。');
            }

            for (const id of pageMap.keys()) {
                if (!observedCardIds.has(id)) {
                    throw new Error('P-01に存在するページカードが画面にありません。');
                }
            }

            // すべての整合性確認が成功した後に限り削除済みカードを取り除く
            deletedCard.remove();

        } else if (cards.length !== pages.length) {
            throw new Error('画面とP-01のページ件数が一致しません。');
        }

        const cardIds = new Set();

        for (const card of cardsToUpdate) {
            const id = Number(card.dataset.pageId);

            if (
                !Number.isSafeInteger(id) ||
                id <= 0 ||
                cardIds.has(id) ||
                !pageMap.has(id)
            ) {
                throw new Error('画面とP-01のページIDが一致しません。');
            }

            cardIds.add(id);

            const page = pageMap.get(id);
            const publication = page.publication;
            const badge = card.querySelector('[data-publication-badge]');
            const deleteButton = card.querySelector('[data-page-delete]');
            const homeBadge = card.querySelector('[data-home-badge]');
            const homeButton = card.querySelector('[data-page-home]');

            if (!badge || !deleteButton || !homeBadge || !homeButton) {
                throw new Error('ページカードの必要な要素がありません。');
            }

            if (publication.status === 'published') {
                badge.textContent = '公開済み';
                badge.className =
                    'inline-block px-3 py-1 text-sm bg-green-100 text-green-700 rounded';
            } else {
                badge.textContent = '未公開';
                badge.className =
                    'inline-block px-3 py-1 text-sm bg-yellow-100 text-yellow-700 rounded';
            }

            homeBadge.hidden = !page.is_home;

            if (page.is_home) {
                homeBadge.textContent = 'トップページ';
                homeBadge.className =
                    'inline-block px-2 py-1 text-xs bg-blue-100 text-blue-700 rounded';
            } else {
                homeBadge.className = 'hidden';
            }

            homeButton.dataset.pageId = String(page.id);
            homeButton.dataset.pageRevision = String(page.revision);
            homeButton.dataset.pageTitle =
                typeof page.title === 'string' ? page.title : '未設定';

            homeButton.hidden = page.is_home;
            homeButton.disabled = false;
            homeButton.title = '';
            homeButton.className =
                'bg-blue-600 text-white px-3 py-1 rounded hover:bg-blue-700';

            deleteButton.dataset.pageId = String(page.id);
            deleteButton.dataset.pageRevision = String(page.revision);
            deleteButton.dataset.pagePublication = JSON.stringify(publication);

            if (typeof page.title === 'string') {
                deleteButton.dataset.pageTitle = page.title;
            }

            const deleteAllowed =
                publication.status === 'never_published' ||
                publication.status === 'unpublished';

            deleteButton.disabled = !deleteAllowed;
            deleteButton.title = deleteAllowed
                ? ''
                : '公開済みページは削除できません。先に公開を解除してください。';

            deleteButton.classList.toggle('opacity-50', !deleteAllowed);
            deleteButton.classList.toggle('cursor-not-allowed', !deleteAllowed);
            deleteButton.classList.toggle('hover:bg-red-600', deleteAllowed);
        }

        // 全ページの検証と画面反映が成功した場合だけ最新状態を確定
        currentPageMap = pageMap;
        currentHomePageId = verifiedHomePageId;
        currentHomeRevision = verifiedHomeRevision;
        pageListVerified = true;

        const notice = document.getElementById('page-list-error');

        if (notice) {
            notice.remove();
        }

        return true;

    } catch (error) {
        console.error('P-01一覧取得エラー:', error);
        failClosedPageList(
            '最新のページ一覧を確認できません。削除操作を停止しました。再読み込みして確認してください。'
        );
        return false;
    }
}

// 一覧の最新情報を検証してから削除モーダルを開く
function openDeleteModalFromButton(button) {
    if (!button || button.disabled || !pageListVerified) {
        return;
    }

    const id = Number(button.dataset.pageId);
    const revisionText = button.dataset.pageRevision;

    if (
        !Number.isSafeInteger(id) ||
        id <= 0 ||
        revisionText === undefined ||
        revisionText === ''
    ) {
        return;
    }

    const revision = Number(revisionText);

    if (!Number.isSafeInteger(revision) || revision < 0) {
        return;
    }

    const verifiedPage = currentPageMap.get(id);

    if (
        !verifiedPage ||
        verifiedPage.id !== id ||
        verifiedPage.revision !== revision ||
        verifiedPage.publication === null ||
        typeof verifiedPage.publication !== 'object' ||
        Array.isArray(verifiedPage.publication)
    ) {
        return;
    }

    let publication;

    try {
        publication = JSON.parse(button.dataset.pagePublication);
    } catch {
        return;
    }

    if (
        publication === null ||
        typeof publication !== 'object' ||
        !['never_published', 'published', 'unpublished']
            .includes(publication.status)
    ) {
        return;
    }

    if (
        JSON.stringify(publication) !==
        JSON.stringify(verifiedPage.publication)
    ) {
        return;
    }

    openDeleteModal(
        typeof verifiedPage.title === 'string'
            ? verifiedPage.title
            : '未設定',
        verifiedPage.id,
        verifiedPage.revision,
        verifiedPage.publication
    );
}

// 削除モーダルを開く
function openDeleteModal(title, id, revision, publication) {

    deleteTarget = id;
    deleteTargetRevision = revision;
    deleteTargetPublication = publication;

    deleteResultUnknown = false;
    deleteRetryBlocked = false;
    deleteRequestInProgress = false;

    document.getElementById('deleteTargetTitle').innerText = title;

    const modal = document.getElementById('deleteModal');

    modal.classList.remove('hidden');
    modal.classList.add('flex');
}

// トップページ設定モーダルを開く
function openHomeModal(id, title) {
    const targetId = Number(id);

    if (
        !pageListVerified ||
        !Number.isSafeInteger(targetId) ||
        targetId <= 0 ||
        !currentPageMap.has(targetId)
    ) {
        alert('最新のページ一覧を確認できません。ページ一覧を再読み込みしてください。');
        return;
    }

    if (homeRequestInProgress || homeRetryBlocked) {
        alert('TOP変更操作は停止中です。ページ一覧を再読み込みして状態を確認してください。');
        return;
    }

    if (targetId === currentHomePageId) {
        alert('選択したページは既にトップページです。');
        return;
    }

    homeTarget = targetId;
    homeResultUnknown = false;

    const targetPage = currentPageMap.get(targetId);
    document.getElementById('homeTargetTitle').textContent =
        typeof targetPage.title === 'string' ? targetPage.title : title;

    const notice = document.getElementById('homeChangeNotice');
    notice.textContent =
        '現在のトップページと変更対象ページの最新revisionを確認して変更します。';

    const confirmButton = document.getElementById('confirmHomeButton');
    confirmButton.disabled = false;
    confirmButton.title = '';
    confirmButton.className =
        'bg-blue-600 text-white px-4 py-2 rounded hover:bg-blue-700 cursor-pointer';

    const modal = document.getElementById('homeModal');
    modal.classList.remove('hidden');
    modal.classList.add('flex');
}

// トップページ設定モーダルを閉じる
function closeHomeModal() {
    if (homeRequestInProgress) {
        return;
    }

    const modal = document.getElementById('homeModal');
    modal.classList.remove('flex');
    modal.classList.add('hidden');

    homeTarget = null;
}

// P-06：トップページ変更API
async function confirmHomeChange() {
    if (
        homeRequestInProgress ||
        homeRetryBlocked ||
        homeResultUnknown
    ) {
        return;
    }

    if (
        !pageListVerified ||
        !Number.isSafeInteger(homeTarget) ||
        !currentPageMap.has(homeTarget) ||
        !Number.isSafeInteger(currentHomePageId) ||
        !Number.isSafeInteger(currentHomeRevision)
    ) {
        alert('最新のページ一覧を確認できません。再読み込みしてください。');
        return;
    }

    const targetPage = currentPageMap.get(homeTarget);
    const currentHomePage = currentPageMap.get(currentHomePageId);

    if (
        !targetPage ||
        !currentHomePage ||
        targetPage.is_home === true ||
        currentHomePage.is_home !== true ||
        !Number.isSafeInteger(targetPage.revision) ||
        !Number.isSafeInteger(currentHomePage.revision) ||
        targetPage.revision < 0 ||
        currentHomePage.revision !== currentHomeRevision
    ) {
        homeRetryBlocked = true;
        alert('TOP変更に必要な最新情報が一致しません。ページ一覧を再読み込みしてください。');
        return;
    }

    const requestedPageId = homeTarget;
    const requestedRevision = targetPage.revision;
    const expectedHomePageId = currentHomePageId;
    const expectedHomeRevision = currentHomeRevision;

    const confirmButton = document.getElementById('confirmHomeButton');
    const notice = document.getElementById('homeChangeNotice');

    homeRequestInProgress = true;
    confirmButton.disabled = true;
    confirmButton.textContent = '変更中...';
    notice.textContent = 'トップページを変更しています。画面を閉じずにお待ちください。';

    let response = null;
    let data = null;

    const homeChangeAbortController = new AbortController();
    const homeChangeTimeoutId = setTimeout(() => {
        homeChangeAbortController.abort();
    }, 30000);

    try {
        response = await fetch(`/pages/${requestedPageId}/home`, {
            method: 'PATCH',
            credentials: 'same-origin',
            headers: {
                'Content-Type': 'application/json',
                'Accept': 'application/json',
                'X-CSRF-TOKEN': document.querySelector(
                    'meta[name="csrf-token"]'
                ).content
            },
            signal: homeChangeAbortController.signal,
            body: JSON.stringify({
                revision: requestedRevision,
                expected_home_page_id: expectedHomePageId,
                expected_home_revision: expectedHomeRevision
            })
        });

        try {
            data = await response.json();
        } catch {
            data = null;
        } finally {
            clearTimeout(homeChangeTimeoutId);
        }

        // revision競合：最新一覧を取得するが、自動再送信しない
        if (
            response.status === 409 &&
            data !== null &&
            typeof data === 'object' &&
            !Array.isArray(data) &&
            data.code === 'REVISION_CONFLICT'
        ) {
            homeTarget = null;

            const refreshed = await refreshPageList();

            homeRequestInProgress = false;

            confirmButton.textContent = 'TOPを変更';

            if (!refreshed) {
                homeRetryBlocked = true;
                notice.textContent =
                    'revision競合が発生し、最新一覧も確認できません。再読み込みしてください。';
                return;
            }

            notice.textContent =
                'ページ情報が更新されています。最新の一覧から対象を選び直してください。';

            closeHomeModal();
            alert('ページ情報が他の操作で更新されました。最新の一覧から対象を選び直してください。');
            return;
        }

        // revision上限：再送信禁止
        if (
            response.status === 409 &&
            data !== null &&
            typeof data === 'object' &&
            !Array.isArray(data) &&
            data.code === 'REVISION_LIMIT_REACHED'
        ) {
            homeRetryBlocked = true;
            notice.textContent =
                'revision上限に達しているため変更できません。再送信は停止しました。';
            throw new Error(notice.textContent);
        }

        // 200以外は成功とみなさない
        if (response.status !== 200) {
            homeRetryBlocked = true;

            if (response.status >= 500 || response.status === 408) {
                homeResultUnknown = true;
                throw new Error(
                    'サーバーまたは通信の結果を確認できません。変更結果が不明なため再送信を停止しました。'
                );
            }

            throw new Error(
                'TOP変更APIがHTTP ' + response.status +
                'を返しました。原因を確認するまで再送信を停止します。'
            );
        }

        // P-06成功応答の基本契約を検証
        // TOP変更時は新旧ページ双方のrevisionが1増加する
        const validResponse =
            data !== null &&
            typeof data === 'object' &&
            !Array.isArray(data) &&
            data.success === true &&
            data.changed === true &&
            Number.isSafeInteger(requestedRevision + 1) &&
            Number.isSafeInteger(expectedHomeRevision + 1) &&
            Number.isSafeInteger(data.home_page_id) &&
            data.home_page_id === requestedPageId &&
            Number.isSafeInteger(data.home_page_revision) &&
            data.home_page_revision === requestedRevision + 1 &&
            Number.isSafeInteger(data.previous_home_page_id) &&
            data.previous_home_page_id === expectedHomePageId &&
            Number.isSafeInteger(data.previous_home_revision) &&
            data.previous_home_revision === expectedHomeRevision + 1 &&
            data.home_page !== null &&
            typeof data.home_page === 'object' &&
            !Array.isArray(data.home_page) &&
            data.home_page.id === requestedPageId &&
            data.home_page.revision === data.home_page_revision &&
            data.home_page.is_home === true &&
            Array.isArray(data.pages);
if (!validResponse) {
            homeResultUnknown = true;
            homeRetryBlocked = true;
            throw new Error(
                'TOP変更APIの成功応答が仕様と一致しません。変更結果を確認するため再送信を停止しました。'
            );
        }

        const homeEntries = data.pages.filter(
            page => page &&
                typeof page === 'object' &&
                page.is_home === true
        );

        if (
            homeEntries.length !== 1 ||
            homeEntries[0].id !== requestedPageId
        ) {
            homeResultUnknown = true;
            homeRetryBlocked = true;
            throw new Error(
                'TOP変更APIのページ一覧に不整合があります。再送信を停止しました。'
            );
        }


        // 成功後は必ずP-01で最新一覧を再取得
        const refreshed = await refreshPageList();

        if (!refreshed) {
            homeResultUnknown = true;
            homeRetryBlocked = true;
            throw new Error(
                '変更APIは成功しましたが、最新ページ一覧を確認できません。再送信せず再読み込みしてください。'
            );
        }

        if (currentHomePageId !== requestedPageId) {
            homeResultUnknown = true;
            homeRetryBlocked = true;
            throw new Error(
                '変更後のP-01一覧と変更対象が一致しません。再送信を停止しました。'
            );
        }

        homeTarget = null;
        homeRequestInProgress = false;
        confirmButton.textContent = 'TOPを変更';

        const modal = document.getElementById('homeModal');
        modal.classList.remove('flex');
        modal.classList.add('hidden');

        alert('トップページを変更しました。');

    } catch (error) {
        console.error('P-06 TOP変更エラー:', error);

        if (response === null) {
            homeResultUnknown = true;
            homeRetryBlocked = true;
        }

        homeRequestInProgress = false;
        confirmButton.disabled = true;
        confirmButton.textContent = 'TOPを変更';
        confirmButton.title = '変更結果を確認するまで再送信できません';

        notice.textContent =
            error instanceof Error
                ? error.message
                : 'TOP変更の結果を確認できません。再読み込みしてください。';

        alert(notice.textContent);
    } finally {
        clearTimeout(homeChangeTimeoutId);
    }
}

    function closeDeleteModal() {

        if (deleteRequestInProgress) {
            return;
        }

        // 削除結果不明、または再操作禁止の場合は
        // 一覧を再取得して最新状態を確認する
        if (deleteResultUnknown || deleteRetryBlocked) {

            const message = deleteResultUnknown
                ? '削除結果を確認できていません。削除済みの可能性もあるため、一覧を再読み込みして最新状態を確認してください。再読み込みしますか？'
                : '削除操作を再実行できません。最新状態を取得するため、一覧を再読み込みしますか？';

            if (window.confirm(message)) {
                window.location.reload();
            }

            return;
        }

        const modal = document.getElementById('deleteModal');

        modal.classList.remove('flex');
        modal.classList.add('hidden');

        deleteTarget = null;
        deleteTargetRevision = null;
        deleteTargetPublication = null;
    }

    async function confirmDelete() {

        if (
            deleteTarget === null ||
            deleteTarget === undefined ||
            deleteRequestInProgress ||
            deleteResultUnknown ||
            deleteRetryBlocked
        ) {
            return;
        }

        const errorBox = document.getElementById('deleteErrorMessage');

        const deleteButton = document.querySelector(
            '#deleteModal button[onclick="confirmDelete()"]'
        );

        if (!deleteButton) {
            return;
        }

        errorBox.classList.add('hidden');
        errorBox.textContent = '';

        // 削除直前にP-01の検証状態と対象情報を再照合
        const verifiedDeletePage = pageListVerified
            ? currentPageMap.get(deleteTarget)
            : null;

        if (
            !verifiedDeletePage ||
            verifiedDeletePage.id !== deleteTarget ||
            verifiedDeletePage.revision !== deleteTargetRevision ||
            JSON.stringify(verifiedDeletePage.publication) !==
                JSON.stringify(deleteTargetPublication)
        ) {
            deleteRetryBlocked = true;
            errorBox.textContent =
                'ページの最新情報を確認できないため、削除を停止しました。画面を再読み込みしてください。';
            errorBox.classList.remove('hidden');
            return;
        }

        // 公開状態を再確認
        const publicationStatus = deleteTargetPublication?.status;
        const publicationDeleteAllowed =
            publicationStatus === 'never_published' ||
            publicationStatus === 'unpublished';

        if (!publicationDeleteAllowed) {
            errorBox.textContent =
                '公開状態を安全に確認できないため、削除できません。';

            errorBox.classList.remove('hidden');
            return;
        }

        // revisionを再確認
        if (
            typeof deleteTarget !== 'number' ||
            !Number.isSafeInteger(deleteTarget) ||
            deleteTarget <= 0 ||
            typeof deleteTargetRevision !== 'number' ||
            !Number.isSafeInteger(deleteTargetRevision) ||
            deleteTargetRevision < 0
        ) {
            errorBox.textContent =
                'revisionを取得できないため、削除できません。';

            errorBox.classList.remove('hidden');
            return;
        }

        deleteRequestInProgress = true;

        deleteButton.disabled = true;
        deleteButton.textContent = '削除中...';

        try {

            let response;

            // DELETEリクエスト
            try {

                response = await fetch(`/pages/${deleteTarget}`, {
                    method: 'DELETE',
                    headers: {
                        'Content-Type': 'application/json',
                        'Accept': 'application/json',
                        'X-CSRF-TOKEN': document.querySelector(
                            'meta[name="csrf-token"]'
                        ).content
                    },
                    body: JSON.stringify({
                        revision: deleteTargetRevision
                    })
                });

            } catch (error) {

                // 通信結果が分からないため再操作を禁止
                deleteResultUnknown = true;
                deleteRetryBlocked = true;

                throw new Error(
                    '通信結果を確認できません。削除済みの可能性があるため、再操作を停止しました。一覧を再読み込みして確認してください。'
                );
            }

            let data = null;

            try {
                data = await response.json();
            } catch {
                // JSONを取得できない場合は後続の判定で処理
            }

            // HTTPエラー
            if (!response.ok) {

                if (response.status >= 500 || response.status === 408) {

                    // サーバー側の処理結果を確認できない可能性がある
                    deleteResultUnknown = true;
                    deleteRetryBlocked = true;

                } else {

                    // 正常な成功応答ではないため、再送前に状態を更新する
                    deleteRetryBlocked = true;

                }

                throw new Error(
                    data?.message ??
                    'ページを削除できませんでした。一覧を再読み込みして状態を確認してください。'
                );
            }

            // 正常終了レスポンスの形式を検証
            const validHomePageId =
                data !== null &&
                Object.prototype.hasOwnProperty.call(data, 'home_page_id') &&
                (
                    data.home_page_id === null ||
                    (
                        typeof data.home_page_id === 'number' &&
                        Number.isSafeInteger(data.home_page_id) &&
                        data.home_page_id > 0
                    )
                );

            const validResponse =
                response.status === 200 &&
                data !== null &&
                typeof data === 'object' &&
                !Array.isArray(data) &&
                data.success === true &&
                typeof data.deleted_page_id === 'number' &&
                Number.isSafeInteger(data.deleted_page_id) &&
                data.deleted_page_id === deleteTarget &&
                validHomePageId;

            if (!validResponse) {

                // 成功したか判断できないため再操作を禁止
                deleteResultUnknown = true;
                deleteRetryBlocked = true;

                throw new Error(
                    '削除結果を確認できません。再操作を停止しました。一覧を再読み込みして最新状態を確認してください。'
                );
            }

            // 削除成功後、DELETE応答とP-01の一覧・TOP情報を照合
            const refreshed = await refreshPageList(
                data.deleted_page_id,
                data.home_page_id
            );

            if (!refreshed) {
                deleteRetryBlocked = true;
                throw new Error(
                    '削除は成功しましたが、最新一覧を取得できませんでした。削除を再実行せず、画面を再読み込みしてください。'
                );
            }

            window.location.reload();

        } catch (error) {

            console.error(error);

            errorBox.textContent =
                error.message || '削除処理中にエラーが発生しました。';

            errorBox.classList.remove('hidden');

        } finally {

            deleteRequestInProgress = false;

            // 結果不明または再操作禁止ならボタンを有効化しない
            if (deleteResultUnknown || deleteRetryBlocked) {

                deleteButton.disabled = true;
                deleteButton.textContent = '再読み込みが必要';

            } else {

                deleteButton.disabled = false;
                deleteButton.textContent = '削除';

            }
        }
    }

    function openPageModal() {

        if (createRequestInProgress || createRetryBlocked) {
            return;
        }

        const modal = document.getElementById('pageModal');

        modal.classList.remove('hidden');
        modal.classList.add('flex');
    }

    function closePageModal() {

        // 送信中はモーダルを閉じない
        if (createRequestInProgress) {
            return;
        }

        // 作成結果不明、または再操作禁止の場合は一覧を再取得する
        if (createResultUnknown || createRetryBlocked) {
            const message = createResultUnknown
                ? '作成結果を確認できていません。ページが作成されている可能性があります。一覧を再読み込みしますか？'
                : '作成操作を再実行できません。一覧を再読み込みして最新状態を確認しますか？';

            if (window.confirm(message)) {
                window.location.reload();
            }

            return;
        }

        const modal = document.getElementById('pageModal');
        modal.classList.remove('flex');
        modal.classList.add('hidden');
    }
 

    function openEditModal(id, title, slug, revision) {

        if (editRequestInProgress) {
            return;
        }

        document.getElementById('editPageId').value = id;
        document.getElementById('editTitle').value = title;
        document.getElementById('editSlug').value = slug;

        // モーダルを開いた時点のrevisionを保持
        editTargetRevision = revision;

        // 編集処理の状態を初期化
        editRequestInProgress = false;
        editResultUnknown = false;
        editRetryBlocked = false;

        const errorBox = document.getElementById('editErrorMessage');
        errorBox.textContent = '';
        errorBox.classList.add('hidden');

        const modal = document.getElementById('editModal');

        modal.classList.remove('hidden');
        modal.classList.add('flex');
    }

function closeEditModal() {

    // 更新処理中はモーダルを閉じない
    if (editRequestInProgress) {
        return;
    }

    // 更新結果不明、または再操作禁止の場合は
    // 一覧を再読み込みして最新状態を確認する
    if (editResultUnknown || editRetryBlocked) {

        const message = editResultUnknown
            ? '更新結果を確認できていません。更新が反映されている可能性もあるため、一覧を再読み込みして最新状態を確認してください。再読み込みしますか？'
            : '編集操作を再実行できません。最新状態を取得するため、一覧を再読み込みしますか？';

        if (window.confirm(message)) {
            window.location.reload();
        }

        return;
    }

    const modal = document.getElementById('editModal');

    modal.classList.remove('flex');
    modal.classList.add('hidden');

    editTargetRevision = null;
}
    // ページ編集処理
    document
    .getElementById('editPageForm')
    .addEventListener('submit', async function (e) {

        e.preventDefault();

        // 更新中・結果不明・再操作禁止の場合は再送信しない
        if (
            editRequestInProgress ||
            editResultUnknown ||
            editRetryBlocked
        ) {
            return;
        }

        const id = document.getElementById('editPageId').value;
        const title = document.getElementById('editTitle').value.trim();
        const slug = document.getElementById('editSlug').value.trim();
        const errorBox = document.getElementById('editErrorMessage');

        const saveButton = document.querySelector(
            '#editPageForm button[type="submit"]'
        );

        if (!saveButton) {
            return;
        }

        errorBox.classList.add('hidden');
        errorBox.textContent = '';

        // revisionの確認
        if (
            editTargetRevision === null ||
            editTargetRevision === undefined ||
            editTargetRevision === ''
        ) {
            errorBox.textContent =
                'ページのrevisionを取得できないため、更新を実行できません。';

            errorBox.classList.remove('hidden');
            return;
        }

        // 入力内容の確認
        if (!title || !slug) {
            errorBox.textContent = 'ページ名とslugを入力してください。';
            errorBox.classList.remove('hidden');
            return;
        }

        editRequestInProgress = true;

        saveButton.disabled = true;
        saveButton.textContent = '保存中...';

        try {

            let response;

            // PUTリクエスト
            try {

                response = await fetch(`/pages/${id}`, {
                    method: 'PUT',
                    headers: {
                        'Content-Type': 'application/json',
                        'Accept': 'application/json',
                        'X-CSRF-TOKEN': document.querySelector(
                            'meta[name="csrf-token"]'
                        ).content
                    },
                    body: JSON.stringify({
                        title,
                        slug,
                        revision: editTargetRevision
                    })
                });

            } catch (error) {

                // 通信結果を確認できないため再操作を禁止
                editResultUnknown = true;
                editRetryBlocked = true;

                throw new Error(
                    '通信結果を確認できません。更新が反映されている可能性があるため、再操作を停止しました。一覧を再読み込みして確認してください。'
                );
            }

            let data = null;

            try {
                data = await response.json();
            } catch {
                // JSONを取得できない場合は後続の判定で処理
            }

            // HTTPエラー
            if (!response.ok) {

                if (response.status >= 500 || response.status === 408) {

                    // サーバー側の処理結果が不明な可能性がある
                    editResultUnknown = true;
                    editRetryBlocked = true;

                    throw new Error(
                        data?.message ??
                        'サーバーとの通信結果を確認できません。更新が反映されている可能性があるため、一覧を再読み込みしてください。'
                    );
                }

                if (response.status === 409) {

                    // revision競合などが発生した場合は再送しない
                    editRetryBlocked = true;

                    throw new Error(
                        data?.message ??
                        'ページの状態が他の操作と競合しています。一覧を再読み込みして最新状態を確認してください。'
                    );
                }

                // その他の明確なHTTPエラー
                const message = data?.errors
                    ? Object.values(data.errors).flat().join('\n')
                    : data?.message ?? 'ページの更新に失敗しました。';

                throw new Error(message);
            }

            // 成功応答がJSONオブジェクトであることを確認
            const validResponse =
                data !== null &&
                typeof data === 'object' &&
                !Array.isArray(data);

            if (!validResponse) {

                // 成功応答の内容を確認できないため再操作を禁止
                editResultUnknown = true;
                editRetryBlocked = true;

                throw new Error(
                    '更新結果を確認できません。再操作を停止しました。一覧を再読み込みして最新状態を確認してください。'
                );
            }

            // 更新成功後、P-01で最新の一覧情報を再取得
            const refreshed = await refreshPageList();

            if (!refreshed) {
                editRetryBlocked = true;
                throw new Error(
                    '更新は成功しましたが、最新一覧を取得できませんでした。更新を再実行せず、画面を再読み込みしてください。'
                );
            }

            window.location.reload();

        } catch (error) {

            console.error(error);

            errorBox.textContent =
                error.message || 'ページの更新中にエラーが発生しました。';

            errorBox.classList.remove('hidden');

        } finally {

            editRequestInProgress = false;

            // 結果不明または再操作禁止なら保存ボタンを無効化
            if (editResultUnknown || editRetryBlocked) {

                saveButton.disabled = true;
                saveButton.textContent = '再読み込みが必要';

            } else {

                saveButton.disabled = false;
                saveButton.textContent = '保存';

            }
        }
    });
    // 新規ページ作成処理
    document
        .getElementById('createPageForm')
        .addEventListener('submit', async function (e) {

            e.preventDefault();

            // 二重送信・結果不明後の再送信を防止
            if (createRequestInProgress || createRetryBlocked) {
                return;
            }

            const title = document.getElementById('pageTitle').value.trim();
            const slug = document.getElementById('pageSlug').value.trim();

            if (!title || !slug) {
                alert('ページ名とslugを入力してください');
                return;
            }

            const submitButton = document.getElementById('createPageSubmitButton');
            const cancelButton = document.getElementById('createCancelButton');
            const siteId = @js($site->id);

            createRequestInProgress = true;
            submitButton.disabled = true;
            submitButton.textContent = '作成中...';
            cancelButton.disabled = true;

            // 明確なHTTPエラーかどうかを区別する
            let createDefinitiveFailure = false;
            let createSucceeded = false;

            try {
                const response = await fetch(`/sites/${siteId}/pages`, {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        'Accept': 'application/json',
                        'X-CSRF-TOKEN': document.querySelector(
                            'meta[name="csrf-token"]'
                        ).content
                    },
                    body: JSON.stringify({
                        title,
                        slug
                    })
                });

                // PG② API契約：HTTP 201のみ作成成功として扱う
                if (response.status !== 201) {
                    // 201以外の2xxは契約不一致。作成済みの可能性があるため再送信を禁止
                    if (response.ok) {
                        createResultUnknown = true;
                        createRetryBlocked = true;
                        throw new Error(
                            '想定外の成功ステータス（HTTP ' + response.status + '）です。作成結果を確定できないため、一覧を再読み込みして確認してください。'
                        );
                    }

                    let errorData = null;
                    let message = '通信に失敗しました';

                    try {
                        errorData = await response.json();

                        if (errorData && errorData.errors && typeof errorData.errors === 'object') {
                            message = Object.values(errorData.errors).flat().join('\n');
                        } else if (errorData && typeof errorData.message === 'string') {
                            message = errorData.message;
                        }
                    } catch {}

                    // 422：入力修正後の再送信を許可
                    if (response.status === 422) {
                        createDefinitiveFailure = true;
                        throw new Error(message);
                    }

                    // 401・419：認証またはセッションの回復が必要
                    if (response.status === 401 || response.status === 419) {
                        createRetryBlocked = true;
                        throw new Error(
                            '認証またはセッションの問題です。ログイン状態を回復してから一覧を再読み込みし、再操作してください。'
                        );
                    }

                    // 403・404：原因確認まで再送信を禁止
                    if (response.status === 403 || response.status === 404) {
                        createRetryBlocked = true;
                        console.error('ページ作成APIの応答詳細：', response.status, errorData);
                        throw new Error(
                            'ページ作成権限または対象サイトを確認してください。原因を解消してから一覧を再読み込みしてください。'
                        );
                    }

                    // 409：エラーコード仕様が確認できるまで再送信を禁止
                    if (response.status === 409) {
                        createRetryBlocked = true;
                        console.error('ページ作成APIの409応答：', errorData);
                        throw new Error(
                            'ページ作成時に競合が発生しました。エラーコードの仕様が確認できるまで再送信を停止します。一覧を再読み込みして状態を確認してください。'
                        );
                    }

                    // 408・5xx：作成結果不明として再送信を禁止
                    if (response.status === 408 || response.status >= 500) {
                        createResultUnknown = true;
                        createRetryBlocked = true;
                        throw new Error(
                            'サーバーまたは通信の結果を確認できません。ページが作成されている可能性があるため、一覧を再読み込みして確認してください。'
                        );
                    }

                    // その他の予期しないHTTPエラー：原因確認まで再送信を禁止
                    createRetryBlocked = true;
                    console.error('想定外のページ作成API応答：', response.status, errorData);
                    throw new Error(
                        '想定外のHTTPステータス（' + response.status + '）です。原因を確認するまで再送信を停止します。一覧を再読み込みしてください。'
                    );
                }

                let page;

                try {
                    page = await response.json();
                } catch {
                    // 成功応答を解析できない場合は再送信しない
                    createResultUnknown = true;
                    createRetryBlocked = true;

                    throw new Error(
                        '作成結果を確認できません。ページが作成されている可能性があります。一覧を再読み込みして確認してください。'
                    );
                }

                if (
                    page === null ||
                    typeof page !== 'object' ||
                    Array.isArray(page) ||
                    typeof page.id !== 'number' ||
                    !Number.isSafeInteger(page.id) ||
                    page.id <= 0
                ) {
                    // ページIDが正の安全な整数でない場合も再送信しない
                    createResultUnknown = true;
                    createRetryBlocked = true;

                    throw new Error(
                        '作成結果を確認できません。ページが作成されている可能性があります。一覧を再読み込みして確認してください。'
                    );
                }

                createSucceeded = true;

                const editorBase = @js(url('/editor'));

                window.location.href = `${editorBase}/${page.id}`;

            } catch (error) {

                console.error(error);

                // 通信例外など、サーバーの処理結果を判断できない場合
                if (!createRetryBlocked && !createDefinitiveFailure) {
                    createResultUnknown = true;
                    createRetryBlocked = true;

                    alert(
                        '通信結果を確認できません。ページが作成されている可能性があります。一覧を再読み込みして確認してください。'
                    );

                } else {
                    alert(error.message);
                }

            } finally {

                if (!createSucceeded) {
                    createRequestInProgress = false;
                    cancelButton.disabled = false;
                }

                if (createRetryBlocked || createResultUnknown) {
                    submitButton.disabled = true;
                    submitButton.textContent = '再読み込みが必要';

                } else if (createSucceeded) {
                    submitButton.disabled = true;
                    submitButton.textContent = '作成完了・移動中...';

                } else {
                    submitButton.disabled = false;
                    submitButton.textContent = '作成';
                }
            }
        });

refreshPageList();

</script>
</x-app-layout>

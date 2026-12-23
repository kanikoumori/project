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
        <div class="space-y-6">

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
                    class="bg-white rounded-lg shadow p-6 hover:shadow-lg transition cursor-pointer"
                    onclick="location.href='{{ route('editor.show', $page->id) }}'">

                    <div class="flex justify-between items-start">

                        <div>


                            <div class="flex items-center gap-2 mb-2">

                                <h2 class="text-xl font-semibold">
                                    {{ $page->title }}
                                </h2>

                                @if ($page->is_home)
                                    <span class="inline-block px-2 py-1 text-xs bg-blue-100 text-blue-700 rounded">
                                        トップページ
                                    </span>
                                @endif

                            </div>

                            <p class="text-gray-500 mb-2">
                                slug : {{ $page->slug }}
                            </p>

                            <p class="text-sm text-gray-400">
                                更新日 : {{ $page->updated_at }}
                            </p>

                        </div>

                            @if ($publicationStatus === 'published')
                                <span class="inline-block px-3 py-1 text-sm bg-green-100 text-green-700 rounded">
                                    公開済み
                                </span>
                            @elseif (in_array($publicationStatus, ['never_published', 'unpublished'], true))
                                <span class="inline-block px-3 py-1 text-sm bg-yellow-100 text-yellow-700 rounded">
                                    未公開
                                </span>
                            @else
                                <span class="inline-block px-3 py-1 text-sm bg-gray-100 text-gray-600 rounded">
                                    状態不明
                                </span>
                            @endif

                    </div>

                    <div class="flex gap-2 mt-4">

                        @if (!$page->is_home)
                            <button
                                type="button"
                                onclick="event.stopPropagation(); openHomeModal(
                                    @js($page->id),
                                    @js($page->title ?? '未設定')
                                )"
                                class="bg-indigo-600 text-white px-3 py-1 rounded hover:bg-indigo-700">

                                TOPに設定

                            </button>
                        @endif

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
                        onclick="event.stopPropagation(); openDeleteModal(
                            @js($page->title ?? '未設定'),
                            @js($page->id),
                            @js($page->revision ?? null),
                            @js($page->publication ?? null)
                        )"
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

        <div class="bg-gray-50 rounded p-3 text-sm text-gray-600 mb-6">

            トップページ変更APIは現在接続準備中です。
            正式なAPI仕様と接続情報が共有されるまで、設定変更は実行されません。

        </div>

        <div class="flex justify-end gap-2">

            <button
                type="button"
                onclick="closeHomeModal()"
                class="bg-gray-300 px-4 py-2 rounded">

                閉じる

            </button>

            <button
                type="button"
                disabled
                title="API接続完了後に利用できます"
                class="bg-gray-300 text-gray-500 px-4 py-2 rounded cursor-not-allowed">

                API接続待ち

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
let deleteTarget = null;
let deleteTargetRevision = null;
let deleteTargetPublication = null;
let deleteResultUnknown = false;
let deleteRetryBlocked = false;
let deleteRequestInProgress = false;

let homeTarget = null;
let editTargetRevision = null;

let editRequestInProgress = false;
let editResultUnknown = false;
let editRetryBlocked = false;

let createRequestInProgress = false;
let createResultUnknown = false;
let createRetryBlocked = false;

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

    homeTarget = id;

    document.getElementById('homeTargetTitle').textContent = title;

    const modal = document.getElementById('homeModal');

    modal.classList.remove('hidden');
    modal.classList.add('flex');
}

// トップページ設定モーダルを閉じる
function closeHomeModal() {

    const modal = document.getElementById('homeModal');

    modal.classList.remove('flex');
    modal.classList.add('hidden');

    homeTarget = null;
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
            deleteTargetRevision === null ||
            deleteTargetRevision === undefined ||
            deleteTargetRevision === ''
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
            const validResponse =
                response.status === 200 &&
                data !== null &&
                data.success === true &&
                String(data.deleted_page_id) === String(deleteTarget) &&
                Object.prototype.hasOwnProperty.call(data, 'home_page_id');

            if (!validResponse) {

                // 成功したか判断できないため再操作を禁止
                deleteResultUnknown = true;
                deleteRetryBlocked = true;

                throw new Error(
                    '削除結果を確認できません。再操作を停止しました。一覧を再読み込みして最新状態を確認してください。'
                );
            }

            // 削除成功。自動昇格後のTOP情報も含めて一覧を再取得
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

            // 更新成功。最新のページ情報を一覧から再取得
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

</script>
</x-app-layout>

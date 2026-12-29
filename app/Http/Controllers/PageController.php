<?php

namespace App\Http\Controllers;

use App\Models\Page;
use App\Models\Site;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

class PageController extends Controller
{
    /**
     * ページ一覧取得
     */
    public function index(Site $site)
    {
        $this->authorize('view', $site);

        $summary = app(\App\Services\PagePublicationSummary::class);

        return response()->json(
            $summary->query()
                ->where('pages.site_id', $site->getKey())
                ->orderBy('pages.sort_order')
                ->orderBy('pages.id')
                ->get()
                ->map(fn (Page $page) => $summary->serialize($page))
        );
    }

    /**
     * ページ作成
     */
    public function store(Request $request, Site $site)
    {
        $this->authorize('update', $site);
        $validated = $request->validate(
            [
                'title' => ['required', 'string', 'max:255'],
                'slug' => ['required','string','max:255',Rule::unique('pages', 'slug')->where(fn ($query) =>$query->where('site_id', $site->id)),],
            ],
            [
                'slug.unique' => 'このslugは既に使用されています。',
            ]
        );
 

        return \Illuminate\Support\Facades\DB::transaction(
            function () use ($request, $site, $validated) {
                $page = app(\App\Services\PageHomeService::class)
                    ->createPage(
                        $request->user(),
                        $site,
                        $validated
                    );

                $id = $page->getKey();

                if (
                    !is_int($id) ||
                    $id < 1 ||
                    $id > 9007199254740991
                ) {
                    throw new \RuntimeException(
                        'PAGE_CREATION_INVALID_ID'
                    );
                }

                $page->refresh();

                $response = response()->json($page, 201);

                $payload = json_decode(
                    $response->getContent(),
                    true,
                    512,
                    JSON_THROW_ON_ERROR
                );

                if (
                    !is_array($payload) ||
                    !array_key_exists('id', $payload) ||
                    !is_int($payload['id']) ||
                    $payload['id'] !== $id
                ) {
                    throw new \RuntimeException(
                        'PAGE_CREATION_INVALID_RESPONSE_ID'
                    );
                }

                return $response;
            }
        );
    }

    /**
     * ページ詳細取得
     */
    public function show(Page $page)
    {
        $this->authorize('view', $page);

        $summary = app(\App\Services\PagePublicationSummary::class);

        $current = $summary->query()
            ->whereKey($page->getKey())
            ->firstOrFail();

        $this->authorize('view', $current);

        return response()->json($summary->serialize($current));
    }
    /**
     * ページ更新
     */
    public function update(Request $request, Page $page)
    {
        $this->authorize('update', $page);

        $raw = json_decode($request->getContent());

        if (!$request->isJson() || !is_object($raw)) {
            throw \Illuminate\Validation\ValidationException::withMessages([
                'request' => ['A JSON object is required.'],
            ]);
        }

        $errors = [];

        if (!is_int($raw->revision ?? null)) {
            $errors['revision'] = ['An integer revision is required.'];
        }

        foreach (['is_home', 'status', 'site_id'] as $field) {
            if (property_exists($raw, $field)) {
                $errors[$field] = ['Direct updates are prohibited.'];
            }
        }

        if (
            property_exists($raw, 'sort_order')
            && !is_int($raw->sort_order)
        ) {
            $errors['sort_order'] = ['An integer is required.'];
        }

        if ($errors !== []) {
            throw \Illuminate\Validation\ValidationException::withMessages(
                $errors
            );
        }

        $validated = \Illuminate\Support\Facades\Validator::make(
            $request->json()->all(),
            [
                'revision' => [
                    'required',
                    'integer',
                    'min:0',
                    'max:9007199254740991',
                ],
                'title' => [
                    'sometimes', 'required', 'string', 'max:255',
                ],
                'slug' => [
                    'sometimes', 'required', 'string', 'max:255',
                ],
                'sort_order' => [
                    'sometimes',
                    'required',
                    'integer',
                    'min:-2147483648',
                    'max:2147483647',
                ],
            ]
        )->validate();

        return \Illuminate\Support\Facades\DB::transaction(
            function () use ($page, $validated) {
                $site = Site::query()
                    ->whereKey($page->site_id)
                    ->lockForUpdate()
                    ->firstOrFail();

                $this->authorize('update', $site);

                $locked = $site->pages()
                    ->whereKey($page->getKey())
                    ->lockForUpdate()
                    ->firstOrFail();

                $this->authorize('update', $locked);

                if ($locked->revision !== $validated['revision']) {
                    return response()->json([
                        'success' => false,
                        'code' => 'REVISION_CONFLICT',
                        'message' => 'The page has already been updated.',
                        'current_revision' => $locked->revision,
                    ], 409);
                }

                if ($locked->revision >= 9007199254740991) {
                    return response()->json([
                        'success' => false,
                        'code' => 'REVISION_LIMIT_REACHED',
                        'message' => 'The revision limit has been reached.',
                        'current_revision' => $locked->revision,
                    ], 409);
                }

                if (
                    array_key_exists('slug', $validated)
                    && $site->pages()
                        ->where('slug', $validated['slug'])
                        ->where('id', '<>', $locked->getKey())
                        ->exists()
                ) {
                    throw \Illuminate\Validation\ValidationException::withMessages([
                        'slug' => ['The slug is already in use.'],
                    ]);
                }

                foreach (['title', 'slug', 'sort_order'] as $field) {
                    if (array_key_exists($field, $validated)) {
                        $locked->{$field} = $validated[$field];
                    }
                }

                $locked->revision++;

                if (!$locked->save()) {
                    throw new \RuntimeException('PAGE_UPDATE_FAILED');
                }

                $locked->refresh();

                return response()->json(
                    $locked->attributesToArray()
                );
            }
        );
    }

    /**
     * ページ削除
     */
    public function destroy(Request $request, Page $page)
    {
        $this->authorize('delete', $page);

        $raw = json_decode($request->getContent());

        if (!$request->isJson() || !is_object($raw)) {
            throw \Illuminate\Validation\ValidationException::withMessages([
                'request' => ['A JSON object is required.'],
            ]);
        }

        $revision = $raw->revision ?? null;

        if (
            !is_int($revision)
            || $revision < 0
            || $revision > 9007199254740991
        ) {
            throw \Illuminate\Validation\ValidationException::withMessages([
                'revision' => ['A valid integer revision is required.'],
            ]);
        }

        $result = app(\App\Services\PageHomeService::class)
            ->deletePage(
                $request->user(),
                $page,
                $revision
            );

        return response()->json(
            $result,
            $result['success'] ? 200 : 409
        );
    }

    /**
     * Change the site's home page.
     */
    public function changeHome(Request $request, Page $page)
    {
        $this->authorize('update', $page);

        $raw = json_decode($request->getContent());

        if (!$request->isJson() || !is_object($raw)) {
            throw \Illuminate\Validation\ValidationException::withMessages([
                'request' => ['A JSON object is required.'],
            ]);
        }

        $fields = [
            'revision',
            'expected_home_page_id',
            'expected_home_revision',
        ];

        $errors = [];

        foreach ($fields as $field) {
            $value = $raw->{$field} ?? null;
            $minimum = $field === 'expected_home_page_id' ? 1 : 0;

            if (
                !is_int($value)
                || $value < $minimum
                || $value > 9007199254740991
            ) {
                $errors[$field] = [
                    'A valid integer value is required.',
                ];
            }
        }

        if (
            array_diff(
                array_keys(get_object_vars($raw)),
                $fields
            ) !== []
        ) {
            $errors['request'] = [
                'Unexpected request fields.',
            ];
        }

        if ($errors !== []) {
            throw \Illuminate\Validation\ValidationException::withMessages(
                $errors
            );
        }

        try {
            return \Illuminate\Support\Facades\DB::transaction(
                function () use ($request, $page, $raw) {
                    $site = Site::query()
                        ->whereKey($page->site_id)
                        ->firstOrFail();

                    $newHome = app(\App\Services\PageHomeService::class)
                        ->changeHomePage(
                            $request->user(),
                            $site,
                            $page,
                            $raw->revision,
                            $raw->expected_home_page_id,
                            $raw->expected_home_revision
                        );

                    $summary = app(
                        \App\Services\PagePublicationSummary::class
                    );

                    $pages = $summary->query()
                        ->where('pages.site_id', $site->getKey())
                        ->orderBy('pages.sort_order')
                        ->orderBy('pages.id')
                        ->get()
                        ->map(
                            fn (Page $item) => $summary->serialize($item)
                        )
                        ->values();

                    $home = $pages->first(
                        fn (array $item) =>
                            $item['id'] === $newHome->getKey()
                    );

                    $previous = $pages->first(
                        fn (array $item) =>
                            $item['id'] === $raw->expected_home_page_id
                    );

                    $changed = $newHome->getKey()
                        !== $raw->expected_home_page_id;

                    $increment = $changed ? 1 : 0;

                    if (
                        !is_array($home)
                        || !is_array($previous)
                        || $home['is_home'] !== true
                        || $previous['is_home'] !== !$changed
                        || $home['revision']
                            !== $raw->revision + $increment
                        || $previous['revision']
                            !== $raw->expected_home_revision + $increment
                        || $pages->filter(
                            fn (array $item) =>
                                $item['is_home'] === true
                        )->count() !== 1
                    ) {
                        throw new \DomainException(
                            'HOME_RESPONSE_INTEGRITY_ERROR'
                        );
                    }

                    return response()->json([
                        'success' => true,
                        'changed' => $changed,
                        'home_page_id' => $home['id'],
                        'home_page_revision' => $home['revision'],
                        'previous_home_page_id' => $previous['id'],
                        'previous_home_revision' => $previous['revision'],
                        'home_page' => $home,
                        'pages' => $pages->all(),
                    ], 200);
                }
            );
        } catch (\App\Services\PageHomeRevisionException $e) {
            $message = match ($e->getMessage()) {
                'REVISION_CONFLICT' =>
                    'The page state has already been updated.',
                'REVISION_LIMIT_REACHED' =>
                    'The revision limit has been reached.',
                default => throw $e,
            };

            return response()->json([
                'success' => false,
                'code' => $e->getMessage(),
                'message' => $message,
                ...$e->details,
            ], 409);
        }
    }

    public function manage(Site $site)
    {
        $this->authorize('view', $site);

        $pages = $site->pages()
            ->orderBy('sort_order')
            ->get();

        return view('pages.index', compact('site', 'pages'));
    }
}
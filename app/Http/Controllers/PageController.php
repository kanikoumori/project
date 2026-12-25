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
        $validated = $request->validate([
            'title' => ['sometimes', 'string', 'max:255'],
            'slug' => ['sometimes','string','max:255',Rule::unique('pages', 'slug')->where(fn ($query) =>$query->where('site_id', $page->site_id))->ignore($page->id),], 
            'sort_order' => ['sometimes', 'integer'],
            'is_home' => ['sometimes', 'boolean'],
            'status' => ['sometimes', 'string', 'max:50'],
        ]);

        $page->update($validated);

        return response()->json($page);
    }

    /**
     * ページ削除
     */
    public function destroy(Page $page)
    {
        $this->authorize('delete', $page);
        $page->delete();

        return response()->json([
            'message' => 'Page deleted successfully'
        ]);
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
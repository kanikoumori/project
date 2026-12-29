<?php

namespace App\Http\Controllers;

use App\Models\Page;

class PageHistoryController extends Controller
{
    /**
     * Read existing history records.
     */
    public function index(Page $page)
    {
        $this->authorize('view', $page);

        return response()->json(
            $page->histories()
                ->latest()
                ->get()
        );
    }
}

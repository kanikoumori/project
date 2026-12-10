<?php

namespace App\Http\Middleware\Concerns;

trait PreservesBlockData
{
    protected function clean($request)
    {
        if (! $request->isMethod('POST')) {
            parent::clean($request);

            return;
        }

        $path = $request->path();

        $isSingleSave = $path === 'blocks';

        $isBulkSave = preg_match(
            '#\Apages/[^/]+/blocks/bulk\z#',
            $path
        ) === 1;

        if (! $isSingleSave && ! $isBulkSave) {
            parent::clean($request);

            return;
        }

        $bag = $request->isJson()
            ? $request->json()
            : $request->request;

        if ($bag === $request->query) {
            parent::clean($request);

            return;
        }

        $original = $bag->all();

        parent::clean($request);

        $cleaned = $bag->all();

        if ($isSingleSave && is_array($original['data'] ?? null)) {
            $cleaned['data'] = $original['data'];
        }

        if ($isBulkSave && is_array($original['blocks'] ?? null)) {
            foreach ($original['blocks'] as $index => $block) {
                if (
                    is_array($block)
                    && is_array($block['data'] ?? null)
                ) {
                    $cleaned['blocks'][$index]['data'] = $block['data'];
                }
            }
        }

        $bag->replace($cleaned);
    }
}

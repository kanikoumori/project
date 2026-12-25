import test from 'node:test';
import assert from 'node:assert/strict';
import { BlockApiClient } from '../../../resources/js/editor/services/BlockApiClient.js';

const originalFetch = globalThis.fetch;

const blocks = [
    {
        id: 201,
        clientKey: 'a',
        parentClientKey: null,
        sortOrder: 0,
        type: 'heading',
        data: {
            content: 'Saiton',
            tag: 'h2'
        },
        settings: {
            schemaVersion: 1,
            desktop: {
                fontSize: 28
            },
            mobile: {}
        }
    }
];

const valid = {
    success: true,
    revision: 6,
    blockIds: [201]
};

function mockFetch(
    body,
    status = 200,
    expectedRevision = 5,
    expectedBlocks = blocks
) {
    globalThis.fetch = async (url, options) => {
        assert.equal(url, '/pages/101/blocks/bulk');
        assert.equal(options.method, 'POST');
        assert.equal(options.credentials, 'same-origin');
        assert.equal(options.headers.Accept, 'application/json');
        assert.equal(
            options.headers['Content-Type'],
            'application/json'
        );
        assert.equal(
            options.headers['X-CSRF-TOKEN'],
            'test-token'
        );

        assert.deepEqual(JSON.parse(options.body), {
            schema_version: 1,
            revision: expectedRevision,
            blocks: expectedBlocks
        });

        assert.ok(options.signal instanceof AbortSignal);

        return new Response(JSON.stringify(body), {
            status,
            headers: {
                'Content-Type': 'application/json'
            }
        });
    };
}

function save(
    pageId = 101,
    revision = 5,
    targetBlocks = blocks,
    csrfToken = 'test-token'
) {
    return BlockApiClient.saveBlocks(
        pageId,
        revision,
        targetBlocks,
        csrfToken
    );
}

test.afterEach(() => {
    globalThis.fetch = originalFetch;
});

test('01: Valid save response', async () => {
    mockFetch(valid);

    assert.deepEqual(await save(), valid);
});

test('02: Empty blocks and revision zero', async () => {
    const body = {
        success: true,
        revision: 1,
        blockIds: []
    };

    mockFetch(body, 200, 0, []);

    assert.deepEqual(await save(101, 0, []), body);
});

test('03: Multiple blocks and ID order', async () => {
    const multiple = [
        blocks[0],
        {
            ...blocks[0],
            id: 202,
            clientKey: 'b',
            sortOrder: 1
        }
    ];

    const body = {
        success: true,
        revision: 6,
        blockIds: [201, 202]
    };

    mockFetch(body, 200, 5, multiple);

    assert.deepEqual(
        await save(101, 5, multiple),
        body
    );
});

test('04: Invalid page ID', async () => {
    globalThis.fetch = async () => {
        assert.fail('fetch must not be called');
    };

    for (const id of [0, -1, 'abc', 1.5, null]) {
        await assert.rejects(
            save(id),
            /ページIDが不正/
        );
    }
});

test('05: Invalid revision', async () => {
    globalThis.fetch = async () => {
        assert.fail('fetch must not be called');
    };

    for (const revision of [
        -1,
        '5',
        null,
        1.5,
        NaN,
        Number.MAX_SAFE_INTEGER
    ]) {
        await assert.rejects(
            save(101, revision),
            /revisionが不正/
        );
    }
});

test('06: Invalid blocks', async () => {
    globalThis.fetch = async () => {
        assert.fail('fetch must not be called');
    };

    for (const value of [null, {}, 'invalid']) {
        await assert.rejects(
            save(101, 5, value),
            /保存対象のブロック形式が不正/
        );
    }
});

test('07: Invalid CSRF token', async () => {
    globalThis.fetch = async () => {
        assert.fail('fetch must not be called');
    };

    for (const token of ['', ' ', null, 123]) {
        await assert.rejects(
            save(101, 5, blocks, token),
            /CSRFトークンが不正/
        );
    }
});

const invalidCases = [
    ['08: Success false', {
        ...valid, success: false
    }],
    ['09: Missing revision', {
        ...valid, revision: undefined
    }],
    ['10: Revision unchanged', {
        ...valid, revision: 5
    }],
    ['11: Revision increased by two', {
        ...valid, revision: 7
    }],
    ['12: String revision', {
        ...valid, revision: '6'
    }],
    ['13: Missing blockIds', {
        ...valid, blockIds: undefined
    }],
    ['14: Invalid blockIds type', {
        ...valid, blockIds: {}
    }],
    ['15: Block ID count mismatch', {
        ...valid, blockIds: []
    }],
    ['16: Negative block ID', {
        ...valid, blockIds: [-1]
    }],
    ['17: String block ID', {
        ...valid, blockIds: ['201']
    }],
    ['18: Null response', null],
    ['19: Array response', []]
];

for (const [name, body] of invalidCases) {
    test(name, async () => {
        mockFetch(body);

        await assert.rejects(
            save(),
            /レスポンス形式が不正/
        );
    });
}

test('20: Duplicate block IDs', async () => {
    const multiple = [
        blocks[0],
        {
            ...blocks[0],
            id: 202,
            clientKey: 'b',
            sortOrder: 1
        }
    ];

    mockFetch(
        {
            ...valid,
            blockIds: [201, 201]
        },
        200,
        5,
        multiple
    );

    await assert.rejects(
        save(101, 5, multiple),
        /レスポンス形式が不正/
    );
});

for (const [name, status] of [
    ['21: HTTP 409 conflict', 409],
    ['22: HTTP 422 validation error', 422],
    ['23: HTTP 500 server error', 500],
    ['24: HTTP 419 CSRF error', 419]
]) {
    test(name, async () => {
        mockFetch({
            success: false
        }, status);

        await assert.rejects(
            save(),
            { status }
        );
    });
}

test('25: Network failure', async () => {
    globalThis.fetch = async () => {
        throw new TypeError('Network failure');
    };

    await assert.rejects(
        save(),
        /Network failure/
    );
});

test('26: Invalid JSON', async () => {
    globalThis.fetch = async () =>
        new Response('invalid-json', {
            status: 200
        });

    await assert.rejects(
        save(),
        SyntaxError
    );
});

test('27: Timeout error', async () => {
    globalThis.fetch = async () => {
        throw new DOMException(
            'Request timed out',
            'TimeoutError'
        );
    };

    await assert.rejects(
        save(),
        { name: 'TimeoutError' }
    );
});

test('28: Existing block ID must not change', async () => {
    mockFetch({
        ...valid,
        blockIds: [999]
    });

    await assert.rejects(
        save(),
        /レスポンス形式が不正/
    );
});

test('29: Existing block IDs must not be swapped', async () => {
    const multiple = [
        blocks[0],
        {
            ...blocks[0],
            id: 202,
            clientKey: 'b',
            sortOrder: 1
        }
    ];

    mockFetch(
        {
            ...valid,
            blockIds: [202, 201]
        },
        200,
        5,
        multiple
    );

    await assert.rejects(
        save(101, 5, multiple),
        /レスポンス形式が不正/
    );
});

test('30: New block can receive a new ID', async () => {
    const newBlock = {
        ...blocks[0]
    };

    delete newBlock.id;

    const target = [newBlock];

    const body = {
        ...valid,
        blockIds: [301]
    };

    mockFetch(body, 200, 5, target);

    assert.deepEqual(
        await save(101, 5, target),
        body
    );
});

test('31: Existing and new blocks can be saved together', async () => {
    const newBlock = {
        ...blocks[0],
        clientKey: 'b',
        sortOrder: 1
    };

    delete newBlock.id;

    const target = [
        blocks[0],
        newBlock
    ];

    const body = {
        ...valid,
        blockIds: [201, 301]
    };

    mockFetch(body, 200, 5, target);

    assert.deepEqual(
        await save(101, 5, target),
        body
    );
});

test('32: Reject coercible invalid page IDs', async () => {
    let calls = 0;

    globalThis.fetch = async () => {
        calls++;
        return new Response(JSON.stringify(valid));
    };

    for (const id of [
        true,
        [101],
        '1e2',
        '0x65',
        ' 101 ',
        '101.0',
        '+101'
    ]) {
        await assert.rejects(
            save(id),
            /ページIDが不正/
        );
    }

    assert.equal(calls, 0);
});

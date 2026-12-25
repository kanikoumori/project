import test from 'node:test';
import assert from 'node:assert/strict';
import { BlockApiClient } from '../../../resources/js/editor/services/BlockApiClient.js';

const valid = {
    schema_version: 1,
    page_id: 101,
    revision: 5,
    blocks: [{ id: 201, type: 'heading' }]
};

const originalFetch = globalThis.fetch;

function mockFetch(body, status = 200) {
    globalThis.fetch = async (url, options) => {
        assert.equal(url, '/pages/101/blocks');
        assert.equal(options.method, 'GET');
        assert.equal(options.credentials, 'same-origin');
        assert.equal(options.headers.Accept, 'application/json');

        return new Response(JSON.stringify(body), {
            status,
            headers: {
                'Content-Type': 'application/json'
            }
        });
    };
}

test.afterEach(() => {
    globalThis.fetch = originalFetch;
});

test('01: Valid response', async () => {
    mockFetch(valid);
    assert.deepEqual(
        await BlockApiClient.getBlocks('101'),
        valid
    );
});

test('02: Empty blocks and revision zero', async () => {
    const body = {
        ...valid,
        revision: 0,
        blocks: []
    };

    mockFetch(body);

    assert.deepEqual(
        await BlockApiClient.getBlocks(101),
        body
    );
});

test('03: Invalid page ID', async () => {
    globalThis.fetch = async () => {
        assert.fail('fetch must not be called');
    };

    for (const id of [0, -1, 'abc', 1.5, null]) {
        await assert.rejects(
            BlockApiClient.getBlocks(id),
            /ページIDが不正/
        );
    }
});

const invalidCases = [
    ['04: Legacy array response', []],
    ['05: Invalid schema version', {
        ...valid, schema_version: 2
    }],
    ['06: Page ID mismatch', {
        ...valid, page_id: 999
    }],
    ['07: Missing revision', {
        ...valid, revision: undefined
    }],
    ['08: Negative revision', {
        ...valid, revision: -1
    }],
    ['09: String revision', {
        ...valid, revision: '5'
    }],
    ['10: Invalid blocks', {
        ...valid, blocks: {}
    }]
];

for (const [name, body] of invalidCases) {
    test(name, async () => {
        mockFetch(body);

        await assert.rejects(
            BlockApiClient.getBlocks(101),
            /レスポンス形式が不正/
        );
    });
}

test('11: HTTP 404', async () => {
    mockFetch({}, 404);

    await assert.rejects(
        BlockApiClient.getBlocks(101),
        { status: 404 }
    );
});

test('12: HTTP 500', async () => {
    mockFetch({}, 500);

    await assert.rejects(
        BlockApiClient.getBlocks(101),
        { status: 500 }
    );
});

test('13: Network failure', async () => {
    globalThis.fetch = async () => {
        throw new TypeError('Network failure');
    };

    await assert.rejects(
        BlockApiClient.getBlocks(101),
        /Network failure/
    );
});

test('14: Invalid JSON', async () => {
    globalThis.fetch = async () =>
        new Response('invalid-json', { status: 200 });

    await assert.rejects(
        BlockApiClient.getBlocks(101),
        SyntaxError
    );
});

test('15: Reject coercible invalid page IDs', async () => {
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
            BlockApiClient.getBlocks(id),
            /ページIDが不正/
        );
    }

    assert.equal(calls, 0);
});

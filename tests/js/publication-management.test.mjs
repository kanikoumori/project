import test from 'node:test';
import assert from 'node:assert/strict';
import {
    publicationLabel, publicationUrl, validatePublicationSummary, selectedPublicationPages,
} from '../../resources/js/dashboard/publication-management.js';

const siteId = 123;
const origin = 'https://saiton.example.test';
function fixture() {
    return {
        site_id: siteId, page_count: 4, published_page_count: 2, root_url: '/s/123', root_available: true,
        pages: [
            {page_id: 101, title: 'TOP', is_home: true, revision: 4, status: 'published', source_revision: 4, has_unpublished_changes: false, public_url: '/s/123/home'},
            {page_id: 102, title: '会社概要', is_home: false, revision: 3, status: 'published', source_revision: 2, has_unpublished_changes: true, public_url: '/s/123/about'},
            {page_id: 103, title: '問合せ', is_home: false, revision: 0, status: 'never_published', source_revision: null, has_unpublished_changes: false, public_url: null},
            {page_id: 104, title: '採用', is_home: false, revision: 2, status: 'unpublished', source_revision: 2, has_unpublished_changes: false, public_url: null},
        ],
    };
}
const validate = raw => validatePublicationSummary(raw, siteId, origin);

test('four distinct status labels and validated absolute public URL', () => {
    const data = validate(fixture());
    assert.deepEqual(data.pages.map(publicationLabel), ['公開中','公開中・変更あり','初回未公開','停止中']);
    assert.equal(data.pages[0].absolute_url, origin + '/s/123/home');
    assert.equal(data.pages[2].absolute_url, null);
    assert.equal(data.pages[3].absolute_url, null);
});
test('empty site has no home or published pages', () => {
    const data = fixture();
    Object.assign(data, {pages: [], page_count: 0, published_page_count: 0, root_available: false});
    assert.deepEqual(validate(data).pages, []);
});
test('TOP stopped, another page published: root not available', () => {
    const data = fixture();
    Object.assign(data.pages[0], {status: 'unpublished', public_url: null});
    data.published_page_count = 1;
    data.root_available = false;
    assert.equal(validate(data).root_available, false);
});
test('selection uses current revisions and excludes unselected pages', () => {
    const data = validate(fixture());
    assert.deepEqual(selectedPublicationPages(data.pages, new Set([104, 102])), [{page_id:102,revision:3},{page_id:104,revision:2}]);
    assert.deepEqual(selectedPublicationPages(data.pages, new Set()), []);
    assert.throws(() => selectedPublicationPages(data.pages, new Set([999])));
});
for (const [name, change] of [
    ['another site', d => { d.site_id = 999; }],
    ['duplicate page IDs', d => { d.pages[1].page_id = d.pages[0].page_id; }],
    ['invalid page ID', d => { d.pages[0].page_id = Number.MAX_SAFE_INTEGER + 1; }],
    ['invalid revision', d => { d.pages[0].revision = '4'; }],
    ['unknown status', d => { d.pages[0].status = 'draft'; }],
    ['source revision in future', d => { d.pages[0].source_revision = 5; }],
    ['inconsistent changed status', d => { d.pages[1].has_unpublished_changes = false; }],
    ['never published with publication revision', d => { d.pages[2].source_revision = 0; }],
    ['non-public page with public URL', d => { d.pages[3].public_url = '/s/123/job'; }],
    ['multiple TOP pages', d => { d.pages[1].is_home = true; }],
    ['missing TOP page', d => { d.pages[0].is_home = false; }],
    ['incorrect count', d => { d.page_count = 2; }],
    ['incorrect published count', d => { d.published_page_count = 3; }],
    ['incorrect root availability', d => { d.root_available = false; }],
    ['incorrect root URL', d => { d.root_url = '/s/999'; }],
]) test('rejects ' + name, () => {
    const data = fixture();
    change(data);
    assert.throws(() => validate(data));
});

test('rejects external, cross-site, traversal, query, malformed public URLs', () => {
    for (const path of ['https://evil.example/s/123/home','//evil.example/s/123/home','/s/124/home',
        '/s/123/../other','/s/123/a/b','/s/123/%2Fhidden','/s/123/home?x=1',
        '/s/123/%ZZ','/s/123/']) {
        assert.throws(() => publicationUrl(path, siteId, origin), path);
    }
});

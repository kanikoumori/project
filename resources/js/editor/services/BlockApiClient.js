export class BlockApiClient {
    static SCHEMA_VERSION = 1;
        /**
     * ページIDを検証し、正の安全な整数に変換する
     */
    static normalizePageId(pageId) {
        if (
            typeof pageId !== 'number' &&
            (
                typeof pageId !== 'string' ||
                !/^[0-9]+$/.test(pageId)
            )
        ) {
            throw new Error('ページIDが不正です');
        }

        const normalizedPageId = Number(pageId);

        if (
            !Number.isSafeInteger(normalizedPageId) ||
            normalizedPageId <= 0
        ) {
            throw new Error('ページIDが不正です');
        }

        return normalizedPageId;
    }

    /**
     * B-01：ページのブロックとrevisionを取得する
     */
    static async getBlocks(pageId) {
        const normalizedPageId = this.normalizePageId(pageId);

        const response = await fetch(
            `/pages/${normalizedPageId}/blocks`,
            {
                method: 'GET',
                headers: {
                    'Accept': 'application/json'
                },
                credentials: 'same-origin',
                cache: 'no-store',
                signal: AbortSignal.timeout(30000)
            }
        );

        if (!response.ok) {
            const error = new Error(
                `ブロック取得失敗 (HTTP ${response.status})`
            );

            error.status = response.status;
            throw error;
        }

        const result = await response.json();

        // 新APIのレスポンス形式を検証する
        if (
            !result ||
            typeof result !== 'object' ||
            Array.isArray(result) ||
            result.schema_version !== this.SCHEMA_VERSION ||
            result.page_id !== normalizedPageId ||
            !Number.isSafeInteger(result.revision) ||
            result.revision < 0 ||
            !Array.isArray(result.blocks)
        ) {
            throw new Error(
                'ブロック取得APIのレスポンス形式が不正です'
            );
        }

        return result;
    }
        /**
     * B-02：revisionを指定してブロックを一括保存する
     */
    static async saveBlocks(pageId, revision, blocks, csrfToken) {
                const normalizedPageId = this.normalizePageId(pageId);

        if (
            !Number.isSafeInteger(revision) ||
            revision < 0 ||
            revision >= Number.MAX_SAFE_INTEGER
        ) {
            throw new Error('revisionが不正です');
        }

        if (!Array.isArray(blocks)) {
            throw new Error('保存対象のブロック形式が不正です');
        }

        if (
            typeof csrfToken !== 'string' ||
            csrfToken.trim() === ''
        ) {
            throw new Error('CSRFトークンが不正です');
        }

        const response = await fetch(
            `/pages/${normalizedPageId}/blocks/bulk`,
            {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Accept': 'application/json',
                    'X-CSRF-TOKEN': csrfToken
                },
                credentials: 'same-origin',
                body: JSON.stringify({
                    schema_version: this.SCHEMA_VERSION,
                    revision,
                    blocks
                }),
                signal: AbortSignal.timeout(30000)
            }
        );

        if (!response.ok) {
            const error = new Error(
                `保存失敗 (HTTP ${response.status})`
            );

            error.status = response.status;

            throw error;
        }

        const result = await response.json();

        if (
            !result ||
            typeof result !== 'object' ||
            Array.isArray(result) ||
            result.success !== true ||
            !Number.isSafeInteger(result.revision) ||
            result.revision !== revision + 1 ||
            !Array.isArray(result.blockIds) ||
            result.blockIds.length !== blocks.length ||
            !result.blockIds.every(
                id => Number.isSafeInteger(id) && id > 0
            ) ||
            new Set(result.blockIds).size !== result.blockIds.length ||
            blocks.some(
                (block, index) =>
                    block.id !== undefined &&
                    block.id !== result.blockIds[index]
            )
        ) {
            throw new Error('保存APIのレスポンス形式が不正です');
        }

        return result;
    }
}

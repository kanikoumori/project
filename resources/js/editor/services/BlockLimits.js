// R04 / R05 / D07: ページ単位のブロック数とコンテナの入れ子上限。
export const MAX_PAGE_BLOCKS = 200;
export const MAX_CONTAINER_DEPTH = 5;

const isBlock = element => element?.classList.contains('block');
const isContainer = element =>
    isBlock(element) && element.dataset.type === 'container';

// Serializerと同じく、コンテナ自身とすべての配下ブロックを数える。
export function canAddBlock(canvas) {
    return Boolean(canvas) &&
        canvas.querySelectorAll('.block').length < MAX_PAGE_BLOCKS;
}

function countContainerAncestors(element, stopBefore) {
    let depth = 0;
    for (let current = element;
        current && current !== stopBefore;
        current = current.parentElement) {
        if (isContainer(current)) depth++;
    }
    return depth;
}

function getSubtreeContainerDepth(block) {
    // 通常ブロックは階層を増やさない。コンテナ自身は1階層。
    let depth = isContainer(block) ? 1 : 0;
    const stopBefore = block.parentElement;
    for (const child of block.querySelectorAll('.block')) {
        if (isContainer(child)) {
            depth = Math.max(depth, countContainerAncestors(child, stopBefore));
        }
    }
    return depth;
}

export function canMoveBlock(canvas, dragged, destination) {
    if (!canvas || !isBlock(dragged) || !destination ||
        !canvas.contains(dragged) || !canvas.contains(destination)) {
        return false;
    }

    // 既存の自己・子孫への移動拒否を維持する。
    if (dragged.contains(destination)) return false;

    // Sortableの移動先はキャンバスまたはコンテナの直接の内容領域。
    if (destination !== canvas &&
        (!destination.classList.contains('container-content') ||
            !isContainer(destination.parentElement))) {
        return false;
    }

    const destinationDepth = countContainerAncestors(destination, canvas);
    const subtreeDepth = getSubtreeContainerDepth(dragged);

    // ページ内移動は個数を増やさないため、200個制限は再判定しない。
    return destinationDepth + subtreeDepth <= MAX_CONTAINER_DEPTH;
}

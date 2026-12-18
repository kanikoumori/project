import { writeItemText } from '../services/ListEditableUtils.js';

export class ListBlock{
    static create(){
        const block = document.createElement('div');

        block.className = 'block list-block p-2 rounded';

        const list = document.createElement('ul');
        list.className = 'editor-list';
        list.contentEditable = 'true';
        list.style.color = '#000000';
        list.style.fontSize = '16px';
        list.style.listStyleType = 'disc';
        list.style.listStylePosition = 'outside';

        const item = document.createElement('li');

        item.style.color = '#000000';
        item.style.fontSize = '16px';
        item.style.fontWeight = '400';
        item.style.fontStyle = 'normal';

        writeItemText(item, '');

        list.appendChild(item);
        block.appendChild(list);
        block.dataset.type = 'list';
        block.dataset.listStyle = 'disc';
        block.dataset.listFontSize = '16';
        block.dataset.listPosition = 'outside';
        block.dataset.listColor = '#000000';

        return block;
    }
}
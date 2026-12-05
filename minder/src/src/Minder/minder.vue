<template>
    <div :id="id" class="container"></div>
</template>

<style scoped>
.container {
    font-family: Arial, Hiragino Sans GB, Microsoft YaHei, WenQuanYi Micro Hei, sans-serif;
}
</style>
<script>
import {generateMixed} from 'vue-kityminder-ggg/src/utils/index.js';
import 'vue-kityminder-ggg/examples/styles/minder.css';
import JSPDF from 'jspdf';

export default {
    name: 'mind-editor',
    props: {
        value: {
            type: Object,
            default: function () {
                return {}
            }
        },
        readOnly: {
            type: Boolean,
            default: false
        },
        id: {
            type: String,
            default: 'minder-component-' + generateMixed(12)
        },
    },
    data() {
        return {
            kmEditor: null,
            minder: null,
            bakValue: '',
            selTimer: null,
            userInteracted: false,
            barVisible: false,
            downInfo: null,
            selectionChangedDuringClick: false,
            _syntheticMouseUp: false,
        };
    },
    beforeDestroy() {
        if (this.selTimer) {
            clearTimeout(this.selTimer);
            this.selTimer = null;
        }
        const el = document.getElementById(this.id);
        if (el && this._onContextMenu) {
            el.removeEventListener('contextmenu', this._onContextMenu, true);
        }
        if (el && this._onMouseDown) {
            el.removeEventListener('mousedown', this._onMouseDown, true);
        }
        if (el && this._onMouseUp) {
            el.removeEventListener('mouseup', this._onMouseUp, true);
        }
        if (this._onKeyDown) {
            document.removeEventListener('keydown', this._onKeyDown, true);
        }
    },
    methods: {
        isEditingNode() {
            try {
                if (this.kmEditor && this.kmEditor.fsm && this.kmEditor.fsm.state() === 'input') {
                    return true;
                }
            } catch (_e) {
                // ignore
            }
            const active = document.activeElement;
            return !!(active && (active.tagName === 'TEXTAREA' || active.tagName === 'INPUT') && active.offsetParent !== null);
        },
        buildSelectionPayload() {
            if (!this.minder) {
                return {selection: null, rect: null};
            }
            const nodes = this.minder.getSelectedNodes ? (this.minder.getSelectedNodes() || []) : [];
            if (!nodes.length) {
                return {selection: null, rect: null};
            }
            const items = [];
            let minL = Infinity;
            let minT = Infinity;
            let maxR = -Infinity;
            let maxB = -Infinity;

            for (let i = 0; i < nodes.length; i++) {
                const node = nodes[i];
                if (!node) continue;
                const data = node.getData ? (node.getData() || {}) : {};
                const text = String(data.text || '').trim();
                const id = String(data.id || '');
                const path = [];
                let cur = node;
                while (cur) {
                    const t = String((cur.getData && cur.getData('text')) || '').trim();
                    if (t) path.unshift(t);
                    cur = cur.getParent ? cur.getParent() : null;
                }
                const children = node.getChildren ? (node.getChildren() || []) : [];
                const childNames = children
                    .slice(0, 8)
                    .map(c => String((c.getData && c.getData('text')) || '').trim())
                    .filter(Boolean);
                items.push({id, text, path: path.join(' > '), childrenCount: children.length, childNames});

                try {
                    const rc = node.getRenderContainer ? node.getRenderContainer() : null;
                    const domNode = rc && rc.node;
                    let box = null;
                    if (domNode && typeof domNode.getBoundingClientRect === 'function') {
                        const domRect = domNode.getBoundingClientRect();
                        if (domRect && (domRect.width > 0 || domRect.height > 0)) {
                            box = domRect;
                        }
                    }
                    if (!box && node.getRenderBox) {
                        box = node.getRenderBox('screen');
                    }
                    if (box && isFinite(box.left) && isFinite(box.top)) {
                        if (box.left < minL) minL = box.left;
                        if (box.top < minT) minT = box.top;
                        if (box.right > maxR) maxR = box.right;
                        if (box.bottom > maxB) maxB = box.bottom;
                    }
                } catch (_e) {
                    // ignore
                }
            }

            if (!items.length) {
                return {selection: null, rect: null};
            }

            let summaryText = '';
            if (items.length === 1) {
                const it = items[0];
                summaryText = `思维导图节点「${it.text || '未命名'}」（ID: ${it.id}${it.path ? `，路径: ${it.path}` : ''}）`;
                if (it.childNames.length > 0) {
                    summaryText += `\n当前子节点：${it.childNames.join('、')}${it.childrenCount > it.childNames.length ? ` 等共 ${it.childrenCount} 个` : ''}`;
                }
            } else {
                summaryText = `已选 ${items.length} 个思维导图节点：\n` + items.slice(0, 20).map(it => `- 「${it.text || '未命名'}」[id:${it.id}]`).join('\n');
            }
            const label = items.length === 1 ? (items[0].text || '节点') : `已选 ${items.length} 个节点`;

            let rect = null;
            if (isFinite(minL) && isFinite(minT) && isFinite(maxR) && isFinite(maxB)) {
                rect = {
                    x: Math.round((minL + maxR) / 2),
                    topY: Math.round(minT - 8),
                    bottomY: Math.round(maxB + 8),
                    bounds: {left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight},
                };
            }
            return {
                selection: {text: summaryText, label, count: items.length},
                rect,
            };
        },
        hideBar() {
            if (this.selTimer) {
                clearTimeout(this.selTimer);
                this.selTimer = null;
            }
            this.barVisible = false;
            this.$emit('selectionClear');
        },
        isPointInSelectedNode(clientX, clientY) {
            if (!this.minder || typeof this.minder.getSelectedNodes !== 'function') {
                return false;
            }
            const nodes = this.minder.getSelectedNodes() || [];
            for (let i = 0; i < nodes.length; i++) {
                const node = nodes[i];
                const rc = node && node.getRenderContainer ? node.getRenderContainer() : null;
                const domNode = rc && rc.node;
                if (domNode && typeof domNode.getBoundingClientRect === 'function') {
                    const r = domNode.getBoundingClientRect();
                    if (clientX >= r.left - 4 && clientX <= r.right + 4 && clientY >= r.top - 4 && clientY <= r.bottom + 4) {
                        return true;
                    }
                }
            }
            return false;
        },
        emitSelectionSoon() {
            if (this.selTimer) {
                clearTimeout(this.selTimer);
            }
            this.selTimer = setTimeout(() => {
                this.selTimer = null;
                if (this.isEditingNode()) {
                    this.hideBar();
                    return;
                }
                const payload = this.buildSelectionPayload();
                this.barVisible = Boolean(payload && payload.selection && payload.rect);
                this.$emit('selectionChange', payload);
            }, 40);
        },
        execCommand(command, value) {
            if (this.readOnly === true) {
                this.minder.enable();
                this.$nextTick(_ => {
                    this.minder.execCommand(command, value);
                    this.$nextTick(_ => {
                        this.minder.disable();
                    });
                });
            } else {
                this.minder.execCommand(command, value);
            }
        },
        exportHandle(n, filename) {
            filename = filename || (this.value.root.data.text || 'Untitled');
            if (n === 0 || n === 'png') {
                this.minder.exportData('png').then(content => {
                    let element = document.createElement('a');
                    element.setAttribute('href', content);
                    element.setAttribute('download', filename);
                    element.style.display = 'none';
                    document.body.appendChild(element);
                    element.click();
                    document.body.removeChild(element);
                });
            } else if (n === 1 || n === 'pdf') {
                this.minder.exportData('png').then(content => {
                    let doc = new JSPDF();
                    doc.addImage(content, 'PNG', 0, 0, 0, 0);
                    doc.save(`${filename}.pdf`);
                });
            }
        },
        goCenter() {
            this.minder?.execCommand("camera", this.minder.getRoot(), 600);
        },
        removeAllSelected() {
            this.minder?.removeAllSelectedNodes();
        },
        rendData() {
            this.$nextTick(_ => {
                setTimeout(_ => {
                    if (this.minder !== null) {
                        if (this.bakValue == JSON.stringify(this.value)) {
                            return;
                        }
                        this.bakValue = JSON.stringify(this.value);
                        this.minder.importJson(this.value);
                        return;
                    }
                    window.__minderReadOnly = this.readOnly;
                    const Editor = require('./editor');
                    const hostEl = document.getElementById(this.id);
                    this.kmEditor = new Editor(hostEl);
                    // 仅拦截右键触发的圆环 Hotbox（仍保留 Space 键呼出），不阻断 mouseup 冒泡，避免卡在右键拖动画布状态
                    if (this.kmEditor && this.kmEditor.fsm && typeof this.kmEditor.fsm.jump === 'function') {
                        const fsm = this.kmEditor.fsm;
                        const origJump = fsm.jump.bind(fsm);
                        fsm.jump = (state, reason, ...rest) => {
                            if (state === 'hotbox' && reason === 'content-menu') {
                                return fsm.state();
                            }
                            return origJump(state, reason, ...rest);
                        };
                    }
                    this.minder = window.editor = this.kmEditor.minder;
                    this.bakValue = JSON.stringify(this.value);
                    this.minder.importJson(this.value);
                    if (this.readOnly === true) {
                        this.minder.removeAllSelectedNodes();
                        this.minder.disable();
                        this.minder.execCommand('Hand');
                    }
                    this.$emit('minderHandle', this.minder);
                    this.minder.on('contentchange', _ => {
                        const newJson = this.minder.exportJson();
                        if (this.bakValue == JSON.stringify(newJson)) {
                            return;
                        }
                        this.bakValue = JSON.stringify(newJson);
                        this.$emit('input', newJson);
                    });
                    this.minder.on('selectionchange', _ => {
                        this.selectionChangedDuringClick = true;
                        if (!this.userInteracted) {
                            return;
                        }
                        this.emitSelectionSoon();
                    });
                    this.minder.on('viewchange', _ => {
                        this.hideBar();
                    });
                    this._onMouseDown = (e) => {
                        this.userInteracted = true;
                        if (e.button === 0) {
                            this.selectionChangedDuringClick = false;
                            this.downInfo = {
                                x: e.clientX,
                                y: e.clientY,
                                wasBarVisible: this.barVisible,
                            };
                        }
                    };
                    this._onMouseUp = (e) => {
                        if (this._syntheticMouseUp) {
                            return;
                        }
                        if (e.button !== 0 || !this.downInfo) {
                            return;
                        }
                        const info = this.downInfo;
                        this.downInfo = null;
                        const dist = Math.hypot(e.clientX - info.x, e.clientY - info.y);
                        // 拖拽或双击（进入编辑）直接隐藏浮条
                        if (dist > 6 || e.detail >= 2) {
                            this.hideBar();
                            return;
                        }
                        const clickX = e.clientX;
                        const clickY = e.clientY;
                        setTimeout(() => {
                            if (this.isEditingNode()) {
                                this.hideBar();
                                return;
                            }
                            // 选区未变化（点击了当前已选中的同一节点）：在显示/隐藏之间循环切换
                            if (!this.selectionChangedDuringClick && this.isPointInSelectedNode(clickX, clickY)) {
                                if (info.wasBarVisible) {
                                    this.hideBar();
                                } else {
                                    this.emitSelectionSoon();
                                }
                            }
                        }, 10);
                    };
                    this._onKeyDown = (e) => {
                        this.userInteracted = true;
                        if (e.key === 'Shift' || e.key === 'Control' || e.key === 'Alt' || e.key === 'Meta') return;
                        this.hideBar();
                    };
                    document.addEventListener('keydown', this._onKeyDown, true);
                    this._onContextMenu = (e) => {
                        e.preventDefault();
                        this.userInteracted = true;
                        this.downInfo = null;
                        // 主动通知 KityMinder 结束右键画布拖拽，防止弹出父页面菜单后 iframe 丢失 mouseup 导致鼠标悬停持续拖动画布
                        if (hostEl) {
                            this._syntheticMouseUp = true;
                            try {
                                const endEvt = new MouseEvent('mouseup', {
                                    bubbles: true,
                                    cancelable: true,
                                    button: 2,
                                    buttons: 0,
                                    clientX: e.clientX,
                                    clientY: e.clientY,
                                });
                                (e.target || hostEl).dispatchEvent(endEvt);
                                window.dispatchEvent(new MouseEvent('mouseup', {
                                    bubbles: true,
                                    cancelable: true,
                                    button: 2,
                                    buttons: 0,
                                    clientX: e.clientX,
                                    clientY: e.clientY,
                                }));
                            } finally {
                                this._syntheticMouseUp = false;
                            }
                        }
                        if (this.kmEditor) {
                            try {
                                if (this.kmEditor.hotbox && typeof this.kmEditor.hotbox.active === 'function') {
                                    this.kmEditor.hotbox.active('idle');
                                }
                                if (this.kmEditor.fsm && typeof this.kmEditor.fsm.jump === 'function') {
                                    this.kmEditor.fsm.jump('normal', 'contextmenu');
                                }
                            } catch (_err) {
                                // ignore
                            }
                        }
                        this.hideBar();
                        const payload = this.buildSelectionPayload();
                        this.$emit('contextMenu', {
                            x: e.clientX,
                            y: e.clientY,
                            selection: payload.selection,
                        });
                    };
                    if (hostEl) {
                        hostEl.addEventListener('mousedown', this._onMouseDown, true);
                        hostEl.addEventListener('mouseup', this._onMouseUp, true);
                        hostEl.addEventListener('contextmenu', this._onContextMenu, true);
                    }
                }, 300)
            });
        }
    },
    watch: {
        value: {
            handler: function (newObj) {
                if (typeof newObj !== "object" || newObj === null) {
                    newObj = {
                        root: newObj,
                        theme: "fresh-blue",
                        template: "default",
                    };
                }
                if (typeof newObj.root !== "object" || newObj.root === null || newObj.root.length == 0) {
                    newObj.root = {
                        data: {
                            id: generateMixed(12),
                            text: 'Default',
                        },
                        children: []
                    }
                }
                if (typeof newObj.theme !== "string") {
                    newObj.theme = "fresh-blue";
                }
                if (typeof newObj.template !== "string") {
                    newObj.template = "default";
                }
                this.rendData();
            },
            deep: true,
            immediate: true
        }
    }
};
</script>

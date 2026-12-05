/**
 * DooTask AI Bridge for Draw.io (32.x+)
 * - Reports live selected shapes/edges and their screen bounding box to the DooTask host page
 *   so the AI floating assistant & SelectionAiBar stay in sync.
 * - Injects a top-positioned "AI" submenu into Draw.io's native right-click popup menu.
 * - Respects host aiEnabled flag (hidden automatically when AI assistant is disabled).
 */
;(function (window) {
    'use strict';

    var aiEnabled = false;
    var lang = (typeof urlParams === 'object' && urlParams && urlParams.lang) || 'zh';
    var attachedUi = null;

    function isZh() {
        return /^zh/i.test(String(lang || ''));
    }

    function postToHost(payload) {
        if (!window.parent || window.parent === window) {
            return;
        }
        try {
            window.parent.postMessage(JSON.stringify(payload), '*');
        } catch (_e) {
            // ignore
        }
    }

    function stripHtml(raw) {
        if (!raw) {
            return '';
        }
        var s = String(raw);
        if (s.indexOf('<') === -1) {
            return s.replace(/\s+/g, ' ').trim();
        }
        var div = document.createElement('div');
        div.innerHTML = s;
        return (div.textContent || div.innerText || '').replace(/\s+/g, ' ').trim();
    }

    function cellText(graph, cell) {
        if (!cell) {
            return '';
        }
        try {
            return stripHtml(graph.convertValueToString(cell));
        } catch (_e) {
            return stripHtml(cell.value);
        }
    }

    function buildSelection(ui) {
        var graph = ui && ui.editor && ui.editor.graph;
        if (!graph) {
            return {selection: null, rect: null};
        }
        var cells = graph.getSelectionCells ? (graph.getSelectionCells() || []) : [];
        if (!cells.length) {
            return {selection: null, rect: null};
        }
        var items = [];
        var minL = Infinity;
        var minT = Infinity;
        var maxR = -Infinity;
        var maxB = -Infinity;
        var container = graph.container;
        var cRect = container ? container.getBoundingClientRect() : {left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight};
        var scrollL = container ? container.scrollLeft : 0;
        var scrollT = container ? container.scrollTop : 0;

        for (var i = 0; i < cells.length; i++) {
            var cell = cells[i];
            if (!cell) continue;
            var label = cellText(graph, cell);
            var isEdge = typeof cell.isEdge === 'function' && cell.isEdge();
            var info = {id: String(cell.id || ''), label: label, type: isEdge ? 'edge' : 'node'};
            if (isEdge) {
                var src = cell.source ? cellText(graph, cell.source) : '';
                var tgt = cell.target ? cellText(graph, cell.target) : '';
                if (src || tgt) {
                    info.edge = (src || '?') + ' -> ' + (tgt || '?');
                }
            }
            items.push(info);

            var state = graph.view && graph.view.getState ? graph.view.getState(cell) : null;
            if (state && typeof state.x === 'number' && typeof state.y === 'number') {
                var l = cRect.left + state.x - scrollL;
                var t = cRect.top + state.y - scrollT;
                var r = l + (state.width || 0);
                var b = t + (state.height || 0);
                if (l < minL) minL = l;
                if (t < minT) minT = t;
                if (r > maxR) maxR = r;
                if (b > maxB) maxB = b;
            }
        }

        if (!items.length) {
            return {selection: null, rect: null};
        }

        var lines = [];
        for (var j = 0; j < Math.min(items.length, 20); j++) {
            var it = items[j];
            if (it.type === 'edge') {
                lines.push('- 连线' + (it.label ? '「' + it.label + '」' : '') + (it.edge ? ' (' + it.edge + ')' : '') + ' [id:' + it.id + ']');
            } else {
                lines.push('- 节点' + (it.label ? '「' + it.label + '」' : '（无文字）') + ' [id:' + it.id + ']');
            }
        }
        var summaryText = items.length === 1
            ? (items[0].type === 'edge'
                ? ('流程图连线' + (items[0].label ? '「' + items[0].label + '」' : '') + (items[0].edge ? ' (' + items[0].edge + ')' : '') + ' [id:' + items[0].id + ']')
                : ('流程图节点' + (items[0].label ? '「' + items[0].label + '」' : '（无文字）') + ' [id:' + items[0].id + ']'))
            : ('已选 ' + items.length + ' 个流程图元素：\n' + lines.join('\n'));
        var shortLabel = items.length === 1
            ? (items[0].label || (items[0].type === 'edge' ? '连线' : '节点') + ' #' + items[0].id)
            : ('已选 ' + items.length + ' 个元素');

        var rect = null;
        if (isFinite(minL) && isFinite(minT) && isFinite(maxR) && isFinite(maxB)) {
            // Add extra vertical offset so the floating bar never collides with Draw.io's resize/connection handles
            rect = {
                x: Math.round((minL + maxR) / 2),
                topY: Math.round(minT - 14),
                bottomY: Math.round(maxB + 14),
                bounds: {
                    left: Math.round(cRect.left),
                    top: Math.round(cRect.top),
                    right: Math.round(cRect.right),
                    bottom: Math.round(cRect.bottom),
                },
            };
        }

        return {
            selection: {
                text: summaryText,
                label: shortLabel,
                count: items.length,
            },
            rect: rect,
        };
    }

    function attachBridge(ui) {
        if (!ui || ui.__dootaskAiAttached) {
            return;
        }
        ui.__dootaskAiAttached = true;
        attachedUi = ui;
        var graph = ui.editor && ui.editor.graph;
        if (!graph) {
            return;
        }

        var clearBar = function () {
            postToHost({event: 'dootaskSelectionClear'});
        };

        var emitSelection = function () {
            if (graph.isEditing && graph.isEditing()) {
                clearBar();
                return;
            }
            var built = buildSelection(ui);
            postToHost({
                event: 'dootaskSelection',
                selection: built.selection,
                rect: built.rect,
            });
        };

        var selModel = graph.getSelectionModel && graph.getSelectionModel();
        if (selModel && selModel.addListener && window.mxEvent) {
            selModel.addListener(window.mxEvent.CHANGE, function () {
                setTimeout(emitSelection, 30);
            });
        }

        if (graph.view && graph.view.addListener && window.mxEvent) {
            graph.view.addListener(window.mxEvent.SCALE_AND_TRANSLATE, clearBar);
            graph.view.addListener(window.mxEvent.TRANSLATE, clearBar);
            graph.view.addListener(window.mxEvent.SCALE, clearBar);
        }
        if (graph.addListener && window.mxEvent) {
            graph.addListener(window.mxEvent.START_EDITING, clearBar);
            graph.addListener(window.mxEvent.CELLS_MOVED, clearBar);
            graph.addListener(window.mxEvent.CELLS_RESIZED, clearBar);
        }

        // Inject top-positioned "AI" submenu in Draw.io's native right-click popup menu
        if (ui.menus && typeof ui.menus.createPopupMenu === 'function') {
            var origCreatePopupMenu = ui.menus.createPopupMenu;
            ui.menus.createPopupMenu = function (menu, cell, evt) {
                clearBar();
                if (aiEnabled) {
                    var built = buildSelection(ui);
                    var hasSel = !!(built.selection && built.selection.text);
                    var readonly = typeof graph.isEnabled === 'function' && !graph.isEnabled();
                    var zh = isZh();

                    var sendAi = function (action, promptZh, promptEn, autoSend) {
                        var latest = buildSelection(ui);
                        postToHost({
                            event: 'dootaskAiMenu',
                            action: action,
                            prompt: zh ? promptZh : promptEn,
                            autoSend: autoSend === true,
                            selection: latest.selection,
                        });
                    };

                    var sub = menu.addItem('AI', null, null, null, null, true);
                    menu.addItem(
                        zh ? (hasSel ? '用 AI 处理选中元素…' : '问 AI…') : (hasSel ? 'Ask AI about selection…' : 'Ask AI…'),
                        null,
                        function () { sendAi('ask', '', '', false); },
                        sub
                    );
                    menu.addSeparator(sub);
                    menu.addItem(
                        zh ? (hasSel ? '解释选中流程' : '解释当前流程图') : (hasSel ? 'Explain selection' : 'Explain diagram'),
                        null,
                        function () {
                            sendAi(
                                'explain',
                                hasSel
                                    ? '请结合当前流程图上下文，详细解释所选中节点/连线的业务含义与上下游关系。'
                                    : '请阅读当前流程图，梳理并解释整体业务流程、关键分支与角色职责。',
                                hasSel
                                    ? 'Please explain the selected diagram elements and their upstream/downstream relationships.'
                                    : 'Please read and explain the overall workflow and key branches of this diagram.',
                                true
                            );
                        },
                        sub
                    );
                    if (!readonly) {
                        menu.addItem(
                            zh ? '扩展下游分支与节点' : 'Expand downstream branches',
                            null,
                            function () {
                                sendAi(
                                    'expand',
                                    hasSel
                                        ? '请基于当前选中的流程图节点，补充合理的下游步骤、异常分支和连线，并直接更新流程图。'
                                        : '请基于当前流程图，补充完善缺失的关键步骤、异常分支与连线，并直接更新流程图。',
                                    hasSel
                                        ? 'Based on the selected node, expand reasonable downstream steps and edge branches and update the diagram.'
                                        : 'Please expand and complete missing key steps and branches in this diagram.',
                                    true
                                );
                            },
                            sub
                        );
                        menu.addItem(
                            zh ? '优化节点文案与排版' : 'Polish labels & layout',
                            null,
                            function () {
                                sendAi(
                                    'polish',
                                    hasSel
                                        ? '请优化当前选中流程图节点的文案表述，使其更简洁专业，并直接更新流程图。'
                                        : '请优化当前流程图各节点的文案表述与整体结构层次，并直接更新流程图。',
                                    hasSel
                                        ? 'Please polish the text labels of the selected diagram nodes to be clearer and more concise.'
                                        : 'Please polish all node labels and clarify the structure of this diagram.',
                                    true
                                );
                            },
                            sub
                        );
                    }
                    menu.addItem(
                        zh ? '排查流程遗漏与隐患' : 'Review flow gaps',
                        null,
                        function () {
                            sendAi(
                                'review',
                                '请审阅当前流程图，指出可能遗漏的异常分支、审批回退路径、死循环或边界条件，并给出优化建议。',
                                'Please review this diagram for missing edge cases, fallback branches, or logical gaps.',
                                true
                            );
                        },
                        sub
                    );
                    menu.addSeparator();
                }
                return origCreatePopupMenu.apply(this, arguments);
            };
        }
    }

    window.addEventListener('message', function (event) {
        var data = event.data;
        if (typeof data === 'string' && data.charAt(0) === '{') {
            try {
                data = JSON.parse(data);
            } catch (_e) {
                return;
            }
        }
        if (!data || typeof data !== 'object') {
            return;
        }
        if (data.action === 'dootaskConfig') {
            aiEnabled = data.aiEnabled === true;
            if (typeof data.lang === 'string' && data.lang) {
                lang = data.lang;
            }
            if (!aiEnabled) {
                postToHost({event: 'dootaskSelectionClear'});
            }
        }
    });

    // Guarantee hooking EditorUi.prototype.init BEFORE App.main() constructs EditorUi
    var hookedInit = false;
    var hookedPlugin = false;
    var hookedAppMain = false;

    function hookEditorUi() {
        if (!hookedPlugin && window.Draw && typeof window.Draw.loadPlugin === 'function') {
            hookedPlugin = true;
            try {
                window.Draw.loadPlugin(attachBridge);
            } catch (_e) {
                // ignore
            }
        }
        if (!hookedInit && window.EditorUi && window.EditorUi.prototype && typeof window.EditorUi.prototype.init === 'function') {
            hookedInit = true;
            var origInit = window.EditorUi.prototype.init;
            window.EditorUi.prototype.init = function () {
                var ret = origInit.apply(this, arguments);
                try {
                    attachBridge(this);
                } catch (_e) {
                    // ignore
                }
                return ret;
            };
        }
        if (!hookedAppMain && window.App && typeof window.App.main === 'function') {
            hookedAppMain = true;
            var origMain = window.App.main;
            window.App.main = function () {
                hookEditorUi();
                return origMain.apply(this, arguments);
            };
        }
        return hookedInit || hookedPlugin;
    }

    // Run immediately, on window load capture (before main.js bubble listener), and fast poll until hooked
    hookEditorUi();
    window.addEventListener('load', hookEditorUi, true);
    var attempts = 0;
    var timer = setInterval(function () {
        if (attachedUi || (hookEditorUi() && hookedAppMain) || ++attempts > 1500) {
            clearInterval(timer);
        }
    }, 5);
})(window);

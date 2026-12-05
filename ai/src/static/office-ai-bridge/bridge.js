/**
 * DooTask OnlyOffice Background AI Bridge Plugin
 * - Runs silently as an OnlyOffice Community Edition background plugin (word / cell / slide).
 * - Reports live user selection to the DooTask host page so the AI floating assistant knows
 *   what text, cells, or slide is currently selected.
 * - Executes structured in-place editing, styling, commenting, and chart insertion commands
 *   inside the active collaborative OnlyOffice session with native Ctrl+Z undo grouping.
 */
(function (window) {
    'use strict';

    var SOURCE = 'dootask-office-ai';
    var SELECTION_POLL_MS = 1200;
    var MAX_EXCERPT_CHARS = 4000;
    var MAX_SELECTION_CHARS = 2000;

    var hostWindow = null;
    var hostOrigin = '';
    var bridgeToken = '';
    var initialized = false;
    var pollTimer = null;
    var pollBusy = false;
    var activeRpcCount = 0;
    var rpcQueue = Promise.resolve();
    var lastSelectionKey = '';
    var readyRetryTimer = null;
    var readyAttempts = 0;
    var contextMenuRegistered = false;

    function resolveHostWindow() {
        // Hierarchy: DooTask host -> frameEditor (OnlyOffice) -> plugin iframe (this window)
        try {
            if (window.parent && window.parent.parent && window.parent.parent !== window) {
                return window.parent.parent;
            }
        } catch (_e) {
            // ignore
        }
        try {
            if (window.top && window.top !== window) {
                return window.top;
            }
        } catch (_e) {
            // ignore
        }
        return window.parent !== window ? window.parent : null;
    }

    function detectSameOriginHost() {
        if (!hostWindow) {
            return '';
        }
        try {
            if (hostWindow.location && hostWindow.location.origin === window.location.origin) {
                return window.location.origin;
            }
        } catch (_e) {
            // Cross-origin host (e.g. Electron file:// or app://)
        }
        return '';
    }

    function postToHost(payload) {
        if (!hostWindow) {
            hostWindow = resolveHostWindow();
        }
        if (!hostWindow) {
            return;
        }
        var msg = Object.assign({source: SOURCE}, payload);
        if (bridgeToken) {
            msg.token = bridgeToken;
        }
        var targetOrigin = hostOrigin || detectSameOriginHost() || '*';
        try {
            hostWindow.postMessage(msg, targetOrigin);
        } catch (_e) {
            // ignore postMessage errors during teardown
        }
    }

    function editorType() {
        var info = window.Asc && window.Asc.plugin && window.Asc.plugin.info;
        if (!info) {
            return '';
        }
        if (info.editorSubType === 'pdf') {
            return 'pdf';
        }
        return info.editorType || '';
    }

    function callMethod(name, args) {
        return new Promise(function (resolve) {
            try {
                window.Asc.plugin.executeMethod(name, args || [], function (res) {
                    resolve(res);
                });
            } catch (e) {
                resolve({__error: e && e.message ? e.message : String(e)});
            }
        });
    }

    function callCommand(fn) {
        return new Promise(function (resolve) {
            try {
                window.Asc.plugin.callCommand(fn, false, true, function (res) {
                    resolve(res);
                });
            } catch (e) {
                resolve({__error: e && e.message ? e.message : String(e)});
            }
        });
    }

    async function withGroupAction(label, taskFn) {
        await callMethod('StartAction', ['GroupActions', label || 'DooTask AI']);
        try {
            return await taskFn();
        } finally {
            await callMethod('EndAction', ['GroupActions', label || 'DooTask AI']);
        }
    }

    function parseHexRgb(hex) {
        if (typeof hex !== 'string') {
            return null;
        }
        var clean = hex.trim().replace(/^#/, '');
        if (clean.length === 3) {
            clean = clean[0] + clean[0] + clean[1] + clean[1] + clean[2] + clean[2];
        }
        if (!/^[0-9a-fA-F]{6}$/.test(clean)) {
            return null;
        }
        return [
            parseInt(clean.slice(0, 2), 16),
            parseInt(clean.slice(2, 4), 16),
            parseInt(clean.slice(4, 6), 16),
        ];
    }

    function trimTo(text, maxChars) {
        if (typeof text !== 'string') {
            return '';
        }
        var t = text.trim();
        return t.length > maxChars ? t.slice(0, maxChars) : t;
    }

    // ------------------------------------------------------------------
    // Read live selection & visible context
    // ------------------------------------------------------------------

    async function readSelectionOnly() {
        var type = editorType();
        if (type === 'word') {
            var res = await callCommand(function () {
                try {
                    var doc = Api.GetDocument();
                    var range = doc.GetRangeBySelect();
                    var text = range ? range.GetText() : '';
                    return {text: typeof text === 'string' ? text : ''};
                } catch (_e) {
                    return {text: ''};
                }
            });
            var wordText = trimTo(res && res.text ? res.text : '', MAX_SELECTION_CHARS);
            return wordText ? {text: wordText} : null;
        }

        if (type === 'cell') {
            var cellRes = await callCommand(function () {
                try {
                    var ws = Api.GetActiveSheet();
                    var sel = Api.GetSelection();
                    if (!ws || !sel) {
                        return null;
                    }
                    var sheet = ws.GetName();
                    var address = sel.GetAddress(false, false, 'xlA1', false);
                    var rows = typeof sel.GetRowsCount === 'function' ? sel.GetRowsCount() : 1;
                    var cols = typeof sel.GetColumnsCount === 'function' ? sel.GetColumnsCount() : 1;
                    var isMulti = rows > 1 || cols > 1;
                    var val = typeof sel.GetValue2 === 'function' ? sel.GetValue2() : sel.GetValue();
                    var lines = [];
                    var nonEmpty = false;
                    if (Array.isArray(val)) {
                        var maxR = Math.min(val.length, 30);
                        for (var r = 0; r < maxR; r++) {
                            var rowArr = Array.isArray(val[r]) ? val[r] : [val[r]];
                            var maxC = Math.min(rowArr.length, 15);
                            var cells = [];
                            for (var c = 0; c < maxC; c++) {
                                var v = rowArr[c] === null || rowArr[c] === undefined ? '' : String(rowArr[c]);
                                if (v.trim() !== '') {
                                    nonEmpty = true;
                                }
                                cells.push(v);
                            }
                            lines.push(cells.join('\t'));
                        }
                    } else {
                        var s = val === null || val === undefined ? '' : String(val);
                        if (s.trim() !== '') {
                            nonEmpty = true;
                            lines.push(s);
                        }
                    }
                    if (!isMulti && !nonEmpty) {
                        return null;
                    }
                    return {
                        sheet: sheet,
                        address: address,
                        rows: rows,
                        cols: cols,
                        preview: lines.join('\n'),
                    };
                } catch (_e) {
                    return null;
                }
            });
            if (!cellRes || !cellRes.address) {
                return null;
            }
            var body = trimTo(cellRes.preview || '', MAX_SELECTION_CHARS - 80);
            var label = cellRes.sheet + '!' + cellRes.address;
            var text = body ? '[' + label + ']\n' + body : '[' + label + ']';
            return {
                text: trimTo(text, MAX_SELECTION_CHARS),
                label: label,
                range: cellRes.address,
                sheet: cellRes.sheet,
            };
        }

        if (type === 'slide') {
            var slideSel = await callMethod('GetSelectedText', [{Numbering: false, Math: false, ParaSeparator: '\n', TabSymbol: '\t', NewLineSeparator: '\n'}]);
            var sText = trimTo(typeof slideSel === 'string' ? slideSel : '', MAX_SELECTION_CHARS);
            return sText ? {text: sText} : null;
        }

        return null;
    }

    async function readFullState() {
        var type = editorType();
        var selection = await readSelectionOnly();

        if (type === 'word') {
            var wordState = await callCommand(function () {
                try {
                    var doc = Api.GetDocument();
                    var count = typeof doc.GetElementsCount === 'function' ? doc.GetElementsCount() : 0;
                    var curPar = typeof doc.GetCurrentParagraph === 'function' ? doc.GetCurrentParagraph() : null;
                    var curText = curPar && typeof curPar.GetText === 'function' ? curPar.GetText() : '';
                    var parts = [];
                    var total = 0;
                    for (var i = 0; i < count && total < 3800; i++) {
                        var el = doc.GetElement(i);
                        if (!el) {
                            continue;
                        }
                        var cls = typeof el.GetClassType === 'function' ? el.GetClassType() : '';
                        if (cls === 'paragraph' && typeof el.GetText === 'function') {
                            var t = (el.GetText() || '').trim();
                            if (t) {
                                parts.push(t);
                                total += t.length + 1;
                            }
                        } else if (cls === 'table' && typeof el.GetRowsCount === 'function') {
                            var rCount = Math.min(el.GetRowsCount(), 20);
                            for (var r = 0; r < rCount && total < 3800; r++) {
                                var row = el.GetRow(r);
                                if (!row || typeof row.GetCellsCount !== 'function') {
                                    continue;
                                }
                                var cCount = Math.min(row.GetCellsCount(), 12);
                                var rowCells = [];
                                for (var c = 0; c < cCount; c++) {
                                    var cell = row.GetCell(c);
                                    var ct = '';
                                    if (cell && typeof cell.GetContent === 'function') {
                                        var content = cell.GetContent();
                                        if (content && typeof content.GetElementsCount === 'function') {
                                            var pParts = [];
                                            for (var pi = 0; pi < content.GetElementsCount(); pi++) {
                                                var pe = content.GetElement(pi);
                                                if (pe && typeof pe.GetText === 'function') {
                                                    pParts.push((pe.GetText() || '').trim());
                                                }
                                            }
                                            ct = pParts.join(' ');
                                        }
                                    }
                                    rowCells.push(ct);
                                }
                                var line = '| ' + rowCells.join(' | ') + ' |';
                                parts.push(line);
                                total += line.length + 1;
                            }
                        }
                    }
                    return {
                        elements_count: count,
                        current_paragraph: curText ? curText.trim() : '',
                        excerpt: parts.join('\n'),
                    };
                } catch (e) {
                    return {error: e && e.message ? e.message : String(e)};
                }
            });
            return {
                editor_type: 'word',
                selection: selection,
                visible_excerpt: trimTo(wordState && wordState.excerpt ? wordState.excerpt : '', MAX_EXCERPT_CHARS) || undefined,
                meta: {
                    elements_count: wordState ? wordState.elements_count : 0,
                    current_paragraph: wordState ? wordState.current_paragraph : '',
                },
            };
        }

        if (type === 'cell') {
            var sheetState = await callCommand(function () {
                try {
                    var ws = Api.GetActiveSheet();
                    var sheets = Api.GetSheets ? Api.GetSheets().map(function (s) { return s.GetName(); }) : [];
                    var sel = Api.GetSelection();
                    var activeRange = sel ? sel.GetAddress(false, false, 'xlA1', false) : '';
                    var used = ws.GetUsedRange ? ws.GetUsedRange() : null;
                    var usedAddr = used ? used.GetAddress(false, false, 'xlA1', false) : '';
                    var lines = [];
                    if (used) {
                        var val = typeof used.GetValue2 === 'function' ? used.GetValue2() : used.GetValue();
                        if (Array.isArray(val)) {
                            var maxR = Math.min(val.length, 40);
                            for (var r = 0; r < maxR; r++) {
                                var rowArr = Array.isArray(val[r]) ? val[r] : [val[r]];
                                var maxC = Math.min(rowArr.length, 15);
                                var cells = [];
                                for (var c = 0; c < maxC; c++) {
                                    var v = rowArr[c] === null || rowArr[c] === undefined ? '' : String(rowArr[c]);
                                    cells.push(v);
                                }
                                lines.push(cells.join('\t'));
                            }
                        } else if (val !== null && val !== undefined && String(val).trim() !== '') {
                            lines.push(String(val));
                        }
                    }
                    return {
                        sheet: ws.GetName(),
                        sheets: sheets,
                        active_range: activeRange,
                        used_range: usedAddr,
                        excerpt: lines.length ? '[' + ws.GetName() + '!' + usedAddr + ']\n' + lines.join('\n') : '',
                    };
                } catch (e) {
                    return {error: e && e.message ? e.message : String(e)};
                }
            });
            return {
                editor_type: 'cell',
                selection: selection,
                visible_excerpt: trimTo(sheetState && sheetState.excerpt ? sheetState.excerpt : '', MAX_EXCERPT_CHARS) || undefined,
                meta: {
                    sheet: sheetState ? sheetState.sheet : '',
                    sheets: sheetState ? sheetState.sheets : [],
                    active_range: sheetState ? sheetState.active_range : '',
                    used_range: sheetState ? sheetState.used_range : '',
                },
            };
        }

        if (type === 'slide') {
            var slideState = await callCommand(function () {
                try {
                    var pres = Api.GetPresentation();
                    var count = pres.GetSlidesCount();
                    var cur = pres.GetCurrentSlide();
                    var curIndex = 1;
                    if (cur && typeof cur.GetSlideIndex === 'function') {
                        curIndex = cur.GetSlideIndex() + 1;
                    }
                    var texts = [];
                    if (cur && typeof cur.GetAllShapes === 'function') {
                        var shapes = cur.GetAllShapes() || [];
                        for (var i = 0; i < shapes.length; i++) {
                            var sh = shapes[i];
                            var content = sh && typeof sh.GetDocContent === 'function' ? sh.GetDocContent() : null;
                            if (!content || typeof content.GetElementsCount !== 'function') {
                                continue;
                            }
                            var shapeLines = [];
                            for (var p = 0; p < content.GetElementsCount(); p++) {
                                var par = content.GetElement(p);
                                if (par && typeof par.GetText === 'function') {
                                    var t = (par.GetText() || '').trim();
                                    if (t) {
                                        shapeLines.push(t);
                                    }
                                }
                            }
                            if (shapeLines.length) {
                                texts.push(shapeLines.join('\n'));
                            }
                        }
                    }
                    return {
                        slide_index: curIndex,
                        slides_count: count,
                        excerpt: '[Slide ' + curIndex + '/' + count + ']\n' + texts.join('\n---\n'),
                    };
                } catch (e) {
                    return {error: e && e.message ? e.message : String(e)};
                }
            });
            return {
                editor_type: 'slide',
                selection: selection,
                visible_excerpt: trimTo(slideState && slideState.excerpt ? slideState.excerpt : '', MAX_EXCERPT_CHARS) || undefined,
                meta: {
                    slide_index: slideState ? slideState.slide_index : 1,
                    slides_count: slideState ? slideState.slides_count : 0,
                },
            };
        }

        return {editor_type: type, selection: selection};
    }

    // ------------------------------------------------------------------
    // Live editing / styling / commenting / chart commands
    // ------------------------------------------------------------------

    async function cmdReplaceSelection(params) {
        var type = editorType();
        var text = typeof params.text === 'string' ? params.text : '';
        var html = typeof params.html === 'string' ? params.html : '';
        var review = params.review === true;
        if (!text && !html) {
            throw new Error('replace_selection requires text or html');
        }

        if (type === 'cell') {
            window.Asc.scope.val = text || html;
            return await withGroupAction('AI Replace Cell', function () {
                return callCommand(function () {
                    var sel = Api.GetSelection();
                    if (!sel) {
                        return {error: 'no_selection'};
                    }
                    sel.SetValue(Asc.scope.val);
                    return {
                        applied: true,
                        range: sel.GetAddress(false, false, 'xlA1', false),
                    };
                });
            });
        }

        return await withGroupAction('AI Replace Selection', async function () {
            var enabledTrack = false;
            if (type === 'word' && review) {
                var trackRes = await callCommand(function () {
                    var doc = Api.GetDocument();
                    var was = typeof doc.IsTrackRevisions === 'function' ? doc.IsTrackRevisions() : false;
                    if (!was && typeof doc.SetTrackRevisions === 'function') {
                        doc.SetTrackRevisions(true);
                        return {changed: true};
                    }
                    return {changed: false};
                });
                enabledTrack = !!(trackRes && trackRes.changed);
            }
            try {
                if (html) {
                    await callMethod('PasteHtml', [html]);
                } else {
                    await callMethod('PasteText', [text]);
                }
            } finally {
                if (enabledTrack) {
                    await callCommand(function () {
                        var doc = Api.GetDocument();
                        if (typeof doc.SetTrackRevisions === 'function') {
                            doc.SetTrackRevisions(false);
                        }
                    });
                }
            }
            return {applied: true, editor_type: type, review: review};
        });
    }

    async function cmdInsertText(params) {
        var type = editorType();
        var text = typeof params.text === 'string' ? params.text : '';
        var html = typeof params.html === 'string' ? params.html : '';
        if (!text && !html) {
            throw new Error('insert_text requires text or html');
        }
        return await withGroupAction('AI Insert Text', async function () {
            if (type === 'word' && params.append === true && !html) {
                window.Asc.scope.lines = text.split(/\r?\n/);
                var res = await callCommand(function () {
                    var doc = Api.GetDocument();
                    var lines = Array.isArray(Asc.scope.lines) ? Asc.scope.lines : [];
                    var added = 0;
                    for (var i = 0; i < lines.length; i++) {
                        var p = Api.CreateParagraph();
                        p.AddText(String(lines[i]));
                        doc.Push(p);
                        added++;
                    }
                    return {applied: true, paragraphs_added: added};
                });
                return res;
            }
            if (html) {
                await callMethod('PasteHtml', [html]);
            } else {
                await callMethod('PasteText', [text]);
            }
            return {applied: true, editor_type: type};
        });
    }

    async function cmdStyleSelection(params) {
        var type = editorType();
        var colorRgb = parseHexRgb(params.color || params.font_color);
        var fillRgb = parseHexRgb(params.fill_color);

        if (type === 'word') {
            window.Asc.scope.styleParams = {
                bold: params.bold,
                italic: params.italic,
                underline: params.underline,
                strikeout: params.strikeout,
                font_size: typeof params.font_size === 'number' ? params.font_size : undefined,
                font_family: typeof params.font_family === 'string' ? params.font_family : undefined,
                color: colorRgb,
                highlight: typeof params.highlight === 'string' ? params.highlight : undefined,
                align: typeof params.align === 'string' ? params.align : undefined,
                search: typeof params.search === 'string' ? params.search : undefined,
            };
            return await withGroupAction('AI Style Selection', function () {
                return callCommand(function () {
                    var doc = Api.GetDocument();
                    var p = Asc.scope.styleParams;
                    var targets = [];
                    if (p.search) {
                        var found = doc.Search(p.search, false);
                        if (Array.isArray(found) && found.length > 0) {
                            targets = found;
                        }
                    }
                    if (targets.length === 0) {
                        var sel = doc.GetRangeBySelect();
                        if (sel && sel.GetText && sel.GetText().trim() !== '') {
                            targets.push(sel);
                        } else {
                            var par = doc.GetCurrentParagraph();
                            if (par && par.GetRange) {
                                targets.push(par.GetRange());
                            }
                        }
                    }
                    if (targets.length === 0) {
                        return {error: 'no_target_range'};
                    }
                    for (var i = 0; i < targets.length; i++) {
                        var r = targets[i];
                        if (typeof p.bold === 'boolean' && r.SetBold) r.SetBold(p.bold);
                        if (typeof p.italic === 'boolean' && r.SetItalic) r.SetItalic(p.italic);
                        if (typeof p.underline === 'boolean' && r.SetUnderline) r.SetUnderline(p.underline);
                        if (typeof p.strikeout === 'boolean' && r.SetStrikeout) r.SetStrikeout(p.strikeout);
                        if (typeof p.font_size === 'number' && r.SetFontSize) r.SetFontSize(p.font_size);
                        if (p.font_family && r.SetFontFamily) r.SetFontFamily(p.font_family);
                        if (p.color && r.SetColor) r.SetColor(p.color[0], p.color[1], p.color[2]);
                        if (p.highlight && r.SetHighlight) r.SetHighlight(p.highlight);
                    }
                    if (p.align) {
                        var curPar = doc.GetCurrentParagraph();
                        if (curPar && curPar.SetJc) {
                            curPar.SetJc(p.align);
                        }
                    }
                    return {applied: true, ranges_styled: targets.length};
                });
            });
        }

        if (type === 'cell') {
            window.Asc.scope.cellStyle = {
                range: typeof params.range === 'string' ? params.range : '',
                bold: params.bold,
                italic: params.italic,
                underline: params.underline,
                font_size: typeof params.font_size === 'number' ? params.font_size : undefined,
                font_name: typeof params.font_name === 'string' ? params.font_name : undefined,
                font_color: colorRgb,
                fill_color: fillRgb,
                align: typeof params.align === 'string' ? params.align : undefined,
                valign: typeof params.valign === 'string' ? params.valign : undefined,
                number_format: typeof params.number_format === 'string' ? params.number_format : undefined,
                wrap: typeof params.wrap === 'boolean' ? params.wrap : undefined,
                auto_fit: params.auto_fit === true,
            };
            return await withGroupAction('AI Style Cells', function () {
                return callCommand(function () {
                    var ws = Api.GetActiveSheet();
                    var p = Asc.scope.cellStyle;
                    var r = p.range ? ws.GetRange(p.range) : Api.GetSelection();
                    if (!r) {
                        return {error: 'invalid_range'};
                    }
                    if (typeof p.bold === 'boolean' && r.SetBold) r.SetBold(p.bold);
                    if (typeof p.italic === 'boolean' && r.SetItalic) r.SetItalic(p.italic);
                    if (typeof p.underline === 'boolean' && r.SetUnderline) r.SetUnderline(p.underline);
                    if (typeof p.font_size === 'number' && r.SetFontSize) r.SetFontSize(p.font_size);
                    if (p.font_name && r.SetFontName) r.SetFontName(p.font_name);
                    if (p.font_color && r.SetFontColor) {
                        r.SetFontColor(Api.CreateColorFromRGB(p.font_color[0], p.font_color[1], p.font_color[2]));
                    }
                    if (p.fill_color && r.SetFillColor) {
                        r.SetFillColor(Api.CreateColorFromRGB(p.fill_color[0], p.fill_color[1], p.fill_color[2]));
                    }
                    if (p.align && r.SetAlignHorizontal) r.SetAlignHorizontal(p.align);
                    if (p.valign && r.SetAlignVertical) r.SetAlignVertical(p.valign);
                    if (p.number_format && r.SetNumberFormat) r.SetNumberFormat(p.number_format);
                    if (typeof p.wrap === 'boolean' && r.SetWrap) r.SetWrap(p.wrap);
                    if (p.auto_fit && r.AutoFit) {
                        try { r.AutoFit(false, true); } catch (_e) { /* ignore */ }
                    }
                    return {
                        applied: true,
                        sheet: ws.GetName(),
                        range: r.GetAddress(false, false, 'xlA1', false),
                    };
                });
            });
        }

        throw new Error('style_selection is supported in word and cell editors');
    }

    async function cmdAddComment(params) {
        var type = editorType();
        var text = typeof params.text === 'string' ? params.text.trim() : '';
        if (!text) {
            throw new Error('add_comment requires non-empty text');
        }
        var author = typeof params.author === 'string' && params.author.trim() ? params.author.trim() : 'DooTask AI';

        if (type === 'word') {
            window.Asc.scope.commentParams = {
                text: text,
                author: author,
                search: typeof params.search === 'string' ? params.search : '',
            };
            return await withGroupAction('AI Add Comment', function () {
                return callCommand(function () {
                    var doc = Api.GetDocument();
                    var p = Asc.scope.commentParams;
                    var range = null;
                    if (p.search) {
                        var found = doc.Search(p.search, false);
                        if (Array.isArray(found) && found.length > 0) {
                            range = found[0];
                        }
                    }
                    if (!range) {
                        range = doc.GetRangeBySelect();
                        if (!range || !range.GetText || range.GetText().trim() === '') {
                            if (doc.SelectCurrentWord) {
                                doc.SelectCurrentWord();
                                range = doc.GetRangeBySelect();
                            }
                        }
                    }
                    if (!range) {
                        var par = doc.GetCurrentParagraph();
                        if (par && par.GetRange) {
                            range = par.GetRange();
                        }
                    }
                    if (!range || !range.AddComment) {
                        return {error: 'cannot_locate_comment_range'};
                    }
                    range.AddComment(p.text, p.author);
                    return {
                        applied: true,
                        author: p.author,
                        excerpt: range.GetText ? range.GetText().slice(0, 80) : '',
                    };
                });
            });
        }

        if (type === 'cell') {
            window.Asc.scope.cellComment = {
                text: text,
                author: author,
                range: typeof params.range === 'string' ? params.range : '',
            };
            return await withGroupAction('AI Add Comment', function () {
                return callCommand(function () {
                    var ws = Api.GetActiveSheet();
                    var p = Asc.scope.cellComment;
                    var r = p.range ? ws.GetRange(p.range) : Api.GetSelection();
                    if (!r) {
                        return {error: 'invalid_range'};
                    }
                    r.AddComment(p.text, p.author);
                    return {
                        applied: true,
                        sheet: ws.GetName(),
                        range: r.GetAddress(false, false, 'xlA1', false),
                    };
                });
            });
        }

        throw new Error('add_comment is supported in word and cell editors');
    }

    async function cmdExcelSetCells(params) {
        if (editorType() !== 'cell') {
            throw new Error('excel_set_cells only works in spreadsheet editor');
        }
        var cells = params.cells;
        if (!cells || typeof cells !== 'object' || Array.isArray(cells)) {
            throw new Error('excel_set_cells requires a cells object map like {"A1": "Name", "B5": "=SUM(B2:B4)"}');
        }
        window.Asc.scope.excelSet = {
            sheet: typeof params.sheet === 'string' ? params.sheet : '',
            cells: cells,
        };
        return await withGroupAction('AI Set Cells', function () {
            return callCommand(function () {
                var p = Asc.scope.excelSet;
                var ws = p.sheet ? Api.GetSheet(p.sheet) : Api.GetActiveSheet();
                if (!ws) {
                    return {error: 'sheet_not_found'};
                }
                var updated = [];
                var keys = Object.keys(p.cells);
                for (var i = 0; i < keys.length; i++) {
                    var coord = keys[i];
                    var r = ws.GetRange(coord);
                    if (r) {
                        r.SetValue(p.cells[coord]);
                        updated.push(coord);
                    }
                }
                return {
                    applied: true,
                    sheet: ws.GetName(),
                    updated_count: updated.length,
                    updated: updated,
                };
            });
        });
    }

    async function cmdExcelFormatTable(params) {
        if (editorType() !== 'cell') {
            throw new Error('excel_format_table only works in spreadsheet editor');
        }
        window.Asc.scope.fmtParams = {
            range: typeof params.range === 'string' ? params.range : '',
            scheme: typeof params.scheme === 'string' ? params.scheme : 'blue',
            header: params.header !== false,
            borders: params.borders !== false,
            zebra: params.zebra !== false,
            auto_fit: params.auto_fit !== false,
        };
        return await withGroupAction('AI Format Table', function () {
            return callCommand(function () {
                function colIndexFromLetters(letters) {
                    var idx = 0;
                    for (var i = 0; i < letters.length; i++) {
                        idx = idx * 26 + (letters.charCodeAt(i) - 64);
                    }
                    return idx;
                }
                function lettersFromColIndex(idx) {
                    var out = '';
                    var n = idx;
                    while (n > 0) {
                        var rem = (n - 1) % 26;
                        out = String.fromCharCode(65 + rem) + out;
                        n = Math.floor((n - 1) / 26);
                    }
                    return out;
                }
                function parseA1Range(addr) {
                    var cleaned = String(addr || '').replace(/\$/g, '');
                    var bang = cleaned.lastIndexOf('!');
                    if (bang !== -1) {
                        cleaned = cleaned.slice(bang + 1);
                    }
                    var parts = cleaned.split(':');
                    var m1 = /^([A-Z]+)(\d+)$/i.exec(parts[0] || '');
                    if (!m1) {
                        return null;
                    }
                    var m2 = parts[1] ? /^([A-Z]+)(\d+)$/i.exec(parts[1]) : m1;
                    if (!m2) {
                        return null;
                    }
                    var c1 = colIndexFromLetters(m1[1].toUpperCase());
                    var r1 = parseInt(m1[2], 10);
                    var c2 = colIndexFromLetters(m2[1].toUpperCase());
                    var r2 = parseInt(m2[2], 10);
                    return {
                        c1: Math.min(c1, c2),
                        r1: Math.min(r1, r2),
                        c2: Math.max(c1, c2),
                        r2: Math.max(r1, r2),
                    };
                }
                function rgb(hex) {
                    var h = hex.replace('#', '');
                    return Api.CreateColorFromRGB(
                        parseInt(h.slice(0, 2), 16),
                        parseInt(h.slice(2, 4), 16),
                        parseInt(h.slice(4, 6), 16)
                    );
                }

                var schemes = {
                    blue: {header: '#2F5597', zebra: '#EDF2FA', white: '#FFFFFF', border: '#D0D7E5', text: '#1F2937'},
                    green: {header: '#2E7D32', zebra: '#EDF7ED', white: '#FFFFFF', border: '#C8E6C9', text: '#1F2937'},
                    orange: {header: '#C65911', zebra: '#FDF2EA', white: '#FFFFFF', border: '#F5CBA7', text: '#1F2937'},
                    gray: {header: '#4B5563', zebra: '#F3F4F6', white: '#FFFFFF', border: '#D1D5DB', text: '#1F2937'},
                    red: {header: '#B91C1C', zebra: '#FEF2F2', white: '#FFFFFF', border: '#FECACA', text: '#1F2937'},
                };
                var p = Asc.scope.fmtParams;
                var scheme = schemes[p.scheme] || schemes.blue;
                var ws = Api.GetActiveSheet();
                var target = null;
                if (p.range) {
                    target = ws.GetRange(p.range);
                } else {
                    target = Api.GetSelection();
                    if (!target || (target.GetRowsCount() <= 1 && target.GetColumnsCount() <= 1)) {
                        target = ws.GetUsedRange();
                    }
                }
                if (!target) {
                    return {error: 'empty_range'};
                }
                var address = target.GetAddress(false, false, 'xlA1', false);
                var box = parseA1Range(address);
                if (!box) {
                    return {error: 'invalid_range_address'};
                }

                var startColLetter = lettersFromColIndex(box.c1);
                var endColLetter = lettersFromColIndex(box.c2);
                var dataStartRow = box.r1;

                if (p.header) {
                    var headerRange = ws.GetRange(startColLetter + box.r1 + ':' + endColLetter + box.r1);
                    headerRange.SetBold(true);
                    headerRange.SetFillColor(rgb(scheme.header));
                    headerRange.SetFontColor(rgb('#FFFFFF'));
                    headerRange.SetAlignHorizontal('center');
                    headerRange.SetAlignVertical('center');
                    dataStartRow = box.r1 + 1;
                }

                var textColor = rgb(scheme.text);
                var zebraColor = rgb(scheme.zebra);
                var whiteColor = rgb(scheme.white);
                var borderColor = rgb(scheme.border);

                for (var r = dataStartRow; r <= box.r2; r++) {
                    var rowRange = ws.GetRange(startColLetter + r + ':' + endColLetter + r);
                    if (p.zebra) {
                        var isZebra = ((r - dataStartRow) % 2) === 1;
                        rowRange.SetFillColor(isZebra ? zebraColor : whiteColor);
                    }
                    rowRange.SetFontColor(textColor);
                    rowRange.SetAlignVertical('center');
                    for (var c = box.c1; c <= box.c2; c++) {
                        var cell = ws.GetRange(lettersFromColIndex(c) + r);
                        try {
                            var v = cell.GetValue();
                            var isNum = typeof v === 'number' || (typeof v === 'string' && v.trim() !== '' && !isNaN(Number(v)));
                            cell.SetAlignHorizontal(isNum ? 'right' : 'left');
                        } catch (_e) {
                            cell.SetAlignHorizontal('left');
                        }
                    }
                }

                if (p.borders) {
                    var borderPositions = ['Top', 'Bottom', 'Left', 'Right', 'InsideHorizontal', 'InsideVertical'];
                    for (var bi = 0; bi < borderPositions.length; bi++) {
                        try {
                            target.SetBorders(borderPositions[bi], 'Thin', borderColor);
                        } catch (_e) {
                            // ignore unsupported border side
                        }
                    }
                }

                if (p.auto_fit) {
                    try {
                        target.AutoFit(false, true);
                    } catch (_e) {
                        try {
                            for (var fc = 0; fc <= box.c2 - box.c1; fc++) {
                                target.GetCols(fc).AutoFit();
                            }
                        } catch (_e2) {
                            // ignore
                        }
                    }
                }

                return {
                    applied: true,
                    sheet: ws.GetName(),
                    range: address,
                    rows: box.r2 - box.r1 + 1,
                    cols: box.c2 - box.c1 + 1,
                    scheme: p.scheme,
                };
            });
        });
    }

    async function cmdExcelAddChart(params) {
        if (editorType() !== 'cell') {
            throw new Error('excel_add_chart only works in spreadsheet editor');
        }
        var aliases = {
            column: 'bar',
            bar: 'bar',
            barStacked: 'barStacked',
            bar3D: 'bar3D',
            horizontalBar: 'horizontalBar',
            line: 'lineNormal',
            lineNormal: 'lineNormal',
            lineStacked: 'lineStacked',
            pie: 'pie',
            pie3D: 'pie3D',
            doughnut: 'doughnut',
            scatter: 'scatter',
            area: 'area',
            areaStacked: 'areaStacked',
        };
        var rawType = typeof params.chart_type === 'string' && params.chart_type.trim() ? params.chart_type.trim() : 'bar';
        var chartType = aliases[rawType] || rawType;
        var validTypes = [
            'bar', 'barStacked', 'barStackedPercent', 'bar3D', 'barStacked3D',
            'horizontalBar', 'horizontalBarStacked', 'horizontalBar3D',
            'lineNormal', 'lineStacked', 'lineStackedPercent', 'line3D',
            'pie', 'pie3D', 'doughnut', 'scatter', 'area', 'areaStacked',
        ];
        if (validTypes.indexOf(chartType) === -1) {
            throw new Error('Unsupported chart_type "' + rawType + '". Supported: ' + validTypes.join(', '));
        }

        window.Asc.scope.chartParams = {
            range: typeof params.range === 'string' ? params.range : '',
            chartType: chartType,
            title: typeof params.title === 'string' ? params.title : '',
            widthMm: typeof params.width_mm === 'number' && params.width_mm > 30 ? params.width_mm : 140,
            heightMm: typeof params.height_mm === 'number' && params.height_mm > 30 ? params.height_mm : 85,
        };
        return await withGroupAction('AI Add Chart', function () {
            return callCommand(function () {
                var ws = Api.GetActiveSheet();
                var p = Asc.scope.chartParams;
                var target = null;
                if (p.range) {
                    target = ws.GetRange(p.range);
                } else {
                    target = Api.GetSelection();
                    if (!target || (target.GetRowsCount() <= 1 && target.GetColumnsCount() <= 1)) {
                        target = ws.GetUsedRange();
                    }
                }
                if (!target) {
                    return {error: 'empty_range'};
                }
                var chartRange = target.GetAddress(false, false, 'xlA1', false);
                var startRow = typeof target.GetRow === 'function' ? target.GetRow() : 0;
                var startCol = typeof target.GetCol === 'function' ? target.GetCol() : 0;
                var rowsCount = typeof target.GetRowsCount === 'function' ? target.GetRowsCount() : 1;
                var colsCount = typeof target.GetColumnsCount === 'function' ? target.GetColumnsCount() : 1;

                // Place chart to the right of the table if compact, else below it
                var fromCol = colsCount <= 8 ? startCol + colsCount + 1 : startCol;
                var fromRow = colsCount <= 8 ? startRow : startRow + rowsCount + 2;

                var widthEMU = p.widthMm * 36000;
                var heightEMU = p.heightMm * 36000;
                var chart = ws.AddChart(
                    chartRange,
                    true,
                    p.chartType,
                    2,
                    widthEMU,
                    heightEMU,
                    fromCol,
                    0,
                    fromRow,
                    0
                );
                if (chart && p.title && chart.SetTitle) {
                    chart.SetTitle(p.title, 14);
                }
                return {
                    applied: true,
                    sheet: ws.GetName(),
                    range: chartRange,
                    chart_type: p.chartType,
                    title: p.title,
                    anchor: {row: fromRow, col: fromCol},
                };
            });
        });
    }

    async function cmdPptAddSlide(params) {
        if (editorType() !== 'slide') {
            throw new Error('ppt_add_slide only works in presentation editor');
        }
        window.Asc.scope.slideParams = {
            title: typeof params.title === 'string' ? params.title : '',
            bullets: Array.isArray(params.bullets) ? params.bullets.map(String) : [],
            body: typeof params.body === 'string' ? params.body : '',
        };
        return await withGroupAction('AI Add Slide', function () {
            return callCommand(function () {
                var pres = Api.GetPresentation();
                var p = Asc.scope.slideParams;
                var slide = Api.CreateSlide();
                pres.AddSlide(slide);
                var slideW = pres.GetWidth ? pres.GetWidth() : 9144000;
                var slideH = pres.GetHeight ? pres.GetHeight() : 5143500;
                var marginX = Math.round(slideW * 0.07);
                var contentW = slideW - marginX * 2;
                var noFill = Api.CreateNoFill();
                var noStroke = Api.CreateStroke(0, Api.CreateNoFill());

                var titleColor = Api.CreateSolidFill(Api.CreateRGBColor(17, 24, 39));
                var bodyColor = Api.CreateSolidFill(Api.CreateRGBColor(55, 65, 81));

                if (p.title) {
                    var titleShape = Api.CreateShape('rect', contentW, Math.round(slideH * 0.16), noFill, noStroke);
                    titleShape.SetPosition(marginX, Math.round(slideH * 0.08));
                    var tc = titleShape.GetDocContent();
                    var tp = tc.GetElement(0);
                    tp.SetJc('left');
                    var tr = tp.AddText(p.title);
                    if (tr && tr.SetBold) tr.SetBold(true);
                    if (tr && tr.SetFontSize) tr.SetFontSize(56); // 28pt in half-points
                    if (tr && tr.SetFill) tr.SetFill(titleColor);
                    slide.AddObject(titleShape);
                }

                var lines = p.bullets.length > 0
                    ? p.bullets.map(function (b) { return '• ' + b; })
                    : (p.body ? String(p.body).replace('\r\n', '\n').split('\n') : []);
                if (lines.length > 0) {
                    var bodyShape = Api.CreateShape('rect', contentW, Math.round(slideH * 0.64), noFill, noStroke);
                    bodyShape.SetPosition(marginX, Math.round(slideH * 0.28));
                    var bc = bodyShape.GetDocContent();
                    for (var i = 0; i < lines.length; i++) {
                        var bp = i === 0 ? bc.GetElement(0) : Api.CreateParagraph();
                        if (i > 0) bc.Push(bp);
                        bp.SetJc('left');
                        if (bp.SetSpacingAfter) bp.SetSpacingAfter(200);
                        var br = bp.AddText(lines[i]);
                        if (br && br.SetFontSize) br.SetFontSize(36); // 18pt in half-points
                        if (br && br.SetFill) br.SetFill(bodyColor);
                    }
                    slide.AddObject(bodyShape);
                }

                return {
                    applied: true,
                    slides_count: pres.GetSlidesCount(),
                };
            });
        });
    }

    async function cmdPptUpdateSlide(params) {
        if (editorType() !== 'slide') {
            throw new Error('ppt_update_slide only works in presentation editor');
        }
        window.Asc.scope.pptUpdate = {
            slide_number: typeof params.slide_number === 'number' ? params.slide_number : 0,
            replacements: Array.isArray(params.replacements) ? params.replacements : [],
            add_text: typeof params.add_text === 'string' ? params.add_text : '',
        };
        return await withGroupAction('AI Update Slide', function () {
            return callCommand(function () {
                var pres = Api.GetPresentation();
                var p = Asc.scope.pptUpdate;
                var slide = p.slide_number > 0 ? pres.GetSlideByIndex(p.slide_number - 1) : pres.GetCurrentSlide();
                if (!slide) {
                    return {error: 'slide_not_found'};
                }
                var replaced = 0;
                if (p.replacements.length > 0 && slide.GetAllShapes) {
                    var shapes = slide.GetAllShapes() || [];
                    for (var s = 0; s < shapes.length; s++) {
                        var content = shapes[s].GetDocContent ? shapes[s].GetDocContent() : null;
                        if (!content || !content.GetElementsCount) continue;
                        for (var pi = 0; pi < content.GetElementsCount(); pi++) {
                            var par = content.GetElement(pi);
                            if (!par || !par.GetText) continue;
                            var cur = par.GetText();
                            var next = cur;
                            for (var ri = 0; ri < p.replacements.length; ri++) {
                                var item = p.replacements[ri];
                                if (item && item.find && next.indexOf(item.find) !== -1) {
                                    next = next.split(item.find).join(item.replace || '');
                                }
                            }
                            if (next !== cur && par.RemoveAllElements) {
                                par.RemoveAllElements();
                                par.AddText(next);
                                replaced++;
                            }
                        }
                    }
                }
                if (p.add_text) {
                    var slideW = pres.GetWidth ? pres.GetWidth() : 9144000;
                    var slideH = pres.GetHeight ? pres.GetHeight() : 5143500;
                    var shape = Api.CreateShape(
                        'roundRect',
                        Math.round(slideW * 0.45),
                        Math.round(slideH * 0.18),
                        Api.CreateSolidFill(Api.CreateRGBColor(239, 246, 255)),
                        Api.CreateStroke(12700, Api.CreateSolidFill(Api.CreateRGBColor(59, 130, 246)))
                    );
                    shape.SetPosition(Math.round(slideW * 0.48), Math.round(slideH * 0.74));
                    var dc = shape.GetDocContent();
                    var par0 = dc.GetElement(0);
                    par0.SetJc('center');
                    var run0 = par0.AddText(p.add_text);
                    if (run0 && run0.SetFontSize) run0.SetFontSize(28);
                    if (run0 && run0.SetFill) run0.SetFill(Api.CreateSolidFill(Api.CreateRGBColor(30, 64, 175)));
                    slide.AddObject(shape);
                }
                return {applied: true, replaced_paragraphs: replaced, added_box: !!p.add_text};
            });
        });
    }

    async function cmdExcelConditionalFormat(params) {
        if (editorType() !== 'cell') {
            throw new Error('excel_conditional_format only works in spreadsheet editor');
        }
        var type = typeof params.type === 'string' ? params.type.trim() : '';
        var validTypes = [
            'color_scale', 'data_bars', 'icon_set', 'cell_value',
            'top10', 'above_average', 'duplicates', 'unique', 'anomalies', 'clear',
        ];
        if (validTypes.indexOf(type) === -1) {
            throw new Error('Unsupported conditional format type "' + type + '". Supported: ' + validTypes.join(', '));
        }

        var opMap = {
            gt: 'xlGreater',
            lt: 'xlLess',
            gte: 'xlGreaterEqual',
            lte: 'xlLessEqual',
            eq: 'xlEqual',
            neq: 'xlNotEqual',
            between: 'xlBetween',
            not_between: 'xlNotBetween',
        };
        var rawOp = typeof params.operator === 'string' ? params.operator.trim() : '';
        var xlOp = opMap[rawOp] || rawOp;

        window.Asc.scope.cfParams = {
            type: type,
            range: typeof params.range === 'string' ? params.range : '',
            scales: params.scales === 2 ? 2 : 3,
            operator: xlOp,
            value1: params.value1,
            value2: params.value2,
            rank: typeof params.rank === 'number' && params.rank > 0 ? Math.round(params.rank) : 10,
            bottom: params.bottom === true,
            percent: params.percent === true,
            below: params.below === true,
            threshold: typeof params.threshold === 'number' && params.threshold > 0 ? params.threshold : 1.5,
            fill_color: parseHexRgb(params.fill_color),
            font_color: parseHexRgb(params.font_color),
        };

        return await withGroupAction('AI Conditional Format', function () {
            return callCommand(function () {
                var p = Asc.scope.cfParams;
                var ws = Api.GetActiveSheet();
                var target = null;
                if (p.range) {
                    target = ws.GetRange(p.range);
                } else {
                    target = Api.GetSelection();
                    if (!target || (target.GetRowsCount() <= 1 && target.GetColumnsCount() <= 1)) {
                        target = ws.GetUsedRange();
                    }
                }
                if (!target) {
                    return {error: 'empty_range'};
                }
                var address = target.GetAddress(false, false, 'xlA1', false);

                function makeColor(rgb, fallback) {
                    var c = rgb || fallback;
                    return Api.CreateColorFromRGB(c[0], c[1], c[2]);
                }

                if (p.type === 'anomalies') {
                    var vals = typeof target.GetValue2 === 'function' ? target.GetValue2() : target.GetValue();
                    var grid = Array.isArray(vals) ? vals : [[vals]];
                    var nums = [];
                    var coords = [];
                    var baseRow = target.GetRow();
                    var baseCol = target.GetCol();
                    for (var r = 0; r < grid.length; r++) {
                        var rowArr = Array.isArray(grid[r]) ? grid[r] : [grid[r]];
                        for (var c = 0; c < rowArr.length; c++) {
                            var v = rowArr[c];
                            if (typeof v === 'number' && isFinite(v)) {
                                nums.push(v);
                                coords.push({r: baseRow + r, c: baseCol + c, v: v});
                            }
                        }
                    }
                    if (nums.length < 3) {
                        return {error: 'need_at_least_3_numeric_cells_for_anomalies'};
                    }
                    var sum = 0;
                    for (var i = 0; i < nums.length; i++) sum += nums[i];
                    var mean = sum / nums.length;
                    var sq = 0;
                    for (var j = 0; j < nums.length; j++) sq += Math.pow(nums[j] - mean, 2);
                    var std = Math.sqrt(sq / nums.length);
                    var fill = makeColor(p.fill_color, [254, 226, 226]);
                    var fontC = makeColor(p.font_color, [185, 28, 28]);
                    var flagged = 0;
                    for (var k = 0; k < coords.length; k++) {
                        if (std > 0 && Math.abs(coords[k].v - mean) >= p.threshold * std) {
                            var cell = ws.GetCells(coords[k].r, coords[k].c);
                            if (cell) {
                                cell.SetFillColor(fill);
                                cell.SetFontColor(fontC);
                                cell.SetBold(true);
                                flagged++;
                            }
                        }
                    }
                    return {
                        applied: true,
                        type: 'anomalies',
                        sheet: ws.GetName(),
                        range: address,
                        mean: Math.round(mean * 100) / 100,
                        std: Math.round(std * 100) / 100,
                        flagged_count: flagged,
                    };
                }

                var fc = target.GetFormatConditions();
                if (!fc) {
                    return {error: 'format_conditions_unavailable'};
                }

                if (p.type === 'clear') {
                    fc.Delete();
                    return {applied: true, type: 'clear', sheet: ws.GetName(), range: address};
                }

                var cond = null;
                if (p.type === 'color_scale') {
                    cond = fc.AddColorScale(p.scales);
                } else if (p.type === 'data_bars') {
                    cond = fc.AddDatabar();
                } else if (p.type === 'icon_set') {
                    cond = fc.AddIconSetCondition();
                } else if (p.type === 'cell_value') {
                    if (!p.operator || p.value1 === undefined) {
                        return {error: 'cell_value requires operator and value1'};
                    }
                    cond = fc.Add('xlCellValue', p.operator, p.value1, p.value2);
                    if (cond) {
                        cond.SetFillColor(makeColor(p.fill_color, [254, 240, 138]));
                        if (p.font_color && cond.GetFont) {
                            var f = cond.GetFont();
                            if (f && f.SetColor) f.SetColor(makeColor(p.font_color, [185, 28, 28]));
                        }
                    }
                } else if (p.type === 'top10') {
                    cond = fc.AddTop10();
                    if (cond) {
                        if (cond.SetRank) cond.SetRank(p.rank);
                        if (cond.SetBottom) cond.SetBottom(p.bottom);
                        if (cond.SetPercent) cond.SetPercent(p.percent);
                        cond.SetFillColor(makeColor(p.fill_color, [187, 247, 208]));
                    }
                } else if (p.type === 'above_average') {
                    cond = fc.AddAboveAverage();
                    if (cond) {
                        if (cond.SetAboveBelow) {
                            cond.SetAboveBelow(p.below ? 'xlBelowAverage' : 'xlAboveAverage');
                        }
                        cond.SetFillColor(makeColor(p.fill_color, [191, 219, 254]));
                    }
                } else if (p.type === 'duplicates' || p.type === 'unique') {
                    cond = fc.AddUniqueValues();
                    if (cond) {
                        if (cond.SetDupeUnique) {
                            cond.SetDupeUnique(p.type === 'unique' ? 'xlUnique' : 'xlDuplicate');
                        }
                        cond.SetFillColor(makeColor(p.fill_color, p.type === 'unique' ? [187, 247, 208] : [254, 202, 202]));
                    }
                }

                if (!cond) {
                    return {error: 'failed_to_add_condition'};
                }
                return {applied: true, type: p.type, sheet: ws.GetName(), range: address};
            });
        });
    }

    async function cmdExcelFilterSort(params) {
        if (editorType() !== 'cell') {
            throw new Error('excel_filter_sort only works in spreadsheet editor');
        }
        var action = typeof params.action === 'string' ? params.action.trim() : '';
        if (action !== 'auto_filter' && action !== 'sort') {
            throw new Error('excel_filter_sort requires action="auto_filter" or action="sort"');
        }

        var keys = [];
        if (Array.isArray(params.keys) && params.keys.length > 0) {
            keys = params.keys.slice(0, 3);
        } else if (params.by !== undefined) {
            keys = [{by: params.by, order: params.order || 'asc'}];
        } else {
            keys = [{by: 1, order: params.order || 'asc'}];
        }

        window.Asc.scope.fsParams = {
            action: action,
            range: typeof params.range === 'string' ? params.range : '',
            header: params.header !== false,
            field: params.field,
            criteria1: params.criteria1,
            operator: typeof params.operator === 'string' ? params.operator : undefined,
            criteria2: params.criteria2,
            visible_dropdown: params.visible_dropdown !== false,
            keys: keys,
        };

        return await withGroupAction('AI Filter/Sort', function () {
            return callCommand(function () {
                var p = Asc.scope.fsParams;
                var ws = Api.GetActiveSheet();
                var target = null;
                if (p.range) {
                    target = ws.GetRange(p.range);
                } else {
                    target = Api.GetSelection();
                    if (!target || (target.GetRowsCount() <= 1 && target.GetColumnsCount() <= 1)) {
                        target = ws.GetUsedRange();
                    }
                }
                if (!target) {
                    return {error: 'empty_range'};
                }
                function colIndexFromLetters(letters) {
                    var idx = 0;
                    for (var i = 0; i < letters.length; i++) {
                        idx = idx * 26 + (letters.charCodeAt(i) - 64);
                    }
                    return idx;
                }
                function lettersFromColIndex(idx) {
                    var out = '';
                    var n = idx;
                    while (n > 0) {
                        var rem = (n - 1) % 26;
                        out = String.fromCharCode(65 + rem) + out;
                        n = Math.floor((n - 1) / 26);
                    }
                    return out;
                }
                function parseA1Box(addr) {
                    var cleaned = String(addr || '').replace(/\$/g, '');
                    var bang = cleaned.lastIndexOf('!');
                    if (bang !== -1) cleaned = cleaned.slice(bang + 1);
                    var parts = cleaned.split(':');
                    var m1 = /^([A-Z]+)(\d+)$/i.exec(parts[0] || '');
                    if (!m1) return null;
                    var m2 = parts[1] ? /^([A-Z]+)(\d+)$/i.exec(parts[1]) : m1;
                    if (!m2) return null;
                    var c1 = colIndexFromLetters(m1[1].toUpperCase());
                    var r1 = parseInt(m1[2], 10);
                    var c2 = colIndexFromLetters(m2[1].toUpperCase());
                    var r2 = parseInt(m2[2], 10);
                    return {c1: Math.min(c1, c2), r1: Math.min(r1, r2), c2: Math.max(c1, c2), r2: Math.max(r1, r2)};
                }

                var address = target.GetAddress(false, false, 'xlA1', false);
                var box = parseA1Box(address);
                if (!box) {
                    return {error: 'invalid_range_address'};
                }

                // Read header row labels using exact A1 coordinates to resolve column names -> 1-based column index
                var headers = [];
                for (var c = box.c1; c <= box.c2; c++) {
                    var hc = ws.GetRange(lettersFromColIndex(c) + box.r1);
                    headers.push(hc ? String(hc.GetValue() || '').trim() : '');
                }

                function resolveColIndex(spec) {
                    if (typeof spec === 'number' && spec >= 1) {
                        return Math.round(spec);
                    }
                    if (typeof spec === 'string') {
                        var trimmed = spec.trim();
                        if (/^\d+$/.test(trimmed)) {
                            return parseInt(trimmed, 10);
                        }
                        var exact = headers.indexOf(trimmed);
                        if (exact !== -1) return exact + 1;
                        var lower = trimmed.toLowerCase();
                        for (var i = 0; i < headers.length; i++) {
                            if (headers[i].toLowerCase() === lower || headers[i].toLowerCase().indexOf(lower) !== -1) {
                                return i + 1;
                            }
                        }
                        if (/^[A-Z]+$/i.test(trimmed)) {
                            var absCol = colIndexFromLetters(trimmed.toUpperCase());
                            return Math.max(1, absCol - box.c1 + 1);
                        }
                    }
                    return 1;
                }

                if (p.action === 'auto_filter') {
                    var fieldNum = p.field !== undefined && p.field !== null && p.field !== ''
                        ? resolveColIndex(p.field)
                        : null;
                    if (fieldNum === null) {
                        target.SetAutoFilter(null, null, null, null, p.visible_dropdown);
                    } else {
                        target.SetAutoFilter(
                            fieldNum,
                            p.criteria1 !== undefined ? p.criteria1 : null,
                            p.operator || null,
                            p.criteria2 !== undefined ? p.criteria2 : null,
                            p.visible_dropdown
                        );
                    }
                    return {
                        applied: true,
                        action: 'auto_filter',
                        sheet: ws.GetName(),
                        range: address,
                        field: fieldNum,
                    };
                }

                // sort: slice data rows (r1+1..r2) when header=true so row r1 stays untouched
                var dataStartRow = p.header && box.r2 > box.r1 ? box.r1 + 1 : box.r1;
                var sortRangeAddr = lettersFromColIndex(box.c1) + dataStartRow + ':' + lettersFromColIndex(box.c2) + box.r2;
                var sortRange = ws.GetRange(sortRangeAddr);

                function makeKeyRange(item) {
                    if (!item) return null;
                    if (typeof item.by === 'string' && /^[A-Z]+\d+(?::[A-Z]+\d+)?$/i.test(item.by.trim())) {
                        return ws.GetRange(item.by.trim());
                    }
                    var colIdx = resolveColIndex(item.by);
                    var colLetter = lettersFromColIndex(box.c1 + colIdx - 1);
                    return ws.GetRange(colLetter + dataStartRow + ':' + colLetter + box.r2);
                }
                function makeOrder(item) {
                    if (!item) return null;
                    var o = String(item.order || 'asc').toLowerCase();
                    return (o === 'desc' || o === 'descending' || o === 'xldescending') ? 'xlDescending' : 'xlAscending';
                }

                var k1 = makeKeyRange(p.keys[0]);
                var o1 = makeOrder(p.keys[0]);
                var k2 = p.keys[1] ? makeKeyRange(p.keys[1]) : null;
                var o2 = p.keys[1] ? makeOrder(p.keys[1]) : null;
                var k3 = p.keys[2] ? makeKeyRange(p.keys[2]) : null;
                var o3 = p.keys[2] ? makeOrder(p.keys[2]) : null;

                sortRange.SetSort(k1, o1, k2, o2, k3, o3, 'xlNo');
                var topRowVal = ws.GetRange(lettersFromColIndex(box.c1) + dataStartRow + ':' + lettersFromColIndex(box.c2) + dataStartRow).GetValue2();
                return {
                    applied: true,
                    action: 'sort',
                    sheet: ws.GetName(),
                    range: sortRangeAddr,
                    header: p.header,
                    keys: p.keys,
                    first_data_row: Array.isArray(topRowVal) ? topRowVal[0] : topRowVal,
                };
            });
        });
    }

    async function cmdExcelPivotTable(params) {
        if (editorType() !== 'cell') {
            throw new Error('excel_pivot_table only works in spreadsheet editor');
        }
        window.Asc.scope.pivotParams = {
            range: typeof params.range === 'string' ? params.range : '',
            sheet_name: typeof params.sheet_name === 'string' && params.sheet_name.trim() ? params.sheet_name.trim() : '数据透视表',
            rows: Array.isArray(params.rows) ? params.rows.map(String) : [],
            columns: Array.isArray(params.columns) ? params.columns.map(String) : [],
            values: Array.isArray(params.values) ? params.values.map(String) : [],
            filters: Array.isArray(params.filters) ? params.filters.map(String) : [],
        };

        return await withGroupAction('AI Pivot Table', function () {
            return callCommand(function () {
                var p = Asc.scope.pivotParams;
                var ws = Api.GetActiveSheet();
                var target = null;
                if (p.range) {
                    target = ws.GetRange(p.range);
                } else {
                    target = Api.GetSelection();
                    if (!target || (target.GetRowsCount() <= 1 && target.GetColumnsCount() <= 1)) {
                        target = ws.GetUsedRange();
                    }
                }
                if (!target) {
                    return {error: 'empty_range'};
                }
                var address = target.GetAddress(false, false, 'xlA1', false);

                var existingSheets = Api.GetSheets ? Api.GetSheets().map(function (s) { return s.GetName(); }) : [];
                var destName = p.sheet_name;
                var suffix = 2;
                while (existingSheets.indexOf(destName) !== -1) {
                    destName = p.sheet_name + suffix;
                    suffix++;
                }

                var pivot = Api.InsertPivotNewWorksheet(target, destName);
                if (!pivot) {
                    return {error: 'failed_to_create_pivot_table'};
                }

                var fields = pivot.GetPivotFields ? pivot.GetPivotFields() : [];
                var fieldNames = fields.map(function (f) { return f.GetName(); });

                function matchField(name) {
                    var t = String(name || '').trim();
                    if (fieldNames.indexOf(t) !== -1) return t;
                    var low = t.toLowerCase();
                    for (var i = 0; i < fieldNames.length; i++) {
                        if (fieldNames[i].toLowerCase() === low || fieldNames[i].toLowerCase().indexOf(low) !== -1) {
                            return fieldNames[i];
                        }
                    }
                    return '';
                }

                var rows = p.rows.map(matchField).filter(Boolean);
                var cols = p.columns.map(matchField).filter(Boolean);
                var vals = p.values.map(matchField).filter(Boolean);
                var pages = p.filters.map(matchField).filter(Boolean);

                if (rows.length === 0 && fieldNames.length > 0) {
                    rows = [fieldNames[0]];
                }
                if (vals.length === 0 && fieldNames.length > 1) {
                    vals = [fieldNames[fieldNames.length - 1]];
                }

                var addArg = {};
                if (rows.length > 0) addArg.rows = rows;
                if (cols.length > 0) addArg.columns = cols;
                if (pages.length > 0) addArg.pages = pages;
                if (Object.keys(addArg).length > 0 && pivot.AddFields) {
                    pivot.AddFields(addArg);
                }
                for (var vi = 0; vi < vals.length; vi++) {
                    if (pivot.AddDataField) {
                        pivot.AddDataField(vals[vi]);
                    }
                }

                return {
                    applied: true,
                    source_sheet: ws.GetName(),
                    source_range: address,
                    pivot_sheet: destName,
                    rows: rows,
                    columns: cols,
                    values: vals,
                    available_fields: fieldNames,
                };
            });
        });
    }

    async function cmdWordInsertTable(params) {
        if (editorType() !== 'word') {
            throw new Error('word_insert_table only works in word editor');
        }
        var headers = Array.isArray(params.headers) ? params.headers.map(String) : [];
        var rows = Array.isArray(params.rows) ? params.rows : [];
        var allRows = headers.length > 0 ? [headers].concat(rows) : rows;
        if (allRows.length === 0) {
            throw new Error('word_insert_table requires non-empty headers or rows');
        }
        var colCount = 0;
        for (var i = 0; i < allRows.length; i++) {
            if (Array.isArray(allRows[i]) && allRows[i].length > colCount) {
                colCount = allRows[i].length;
            }
        }
        if (colCount === 0) {
            throw new Error('word_insert_table rows must be 2D arrays');
        }

        window.Asc.scope.wordTable = {
            hasHeader: headers.length > 0,
            allRows: allRows,
            colCount: colCount,
            scheme: typeof params.scheme === 'string' ? params.scheme : 'blue',
        };

        return await withGroupAction('AI Insert Table', function () {
            return callCommand(function () {
                var p = Asc.scope.wordTable;
                var schemes = {
                    blue: {header: [47, 85, 151], zebra: [237, 242, 250], border: [208, 215, 229]},
                    green: {header: [46, 125, 50], zebra: [237, 247, 237], border: [200, 230, 201]},
                    orange: {header: [198, 89, 17], zebra: [253, 242, 234], border: [245, 203, 167]},
                    gray: {header: [75, 85, 99], zebra: [243, 244, 246], border: [209, 213, 219]},
                };
                var sc = schemes[p.scheme] || schemes.blue;
                var doc = Api.GetDocument();
                var table = Api.CreateTable(p.colCount, p.allRows.length);
                table.SetWidth('percent', 100);
                if (table.SetTableBorderTop) table.SetTableBorderTop('single', 4, 0, sc.border[0], sc.border[1], sc.border[2]);
                if (table.SetTableBorderBottom) table.SetTableBorderBottom('single', 4, 0, sc.border[0], sc.border[1], sc.border[2]);
                if (table.SetTableBorderLeft) table.SetTableBorderLeft('single', 4, 0, sc.border[0], sc.border[1], sc.border[2]);
                if (table.SetTableBorderRight) table.SetTableBorderRight('single', 4, 0, sc.border[0], sc.border[1], sc.border[2]);
                if (table.SetTableBorderInsideH) table.SetTableBorderInsideH('single', 4, 0, sc.border[0], sc.border[1], sc.border[2]);
                if (table.SetTableBorderInsideV) table.SetTableBorderInsideV('single', 4, 0, sc.border[0], sc.border[1], sc.border[2]);

                for (var r = 0; r < p.allRows.length; r++) {
                    var rowObj = table.GetRow(r);
                    var rowData = Array.isArray(p.allRows[r]) ? p.allRows[r] : [];
                    var isHeader = p.hasHeader && r === 0;
                    var isZebra = !isHeader && ((p.hasHeader ? r - 1 : r) % 2 === 1);
                    for (var c = 0; c < p.colCount; c++) {
                        var cell = rowObj.GetCell(c);
                        if (!cell) continue;
                        if (isHeader && cell.SetShd) {
                            cell.SetShd('clear', sc.header[0], sc.header[1], sc.header[2]);
                        } else if (isZebra && cell.SetShd) {
                            cell.SetShd('clear', sc.zebra[0], sc.zebra[1], sc.zebra[2]);
                        }
                        var content = cell.GetContent();
                        var par = content.GetElement(0);
                        if (!par) {
                            par = Api.CreateParagraph();
                            content.Push(par);
                        }
                        var val = rowData[c] === null || rowData[c] === undefined ? '' : String(rowData[c]);
                        var run = par.AddText(val);
                        if (isHeader) {
                            par.SetJc('center');
                            if (run && run.SetBold) run.SetBold(true);
                            if (run && run.SetColor) run.SetColor(255, 255, 255);
                        } else {
                            if (run && run.SetColor) run.SetColor(31, 41, 55);
                        }
                    }
                }
                doc.Push(table);
                return {applied: true, rows: p.allRows.length, cols: p.colCount, scheme: p.scheme};
            });
        });
    }

    async function cmdWordParagraphStyle(params) {
        if (editorType() !== 'word') {
            throw new Error('word_paragraph_style only works in word editor');
        }
        window.Asc.scope.parStyle = {
            search: typeof params.search === 'string' ? params.search : '',
            align: typeof params.align === 'string' ? params.align : '',
            line_spacing: typeof params.line_spacing === 'number' && params.line_spacing > 0 ? params.line_spacing : 0,
            space_before: typeof params.space_before === 'number' ? params.space_before : null,
            space_after: typeof params.space_after === 'number' ? params.space_after : null,
            first_line_indent: typeof params.first_line_indent === 'number' ? params.first_line_indent : null,
            left_indent: typeof params.left_indent === 'number' ? params.left_indent : null,
        };
        return await withGroupAction('AI Paragraph Style', function () {
            return callCommand(function () {
                var p = Asc.scope.parStyle;
                var doc = Api.GetDocument();
                var targets = [];
                if (p.search) {
                    var count = doc.GetElementsCount ? doc.GetElementsCount() : 0;
                    for (var i = 0; i < count; i++) {
                        var el = doc.GetElement(i);
                        if (el && el.GetClassType && el.GetClassType() === 'paragraph' && el.GetText && el.GetText().indexOf(p.search) !== -1) {
                            targets.push(el);
                        }
                    }
                }
                if (targets.length === 0) {
                    var cur = doc.GetCurrentParagraph ? doc.GetCurrentParagraph() : null;
                    if (cur) targets.push(cur);
                }
                if (targets.length === 0) {
                    return {error: 'no_paragraph_found'};
                }
                for (var t = 0; t < targets.length; t++) {
                    var par = targets[t];
                    if (p.align && par.SetJc) par.SetJc(p.align);
                    if (p.line_spacing > 0 && par.SetSpacingLine) par.SetSpacingLine(Math.round(p.line_spacing * 240), 'auto');
                    if (p.space_before !== null && par.SetSpacingBefore) par.SetSpacingBefore(Math.round(p.space_before * 20));
                    if (p.space_after !== null && par.SetSpacingAfter) par.SetSpacingAfter(Math.round(p.space_after * 20));
                    if (p.first_line_indent !== null && par.SetIndFirstLine) par.SetIndFirstLine(Math.round(p.first_line_indent * 20));
                    if (p.left_indent !== null && par.SetIndLeft) par.SetIndLeft(Math.round(p.left_indent * 20));
                }
                return {applied: true, paragraphs_styled: targets.length};
            });
        });
    }

    async function cmdPptAddTable(params) {
        if (editorType() !== 'slide') {
            throw new Error('ppt_add_table only works in presentation editor');
        }
        var headers = Array.isArray(params.headers) ? params.headers.map(String) : [];
        var rows = Array.isArray(params.rows) ? params.rows : [];
        var allRows = headers.length > 0 ? [headers].concat(rows) : rows;
        if (allRows.length === 0) {
            throw new Error('ppt_add_table requires non-empty headers or rows');
        }
        var colCount = 0;
        for (var i = 0; i < allRows.length; i++) {
            if (Array.isArray(allRows[i]) && allRows[i].length > colCount) {
                colCount = allRows[i].length;
            }
        }
        if (colCount === 0) {
            throw new Error('ppt_add_table rows must be 2D arrays');
        }

        window.Asc.scope.pptTable = {
            slide_number: typeof params.slide_number === 'number' ? params.slide_number : 0,
            hasHeader: headers.length > 0,
            allRows: allRows,
            colCount: colCount,
            scheme: typeof params.scheme === 'string' ? params.scheme : 'blue',
        };

        return await withGroupAction('AI PPT Table', function () {
            return callCommand(function () {
                var p = Asc.scope.pptTable;
                var pres = Api.GetPresentation();
                var slide = p.slide_number > 0 ? pres.GetSlideByIndex(p.slide_number - 1) : pres.GetCurrentSlide();
                if (!slide) {
                    return {error: 'slide_not_found'};
                }
                var slideW = pres.GetWidth ? pres.GetWidth() : 9144000;
                var slideH = pres.GetHeight ? pres.GetHeight() : 5143500;
                var tableW = Math.round(slideW * 0.84);
                var tableH = Math.min(Math.round(slideH * 0.62), p.allRows.length * 520000);
                var x = Math.round((slideW - tableW) / 2);
                var y = Math.round(slideH * 0.24);

                var schemes = {
                    blue: {header: [47, 85, 151], zebra: [237, 242, 250]},
                    green: {header: [46, 125, 50], zebra: [237, 247, 237]},
                    orange: {header: [198, 89, 17], zebra: [253, 242, 234]},
                    gray: {header: [75, 85, 99], zebra: [243, 244, 246]},
                };
                var sc = schemes[p.scheme] || schemes.blue;

                var table = Api.CreateTable(p.colCount, p.allRows.length);
                table.SetPosition(x, y);
                table.SetSize(tableW, tableH);

                var whiteText = Api.CreateSolidFill(Api.CreateRGBColor(255, 255, 255));
                var darkText = Api.CreateSolidFill(Api.CreateRGBColor(31, 41, 55));
                var headerFill = Api.CreateSolidFill(Api.CreateRGBColor(sc.header[0], sc.header[1], sc.header[2]));
                var zebraFill = Api.CreateSolidFill(Api.CreateRGBColor(sc.zebra[0], sc.zebra[1], sc.zebra[2]));
                var whiteFill = Api.CreateSolidFill(Api.CreateRGBColor(255, 255, 255));

                for (var r = 0; r < p.allRows.length; r++) {
                    var rowObj = table.GetRow(r);
                    var rowData = Array.isArray(p.allRows[r]) ? p.allRows[r] : [];
                    var isHeader = p.hasHeader && r === 0;
                    var isZebra = !isHeader && ((p.hasHeader ? r - 1 : r) % 2 === 1);
                    for (var c = 0; c < p.colCount; c++) {
                        var cell = rowObj.GetCell(c);
                        if (!cell) continue;
                        if (cell.SetFill) {
                            cell.SetFill(isHeader ? headerFill : (isZebra ? zebraFill : whiteFill));
                        }
                        var content = cell.GetContent();
                        if (content) {
                            content.RemoveAllElements();
                            var par = Api.CreateParagraph();
                            par.SetJc(isHeader ? 'center' : 'left');
                            var val = rowData[c] === null || rowData[c] === undefined ? '' : String(rowData[c]);
                            var run = par.AddText(val);
                            if (run && run.SetFontSize) run.SetFontSize(isHeader ? 28 : 26);
                            if (isHeader && run && run.SetBold) run.SetBold(true);
                            if (run && run.SetFill) run.SetFill(isHeader ? whiteText : darkText);
                            content.Push(par);
                        }
                    }
                }
                slide.AddObject(table);
                return {applied: true, rows: p.allRows.length, cols: p.colCount};
            });
        });
    }

    async function cmdPptAddChart(params) {
        if (editorType() !== 'slide') {
            throw new Error('ppt_add_chart only works in presentation editor');
        }
        var aliases = {column: 'bar', line: 'lineNormal'};
        var rawType = typeof params.chart_type === 'string' && params.chart_type.trim() ? params.chart_type.trim() : 'bar';
        var chartType = aliases[rawType] || rawType;
        var data = Array.isArray(params.data) ? params.data : [];
        if (data.length === 0 || !Array.isArray(data[0])) {
            throw new Error('ppt_add_chart requires 2D numeric array data, e.g. [[120,150,180],[90,110,140]]');
        }
        var series = Array.isArray(params.series) ? params.series.map(String) : [];
        var categories = Array.isArray(params.categories) ? params.categories.map(String) : [];

        window.Asc.scope.pptChart = {
            slide_number: typeof params.slide_number === 'number' ? params.slide_number : 0,
            chartType: chartType,
            data: data,
            series: series,
            categories: categories,
            title: typeof params.title === 'string' ? params.title : '',
        };

        return await withGroupAction('AI PPT Chart', function () {
            return callCommand(function () {
                var p = Asc.scope.pptChart;
                var pres = Api.GetPresentation();
                var slide = p.slide_number > 0 ? pres.GetSlideByIndex(p.slide_number - 1) : pres.GetCurrentSlide();
                if (!slide) {
                    return {error: 'slide_not_found'};
                }
                var series = p.series.slice();
                while (series.length < p.data.length) series.push('Series ' + (series.length + 1));
                var pointsLen = p.data[0].length;
                var cats = p.categories.slice();
                while (cats.length < pointsLen) cats.push('Item ' + (cats.length + 1));

                var slideW = pres.GetWidth ? pres.GetWidth() : 9144000;
                var slideH = pres.GetHeight ? pres.GetHeight() : 5143500;
                var w = Math.round(slideW * 0.72);
                var h = Math.round(slideH * 0.62);
                var x = Math.round((slideW - w) / 2);
                var y = Math.round(slideH * 0.24);

                var chart = Api.CreateChart(p.chartType, p.data, series, cats, w, h, 24);
                if (!chart) {
                    return {error: 'failed_to_create_chart'};
                }
                chart.SetPosition(x, y);
                if (p.title && chart.SetTitle) {
                    chart.SetTitle(p.title, 14);
                }
                slide.AddObject(chart);
                return {applied: true, chart_type: p.chartType, title: p.title};
            });
        });
    }

    async function cmdPptManageSlide(params) {
        if (editorType() !== 'slide') {
            throw new Error('ppt_manage_slide only works in presentation editor');
        }
        var action = typeof params.action === 'string' ? params.action.trim() : '';
        if (action !== 'duplicate' && action !== 'delete' && action !== 'set_background') {
            throw new Error('ppt_manage_slide requires action="duplicate"|"delete"|"set_background"');
        }
        window.Asc.scope.pptManage = {
            action: action,
            slide_number: typeof params.slide_number === 'number' ? params.slide_number : 0,
            color: parseHexRgb(params.color),
            gradient: Array.isArray(params.gradient_colors)
                ? params.gradient_colors.map(parseHexRgb).filter(Boolean)
                : [],
        };
        return await withGroupAction('AI Manage Slide', function () {
            return callCommand(function () {
                var p = Asc.scope.pptManage;
                var pres = Api.GetPresentation();
                var slide = p.slide_number > 0 ? pres.GetSlideByIndex(p.slide_number - 1) : pres.GetCurrentSlide();
                if (!slide) {
                    return {error: 'slide_not_found'};
                }
                if (p.action === 'duplicate') {
                    var idx = typeof slide.GetSlideIndex === 'function' ? slide.GetSlideIndex() : 0;
                    slide.Duplicate(idx + 1);
                    return {applied: true, action: 'duplicate', slides_count: pres.GetSlidesCount()};
                }
                if (p.action === 'delete') {
                    if (pres.GetSlidesCount() <= 1) {
                        return {error: 'cannot_delete_last_slide'};
                    }
                    slide.Delete();
                    return {applied: true, action: 'delete', slides_count: pres.GetSlidesCount()};
                }
                // set_background
                var fill = null;
                if (p.gradient.length >= 2) {
                    var stops = [];
                    var step = 100000 / (p.gradient.length - 1);
                    for (var i = 0; i < p.gradient.length; i++) {
                        var g = p.gradient[i];
                        stops.push(Api.CreateGradientStop(Api.CreateRGBColor(g[0], g[1], g[2]), Math.round(i * step)));
                    }
                    fill = Api.CreateLinearGradientFill(stops, 5400000);
                } else if (p.color) {
                    fill = Api.CreateSolidFill(Api.CreateRGBColor(p.color[0], p.color[1], p.color[2]));
                } else {
                    return {error: 'set_background requires color (#RRGGBB) or gradient_colors'};
                }
                slide.SetBackground(fill);
                return {applied: true, action: 'set_background'};
            });
        });
    }

    function normalizeImageUrl(raw) {
        if (typeof raw !== 'string') {
            return '';
        }
        var url = raw.trim();
        if (!url) {
            return '';
        }
        if (/^(https?:\/\/|data:image\/)/i.test(url)) {
            return url;
        }
        if (typeof window !== 'undefined' && window.location && window.location.origin) {
            return window.location.origin + '/' + url.replace(/^\/+/, '');
        }
        return url;
    }

    async function cmdWordInsertPage(params) {
        if (editorType() !== 'word') {
            throw new Error('word_insert_page only works in word editor');
        }
        var mode = typeof params.mode === 'string' ? params.mode.trim().toLowerCase() : 'page_break';
        if (mode !== 'page_break' && mode !== 'blank_page' && mode !== 'footnote') {
            throw new Error('word_insert_page requires mode="page_break"|"blank_page"|"footnote"');
        }
        var position = typeof params.position === 'string' ? params.position.trim().toLowerCase() : 'end';
        var text = typeof params.text === 'string' ? params.text.trim() : '';
        if (mode === 'footnote' && !text) {
            throw new Error('word_insert_page(mode="footnote") requires non-empty text');
        }
        window.Asc.scope.wordPage = {
            mode: mode,
            position: position,
            text: text,
        };
        return await withGroupAction('AI Word Page / Footnote', function () {
            return callCommand(function () {
                var p = Asc.scope.wordPage;
                var doc = Api.GetDocument();
                if (p.mode === 'footnote') {
                    if (typeof doc.AddFootnote !== 'function') {
                        return {error: 'footnote_api_unavailable'};
                    }
                    var fn = doc.AddFootnote();
                    if (!fn) {
                        return {error: 'failed_to_add_footnote'};
                    }
                    var fnPar = fn.GetElement ? fn.GetElement(0) : null;
                    if (!fnPar) {
                        fnPar = Api.CreateParagraph();
                        if (fn.Push) fn.Push(fnPar);
                    }
                    fnPar.AddText(p.text);
                    return {applied: true, mode: 'footnote', text: p.text};
                }
                if (p.mode === 'blank_page') {
                    var brPar = Api.CreateParagraph();
                    brPar.AddPageBreak();
                    var emptyPar = Api.CreateParagraph();
                    if (p.text) {
                        emptyPar.AddText(p.text);
                    }
                    if (p.position === 'start' && typeof doc.InsertContent === 'function') {
                        if (typeof doc.GetElement === 'function' && doc.GetElementsCount && doc.GetElementsCount() > 0) {
                            var first = doc.GetElement(0);
                            if (first && first.AddElement) {
                                doc.Push(brPar);
                                doc.Push(emptyPar);
                            } else {
                                doc.Push(brPar);
                                doc.Push(emptyPar);
                            }
                        } else {
                            doc.Push(brPar);
                            doc.Push(emptyPar);
                        }
                    } else if (p.position === 'current' && typeof doc.InsertContent === 'function') {
                        doc.InsertContent([brPar, emptyPar]);
                    } else {
                        doc.Push(brPar);
                        doc.Push(emptyPar);
                    }
                    return {applied: true, mode: 'blank_page', position: p.position};
                }
                // page_break
                var pageBreakPar = Api.CreateParagraph();
                pageBreakPar.AddPageBreak();
                if (p.position === 'current' && typeof doc.InsertContent === 'function') {
                    doc.InsertContent([pageBreakPar]);
                } else {
                    doc.Push(pageBreakPar);
                }
                return {applied: true, mode: 'page_break', position: p.position};
            });
        });
    }

    async function cmdWordInsertImage(params) {
        if (editorType() !== 'word') {
            throw new Error('word_insert_image only works in word editor');
        }
        var url = normalizeImageUrl(params.url);
        if (!url) {
            throw new Error('word_insert_image requires non-empty url (http/https/data:image)');
        }
        var widthCm = typeof params.width_cm === 'number' && params.width_cm > 0 ? Math.min(params.width_cm, 18) : 13;
        var heightCm = typeof params.height_cm === 'number' && params.height_cm > 0 ? Math.min(params.height_cm, 22) : 7.5;
        var align = typeof params.align === 'string' && params.align.trim() ? params.align.trim() : 'center';
        var caption = typeof params.caption === 'string' ? params.caption.trim() : '';
        var atCursor = params.at_cursor === true;

        window.Asc.scope.wordImg = {
            url: url,
            wEmu: Math.round(widthCm * 360000),
            hEmu: Math.round(heightCm * 360000),
            align: align,
            caption: caption,
            atCursor: atCursor,
        };
        return await withGroupAction('AI Word Insert Image', function () {
            return callCommand(function () {
                var p = Asc.scope.wordImg;
                var doc = Api.GetDocument();
                var img = Api.CreateImage(p.url, p.wEmu, p.hEmu);
                if (!img) {
                    return {error: 'failed_to_create_image'};
                }
                var par = Api.CreateParagraph();
                if (par.SetJc) par.SetJc(p.align);
                par.AddDrawing(img);
                var nodes = [par];
                if (p.caption) {
                    var capPar = Api.CreateParagraph();
                    if (capPar.SetJc) capPar.SetJc(p.align);
                    if (capPar.SetSpacingAfter) capPar.SetSpacingAfter(160);
                    var run = capPar.AddText(p.caption);
                    if (run && run.SetItalic) run.SetItalic(true);
                    if (run && run.SetFontSize) run.SetFontSize(20);
                    if (run && run.SetColor) run.SetColor(107, 114, 128);
                    nodes.push(capPar);
                }
                if (p.atCursor && typeof doc.InsertContent === 'function') {
                    doc.InsertContent(nodes);
                } else {
                    for (var i = 0; i < nodes.length; i++) {
                        doc.Push(nodes[i]);
                    }
                }
                return {applied: true, caption: p.caption};
            });
        });
    }

    async function cmdWordInsertForm(params) {
        if (editorType() !== 'word') {
            throw new Error('word_insert_form only works in word editor');
        }
        var title = typeof params.title === 'string' ? params.title.trim() : '';
        var subtitle = typeof params.subtitle === 'string' ? params.subtitle.trim() : '';
        var rawFields = Array.isArray(params.fields) ? params.fields : [];
        if (!title && rawFields.length === 0) {
            throw new Error('word_insert_form requires title or non-empty fields array');
        }
        var fields = [];
        for (var i = 0; i < Math.min(rawFields.length, 60); i++) {
            var f = rawFields[i];
            if (!f || typeof f !== 'object') continue;
            fields.push({
                type: typeof f.type === 'string' ? f.type.trim().toLowerCase() : 'text',
                label: typeof f.label === 'string' ? f.label.trim() : '',
                key: typeof f.key === 'string' && f.key.trim() ? f.key.trim() : ('field_' + (i + 1)),
                placeholder: typeof f.placeholder === 'string' ? f.placeholder : '',
                tip: typeof f.tip === 'string' ? f.tip : '',
                required: f.required === true,
                checked: f.checked === true,
                options: Array.isArray(f.options) ? f.options.map(String) : [],
                text: typeof f.text === 'string' ? f.text : '',
            });
        }
        window.Asc.scope.wordForm = {
            title: title,
            subtitle: subtitle,
            fields: fields,
        };
        return await withGroupAction('AI Word Form Template', function () {
            return callCommand(function () {
                var p = Asc.scope.wordForm;
                var doc = Api.GetDocument();
                var createdControls = 0;

                if (p.title) {
                    var titlePar = Api.CreateParagraph();
                    if (titlePar.SetJc) titlePar.SetJc('center');
                    if (titlePar.SetSpacingAfter) titlePar.SetSpacingAfter(120);
                    var tRun = titlePar.AddText(p.title);
                    if (tRun && tRun.SetBold) tRun.SetBold(true);
                    if (tRun && tRun.SetFontSize) tRun.SetFontSize(36);
                    if (tRun && tRun.SetColor) tRun.SetColor(30, 58, 138);
                    doc.Push(titlePar);
                }
                if (p.subtitle) {
                    var subPar = Api.CreateParagraph();
                    if (subPar.SetJc) subPar.SetJc('center');
                    if (subPar.SetSpacingAfter) subPar.SetSpacingAfter(200);
                    var sRun = subPar.AddText(p.subtitle);
                    if (sRun && sRun.SetFontSize) sRun.SetFontSize(22);
                    if (sRun && sRun.SetColor) sRun.SetColor(100, 116, 139);
                    doc.Push(subPar);
                }

                for (var i = 0; i < p.fields.length; i++) {
                    var item = p.fields[i];
                    var par = Api.CreateParagraph();
                    if (par.SetSpacingBefore) par.SetSpacingBefore(80);
                    if (par.SetSpacingAfter) par.SetSpacingAfter(100);

                    if (item.type === 'heading') {
                        if (par.SetSpacingBefore) par.SetSpacingBefore(180);
                        var hRun = par.AddText(item.label || item.text || '');
                        if (hRun && hRun.SetBold) hRun.SetBold(true);
                        if (hRun && hRun.SetFontSize) hRun.SetFontSize(28);
                        if (hRun && hRun.SetColor) hRun.SetColor(30, 64, 175);
                        doc.Push(par);
                        continue;
                    }
                    if (item.type === 'paragraph') {
                        var pRun = par.AddText(item.text || item.label || '');
                        if (pRun && pRun.SetFontSize) pRun.SetFontSize(22);
                        if (pRun && pRun.SetColor) pRun.SetColor(55, 65, 81);
                        doc.Push(par);
                        continue;
                    }

                    if (item.label) {
                        var lblRun = par.AddText(item.label + (item.required ? ' *' : '') + '：');
                        if (lblRun && lblRun.SetBold) lblRun.SetBold(true);
                        if (lblRun && lblRun.SetFontSize) lblRun.SetFontSize(22);
                        if (lblRun && lblRun.SetColor) lblRun.SetColor(31, 41, 55);
                    }

                    if (item.type === 'checkbox') {
                        var opts = item.options.length > 0 ? item.options : [item.text || '确认'];
                        for (var c = 0; c < opts.length; c++) {
                            if (typeof Api.CreateCheckBoxForm === 'function') {
                                var cb = Api.CreateCheckBoxForm({
                                    key: item.key + '_' + c,
                                    tip: item.tip || opts[c],
                                    required: item.required,
                                    checked: item.checked && c === 0,
                                });
                                if (cb) {
                                    par.AddElement(cb);
                                    createdControls++;
                                }
                            } else {
                                par.AddText('□ ');
                            }
                            par.AddText(' ' + opts[c] + '    ');
                        }
                    } else if ((item.type === 'dropdown' || item.type === 'combobox') && typeof Api.CreateComboBoxForm === 'function') {
                        var combo = Api.CreateComboBoxForm({
                            key: item.key,
                            tip: item.tip || item.label,
                            required: item.required,
                            placeholder: item.placeholder || '请选择',
                            editable: item.type === 'combobox',
                            items: item.options.length > 0 ? item.options : ['选项一', '选项二'],
                        });
                        if (combo) {
                            par.AddElement(combo);
                            createdControls++;
                        }
                    } else if (item.type === 'date' && typeof Api.CreateDateForm === 'function') {
                        var dt = Api.CreateDateForm({
                            key: item.key,
                            tip: item.tip || item.label,
                            required: item.required,
                            placeholder: item.placeholder || 'YYYY-MM-DD',
                        });
                        if (dt) {
                            par.AddElement(dt);
                            createdControls++;
                        }
                    } else if (typeof Api.CreateTextForm === 'function') {
                        var tf = Api.CreateTextForm({
                            key: item.key,
                            tip: item.tip || item.label,
                            required: item.required,
                            placeholder: item.placeholder || ('请输入' + (item.label || '内容')),
                            multiLine: item.type === 'multiline',
                            autoFit: true,
                        });
                        if (tf) {
                            par.AddElement(tf);
                            createdControls++;
                        }
                    } else {
                        par.AddText('______________________');
                    }
                    doc.Push(par);
                }
                return {applied: true, title: p.title, fields_count: p.fields.length, controls_created: createdControls};
            });
        });
    }

    async function cmdPptInsertImage(params) {
        if (editorType() !== 'slide') {
            throw new Error('ppt_insert_image only works in presentation editor');
        }
        var url = normalizeImageUrl(params.url);
        if (!url) {
            throw new Error('ppt_insert_image requires non-empty url (http/https/data:image)');
        }
        var placement = typeof params.placement === 'string' ? params.placement.trim().toLowerCase() : 'center';
        window.Asc.scope.pptImg = {
            slide_number: typeof params.slide_number === 'number' ? params.slide_number : 0,
            url: url,
            placement: placement,
            x_cm: typeof params.x_cm === 'number' ? params.x_cm : null,
            y_cm: typeof params.y_cm === 'number' ? params.y_cm : null,
            w_cm: typeof params.w_cm === 'number' && params.w_cm > 0 ? params.w_cm : null,
            h_cm: typeof params.h_cm === 'number' && params.h_cm > 0 ? params.h_cm : null,
        };
        return await withGroupAction('AI PPT Insert Image', function () {
            return callCommand(function () {
                var p = Asc.scope.pptImg;
                var pres = Api.GetPresentation();
                var slide = p.slide_number > 0 ? pres.GetSlideByIndex(p.slide_number - 1) : pres.GetCurrentSlide();
                if (!slide) {
                    return {error: 'slide_not_found'};
                }
                var slideW = pres.GetWidth ? pres.GetWidth() : 9144000;
                var slideH = pres.GetHeight ? pres.GetHeight() : 5143500;
                var w = p.w_cm !== null ? Math.round(p.w_cm * 360000) : Math.round(slideW * 0.46);
                var h = p.h_cm !== null ? Math.round(p.h_cm * 360000) : Math.round(slideH * 0.56);
                var x = Math.round((slideW - w) / 2);
                var y = Math.round(slideH * 0.24);
                if (p.placement === 'right') {
                    x = Math.round(slideW * 0.50);
                    w = p.w_cm !== null ? w : Math.round(slideW * 0.44);
                } else if (p.placement === 'left') {
                    x = Math.round(slideW * 0.06);
                    w = p.w_cm !== null ? w : Math.round(slideW * 0.44);
                } else if (p.placement === 'full') {
                    x = Math.round(slideW * 0.06);
                    y = Math.round(slideH * 0.20);
                    w = p.w_cm !== null ? w : Math.round(slideW * 0.88);
                    h = p.h_cm !== null ? h : Math.round(slideH * 0.70);
                }
                if (p.x_cm !== null) x = Math.round(p.x_cm * 360000);
                if (p.y_cm !== null) y = Math.round(p.y_cm * 360000);

                var img = Api.CreateImage(p.url, w, h);
                if (!img) {
                    return {error: 'failed_to_create_image'};
                }
                img.SetPosition(x, y);
                slide.AddObject(img);
                return {applied: true, placement: p.placement};
            });
        });
    }

    async function cmdPptGenerateDeck(params) {
        if (editorType() !== 'slide') {
            throw new Error('ppt_generate_deck only works in presentation editor');
        }
        var rawSlides = Array.isArray(params.slides) ? params.slides : [];
        if (rawSlides.length === 0) {
            throw new Error('ppt_generate_deck requires non-empty slides array');
        }
        var theme = typeof params.theme === 'string' && params.theme.trim() ? params.theme.trim().toLowerCase() : 'modern';
        var rawPalette = params.palette && typeof params.palette === 'object' ? params.palette : null;
        var parsedPalette = null;
        if (rawPalette) {
            var coverBgRaw = rawPalette.cover_bg;
            var cover1 = null;
            var cover2 = null;
            if (Array.isArray(coverBgRaw)) {
                cover1 = parseHexRgb(coverBgRaw[0]);
                cover2 = parseHexRgb(coverBgRaw[1]) || cover1;
            } else if (typeof coverBgRaw === 'string') {
                cover1 = parseHexRgb(coverBgRaw);
                cover2 = cover1;
            }
            parsedPalette = {
                bg: parseHexRgb(rawPalette.bg),
                coverBg1: cover1 || parseHexRgb(rawPalette.cover_bg1),
                coverBg2: cover2 || parseHexRgb(rawPalette.cover_bg2),
                accent: parseHexRgb(rawPalette.accent),
                accentSoft: parseHexRgb(rawPalette.accent_soft),
                cardBg: parseHexRgb(rawPalette.card_bg),
                cardBorder: parseHexRgb(rawPalette.card_border),
                title: parseHexRgb(rawPalette.title),
                body: parseHexRgb(rawPalette.body),
                muted: parseHexRgb(rawPalette.muted),
                onCover: parseHexRgb(rawPalette.on_cover),
                onCoverMuted: parseHexRgb(rawPalette.on_cover_muted),
            };
        }
        var replaceExisting = params.replace_existing === true;
        var slides = [];
        for (var i = 0; i < Math.min(rawSlides.length, 30); i++) {
            var s = rawSlides[i];
            if (!s || typeof s !== 'object') continue;
            slides.push({
                layout: typeof s.layout === 'string' ? s.layout.trim().toLowerCase() : (i === 0 ? 'cover' : 'bullets'),
                title: typeof s.title === 'string' ? s.title.trim() : '',
                subtitle: typeof s.subtitle === 'string' ? s.subtitle.trim() : '',
                footer: typeof s.footer === 'string' ? s.footer.trim() : '',
                bullets: Array.isArray(s.bullets) ? s.bullets.map(String) : [],
                left_title: typeof s.left_title === 'string' ? s.left_title.trim() : '',
                left_bullets: Array.isArray(s.left_bullets) ? s.left_bullets.map(String) : [],
                right_title: typeof s.right_title === 'string' ? s.right_title.trim() : '',
                right_bullets: Array.isArray(s.right_bullets) ? s.right_bullets.map(String) : [],
                metrics: Array.isArray(s.metrics)
                    ? s.metrics.slice(0, 4).map(function (m) {
                        return {
                            value: m && m.value !== undefined ? String(m.value) : '',
                            label: m && m.label !== undefined ? String(m.label) : '',
                            note: m && m.note !== undefined ? String(m.note) : '',
                        };
                    })
                    : [],
            });
        }
        if (slides.length === 0) {
            throw new Error('ppt_generate_deck slides array has no valid slide objects');
        }

        window.Asc.scope.pptDeck = {
            theme: theme,
            palette: parsedPalette,
            replaceExisting: replaceExisting,
            slides: slides,
        };

        return await withGroupAction('AI Generate PPT Deck', function () {
            return callCommand(function () {
                var p = Asc.scope.pptDeck;
                var pres = Api.GetPresentation();
                var slideW = pres.GetWidth ? pres.GetWidth() : 9144000;
                var slideH = pres.GetHeight ? pres.GetHeight() : 5143500;
                var initialCount = pres.GetSlidesCount ? pres.GetSlidesCount() : 0;

                var themes = {
                    modern: {
                        bg: [248, 250, 252],
                        coverBg1: [15, 23, 42],
                        coverBg2: [30, 64, 175],
                        accent: [37, 99, 235],
                        accentSoft: [239, 246, 255],
                        cardBg: [255, 255, 255],
                        cardBorder: [226, 232, 240],
                        title: [15, 23, 42],
                        body: [51, 65, 85],
                        muted: [100, 116, 139],
                        onCover: [255, 255, 255],
                        onCoverMuted: [203, 213, 225],
                    },
                    corporate: {
                        bg: [250, 250, 249],
                        coverBg1: [23, 37, 84],
                        coverBg2: [30, 58, 138],
                        accent: [180, 130, 40],
                        accentSoft: [254, 249, 235],
                        cardBg: [255, 255, 255],
                        cardBorder: [231, 229, 228],
                        title: [23, 37, 84],
                        body: [68, 64, 60],
                        muted: [120, 113, 108],
                        onCover: [255, 255, 255],
                        onCoverMuted: [219, 234, 254],
                    },
                    minimal: {
                        bg: [255, 255, 255],
                        coverBg1: [240, 253, 244],
                        coverBg2: [220, 252, 231],
                        accent: [52, 125, 26],
                        accentSoft: [240, 253, 244],
                        cardBg: [248, 250, 252],
                        cardBorder: [226, 232, 240],
                        title: [17, 24, 39],
                        body: [55, 65, 81],
                        muted: [107, 114, 128],
                        onCover: [20, 83, 45],
                        onCoverMuted: [52, 125, 26],
                    },
                    dark: {
                        bg: [15, 23, 42],
                        coverBg1: [2, 6, 23],
                        coverBg2: [30, 41, 59],
                        accent: [56, 189, 248],
                        accentSoft: [30, 41, 59],
                        cardBg: [30, 41, 59],
                        cardBorder: [51, 65, 85],
                        title: [248, 250, 252],
                        body: [226, 232, 240],
                        muted: [148, 163, 184],
                        onCover: [248, 250, 252],
                        onCoverMuted: [148, 163, 184],
                    },
                    warm: {
                        bg: [255, 251, 245],
                        coverBg1: [124, 45, 18],
                        coverBg2: [234, 88, 12],
                        accent: [234, 88, 12],
                        accentSoft: [255, 247, 237],
                        cardBg: [255, 255, 255],
                        cardBorder: [254, 215, 170],
                        title: [67, 20, 7],
                        body: [87, 83, 78],
                        muted: [120, 113, 108],
                        onCover: [255, 255, 255],
                        onCoverMuted: [255, 237, 213],
                    },
                    violet: {
                        bg: [250, 245, 255],
                        coverBg1: [46, 16, 101],
                        coverBg2: [109, 40, 217],
                        accent: [124, 58, 237],
                        accentSoft: [245, 243, 255],
                        cardBg: [255, 255, 255],
                        cardBorder: [221, 214, 254],
                        title: [46, 16, 101],
                        body: [55, 65, 81],
                        muted: [107, 114, 128],
                        onCover: [255, 255, 255],
                        onCoverMuted: [237, 233, 254],
                    },
                    crimson: {
                        bg: [255, 248, 248],
                        coverBg1: [127, 29, 29],
                        coverBg2: [185, 28, 28],
                        accent: [220, 38, 38],
                        accentSoft: [254, 242, 242],
                        cardBg: [255, 255, 255],
                        cardBorder: [254, 202, 202],
                        title: [69, 10, 10],
                        body: [68, 64, 60],
                        muted: [120, 113, 108],
                        onCover: [255, 255, 255],
                        onCoverMuted: [254, 226, 226],
                    },
                };
                var baseTh = themes[p.theme] || themes.modern;
                var th = {
                    bg: baseTh.bg,
                    coverBg1: baseTh.coverBg1,
                    coverBg2: baseTh.coverBg2,
                    accent: baseTh.accent,
                    accentSoft: baseTh.accentSoft,
                    cardBg: baseTh.cardBg,
                    cardBorder: baseTh.cardBorder,
                    title: baseTh.title,
                    body: baseTh.body,
                    muted: baseTh.muted,
                    onCover: baseTh.onCover,
                    onCoverMuted: baseTh.onCoverMuted,
                };
                function mixRgb(a, b, ratio) {
                    return [
                        Math.round(a[0] * (1 - ratio) + b[0] * ratio),
                        Math.round(a[1] * (1 - ratio) + b[1] * ratio),
                        Math.round(a[2] * (1 - ratio) + b[2] * ratio),
                    ];
                }
                if (p.palette) {
                    var pal = p.palette;
                    if (pal.accent) {
                        th.accent = pal.accent;
                        if (!pal.accentSoft) th.accentSoft = mixRgb(pal.accent, [255, 255, 255], 0.9);
                        if (!pal.coverBg1) th.coverBg1 = mixRgb(pal.accent, [10, 15, 28], 0.62);
                        if (!pal.coverBg2) th.coverBg2 = mixRgb(pal.accent, [10, 15, 28], 0.25);
                    }
                    if (pal.bg) th.bg = pal.bg;
                    if (pal.coverBg1) th.coverBg1 = pal.coverBg1;
                    if (pal.coverBg2) th.coverBg2 = pal.coverBg2;
                    if (pal.accentSoft) th.accentSoft = pal.accentSoft;
                    if (pal.cardBg) th.cardBg = pal.cardBg;
                    if (pal.cardBorder) th.cardBorder = pal.cardBorder;
                    if (pal.title) th.title = pal.title;
                    if (pal.body) th.body = pal.body;
                    if (pal.muted) th.muted = pal.muted;
                    if (pal.onCover) th.onCover = pal.onCover;
                    if (pal.onCoverMuted) th.onCoverMuted = pal.onCoverMuted;
                }

                function makeFill(rgb) {
                    return Api.CreateSolidFill(Api.CreateRGBColor(rgb[0], rgb[1], rgb[2]));
                }
                function makeStroke(rgb, widthPt) {
                    if (!rgb) return Api.CreateStroke(0, Api.CreateNoFill());
                    return Api.CreateStroke(Math.round((widthPt || 1) * 12700), makeFill(rgb));
                }
                function addBox(slide, shapeType, x, y, w, h, fillRgb, borderRgb) {
                    var fill = fillRgb ? makeFill(fillRgb) : Api.CreateNoFill();
                    var stroke = borderRgb ? makeStroke(borderRgb, 1) : Api.CreateStroke(0, Api.CreateNoFill());
                    var sh = Api.CreateShape(shapeType || 'rect', w, h, fill, stroke);
                    sh.SetPosition(x, y);
                    slide.AddObject(sh);
                    return sh;
                }
                function setText(shape, lines, opts) {
                    var content = shape.GetDocContent();
                    if (!content) return;
                    content.RemoveAllElements();
                    var arr = Array.isArray(lines) ? lines : [lines];
                    for (var k = 0; k < arr.length; k++) {
                        var par = Api.CreateParagraph();
                        if (opts.align && par.SetJc) par.SetJc(opts.align);
                        if (opts.spaceAfter && par.SetSpacingAfter) par.SetSpacingAfter(opts.spaceAfter);
                        var run = par.AddText(String(arr[k] || ''));
                        if (run && run.SetFontSize && opts.size) run.SetFontSize(opts.size);
                        if (run && run.SetBold && opts.bold) run.SetBold(true);
                        if (run && run.SetFill && opts.color) run.SetFill(makeFill(opts.color));
                        content.Push(par);
                    }
                }
                function addHeader(slide, title, subtitle, pageNum, totalPages) {
                    slide.SetBackground(makeFill(th.bg));
                    // Top accent bar
                    addBox(slide, 'rect', 0, 0, slideW, Math.round(slideH * 0.016), th.accent, null);
                    var titleBox = addBox(slide, 'rect', Math.round(slideW * 0.06), Math.round(slideH * 0.055), Math.round(slideW * 0.88), Math.round(slideH * 0.11), null, null);
                    setText(titleBox, title, {size: 52, bold: true, color: th.title, align: 'left'});
                    if (subtitle) {
                        var subBox = addBox(slide, 'rect', Math.round(slideW * 0.06), Math.round(slideH * 0.145), Math.round(slideW * 0.88), Math.round(slideH * 0.055), null, null);
                        setText(subBox, subtitle, {size: 26, color: th.muted, align: 'left'});
                    }
                    // Subtle page number in bottom right
                    var pgBox = addBox(slide, 'rect', Math.round(slideW * 0.84), Math.round(slideH * 0.92), Math.round(slideW * 0.10), Math.round(slideH * 0.05), null, null);
                    setText(pgBox, pageNum + ' / ' + totalPages, {size: 20, color: th.muted, align: 'right'});
                }

                var total = p.slides.length;
                for (var idx = 0; idx < total; idx++) {
                    var spec = p.slides[idx];
                    var slide = Api.CreateSlide();
                    pres.AddSlide(slide);
                    if (slide.RemoveAllObjects) {
                        slide.RemoveAllObjects();
                    }

                    if (spec.layout === 'cover' || spec.layout === 'summary') {
                        var stop1 = Api.CreateGradientStop(Api.CreateRGBColor(th.coverBg1[0], th.coverBg1[1], th.coverBg1[2]), 0);
                        var stop2 = Api.CreateGradientStop(Api.CreateRGBColor(th.coverBg2[0], th.coverBg2[1], th.coverBg2[2]), 100000);
                        slide.SetBackground(Api.CreateLinearGradientFill([stop1, stop2], 5400000));
                        // Left accent stripe
                        addBox(slide, 'rect', Math.round(slideW * 0.08), Math.round(slideH * 0.28), Math.round(slideW * 0.012), Math.round(slideH * 0.36), th.accent, null);
                        var cTitle = addBox(slide, 'rect', Math.round(slideW * 0.12), Math.round(slideH * 0.27), Math.round(slideW * 0.78), Math.round(slideH * 0.22), null, null);
                        setText(cTitle, spec.title || (spec.layout === 'cover' ? '演示文稿' : '总结与展望'), {size: 76, bold: true, color: th.onCover, align: 'left'});
                        if (spec.subtitle) {
                            var cSub = addBox(slide, 'rect', Math.round(slideW * 0.12), Math.round(slideH * 0.50), Math.round(slideW * 0.76), Math.round(slideH * 0.14), null, null);
                            setText(cSub, spec.subtitle, {size: 34, color: th.onCoverMuted, align: 'left'});
                        }
                        if (spec.bullets.length > 0) {
                            var cBullets = addBox(slide, 'rect', Math.round(slideW * 0.12), Math.round(slideH * 0.65), Math.round(slideW * 0.76), Math.round(slideH * 0.22), null, null);
                            setText(cBullets, spec.bullets.map(function (b) { return '•  ' + b; }), {size: 28, color: th.onCoverMuted, align: 'left', spaceAfter: 140});
                        } else if (spec.footer) {
                            var cFoot = addBox(slide, 'rect', Math.round(slideW * 0.12), Math.round(slideH * 0.78), Math.round(slideW * 0.76), Math.round(slideH * 0.08), null, null);
                            setText(cFoot, spec.footer, {size: 24, color: th.onCoverMuted, align: 'left'});
                        }
                        continue;
                    }

                    addHeader(slide, spec.title, spec.subtitle, idx + 1, total);

                    if (spec.layout === 'toc') {
                        var tocItems = spec.bullets.slice(0, 6);
                        var rowH = Math.round(slideH * 0.105);
                        var startY = Math.round(slideH * 0.24);
                        for (var ti = 0; ti < tocItems.length; ti++) {
                            var ry = startY + ti * Math.round(rowH * 1.12);
                            var badge = addBox(slide, 'roundRect', Math.round(slideW * 0.08), ry, Math.round(slideW * 0.055), Math.round(rowH * 0.78), th.accent, null);
                            setText(badge, '0' + (ti + 1), {size: 28, bold: true, color: [255, 255, 255], align: 'center'});
                            var itemBox = addBox(slide, 'roundRect', Math.round(slideW * 0.155), ry, Math.round(slideW * 0.76), Math.round(rowH * 0.78), th.cardBg, th.cardBorder);
                            setText(itemBox, tocItems[ti], {size: 30, bold: true, color: th.title, align: 'left'});
                        }
                    } else if (spec.layout === 'two_column') {
                        var colW = Math.round(slideW * 0.42);
                        var colH = Math.round(slideH * 0.64);
                        var colY = Math.round(slideH * 0.23);
                        var leftCard = addBox(slide, 'roundRect', Math.round(slideW * 0.06), colY, colW, colH, th.cardBg, th.cardBorder);
                        var leftLines = [];
                        if (spec.left_title) leftLines.push(spec.left_title);
                        for (var li = 0; li < spec.left_bullets.length; li++) leftLines.push('•  ' + spec.left_bullets[li]);
                        setText(leftCard, leftLines, {size: 28, color: th.body, align: 'left', spaceAfter: 180});

                        var rightCard = addBox(slide, 'roundRect', Math.round(slideW * 0.52), colY, colW, colH, th.cardBg, th.cardBorder);
                        var rightLines = [];
                        if (spec.right_title) rightLines.push(spec.right_title);
                        for (var ri = 0; ri < spec.right_bullets.length; ri++) rightLines.push('•  ' + spec.right_bullets[ri]);
                        setText(rightCard, rightLines, {size: 28, color: th.body, align: 'left', spaceAfter: 180});
                    } else if (spec.layout === 'metrics' && spec.metrics.length > 0) {
                        var cnt = spec.metrics.length;
                        var gap = Math.round(slideW * 0.03);
                        var totalW = Math.round(slideW * 0.88);
                        var cardW = Math.round((totalW - gap * (cnt - 1)) / cnt);
                        var cardH = Math.round(slideH * 0.44);
                        var cardY = Math.round(slideH * 0.25);
                        var baseX = Math.round(slideW * 0.06);
                        for (var mi = 0; mi < cnt; mi++) {
                            var m = spec.metrics[mi];
                            var mx = baseX + mi * (cardW + gap);
                            addBox(slide, 'roundRect', mx, cardY, cardW, cardH, th.cardBg, th.cardBorder);
                            addBox(slide, 'rect', mx, cardY, cardW, Math.round(slideH * 0.014), th.accent, null);
                            var vBox = addBox(slide, 'rect', mx + Math.round(cardW * 0.08), cardY + Math.round(cardH * 0.14), Math.round(cardW * 0.84), Math.round(cardH * 0.34), null, null);
                            setText(vBox, m.value, {size: 56, bold: true, color: th.accent, align: 'center'});
                            var lBox = addBox(slide, 'rect', mx + Math.round(cardW * 0.08), cardY + Math.round(cardH * 0.52), Math.round(cardW * 0.84), Math.round(cardH * 0.18), null, null);
                            setText(lBox, m.label, {size: 28, bold: true, color: th.title, align: 'center'});
                            if (m.note) {
                                var nBox = addBox(slide, 'rect', mx + Math.round(cardW * 0.08), cardY + Math.round(cardH * 0.72), Math.round(cardW * 0.84), Math.round(cardH * 0.20), null, null);
                                setText(nBox, m.note, {size: 22, color: th.muted, align: 'center'});
                            }
                        }
                        if (spec.bullets.length > 0) {
                            var mFoot = addBox(slide, 'roundRect', Math.round(slideW * 0.06), Math.round(slideH * 0.73), Math.round(slideW * 0.88), Math.round(slideH * 0.16), th.accentSoft, null);
                            setText(mFoot, spec.bullets.map(function (b) { return '•  ' + b; }), {size: 24, color: th.body, align: 'left', spaceAfter: 80});
                        }
                    } else {
                        // bullets default layout
                        var bodyCard = addBox(slide, 'roundRect', Math.round(slideW * 0.06), Math.round(slideH * 0.23), Math.round(slideW * 0.88), Math.round(slideH * 0.65), th.cardBg, th.cardBorder);
                        var bLines = spec.bullets.length > 0
                            ? spec.bullets.map(function (b) { return '•  ' + b; })
                            : [spec.subtitle || ''];
                        setText(bodyCard, bLines, {size: 30, color: th.body, align: 'left', spaceAfter: 200});
                    }
                }

                if (p.replaceExisting && initialCount > 0) {
                    for (var del = initialCount - 1; del >= 0; del--) {
                        var oldSlide = pres.GetSlideByIndex(del);
                        if (oldSlide && oldSlide.Delete) {
                            oldSlide.Delete();
                        }
                    }
                }
                return {
                    applied: true,
                    theme: p.theme,
                    slides_created: total,
                    total_slides: pres.GetSlidesCount ? pres.GetSlidesCount() : total,
                };
            });
        });
    }

    function buildMacroBody(code) {
        var trimmed = code.trim().replace(/;+\s*$/, '');
        // Case 1: explicit return statement
        if (/\breturn\b/.test(trimmed)) {
            new Function(trimmed); // syntax check only (never executed in plugin iframe)
            return trimmed;
        }
        // Case 2: single expression (e.g. "1 + 2" or "Api.GetActiveSheet().GetName()")
        try {
            var exprBody = 'return (' + trimmed + ');';
            new Function(exprBody);
            return exprBody;
        } catch (_e) {
            // ignore
        }
        // Case 3: multi-statement script — try turning the final statement into a return expression
        var lastSemi = trimmed.lastIndexOf(';');
        if (lastSemi !== -1) {
            var head = trimmed.slice(0, lastSemi + 1);
            var tail = trimmed.slice(lastSemi + 1).trim();
            if (tail) {
                try {
                    var withReturn = head + '\nreturn (' + tail + ');';
                    new Function(withReturn);
                    return withReturn;
                } catch (_e2) {
                    // fall through to raw statements
                }
            }
        }
        new Function(trimmed); // syntax check only
        return trimmed;
    }

    async function cmdOfficeMacro(params) {
        var code = typeof params.code === 'string' ? params.code.trim() : '';
        if (!code) {
            throw new Error('office_macro requires non-empty JavaScript code using OnlyOffice Api');
        }
        if (code.length > 12000) {
            throw new Error('office_macro code exceeds 12000 characters limit');
        }
        var body;
        try {
            body = buildMacroBody(code);
        } catch (syntaxErr) {
            throw new Error('SyntaxError in office_macro code: ' + (syntaxErr && syntaxErr.message ? syntaxErr.message : String(syntaxErr)));
        }
        var type = editorType();
        var sandboxFn = new Function(
            'try {\n'
            + '  var __val = (function() {\n' + body + '\n  })();\n'
            + '  var safeVal = null;\n'
            + '  if (__val !== undefined && __val !== null) {\n'
            + '    try { safeVal = JSON.parse(JSON.stringify(__val)); } catch (_e) { safeVal = String(__val); }\n'
            + '  }\n'
            + '  return {applied: true, value: safeVal};\n'
            + '} catch (e) {\n'
            + '  return {error: (e && e.name ? e.name + ": " : "") + (e && e.message ? e.message : String(e))};\n'
            + '}'
        );
        return await withGroupAction('AI Office Macro', function () {
            return callCommand(sandboxFn);
        }).then(function (res) {
            if (res && !res.error) {
                res.editor_type = type;
            }
            return res;
        });
    }

    async function executeRpc(cmd, params) {
        var safeParams = params && typeof params === 'object' ? params : {};
        switch (cmd) {
            case 'get_state':
                return await readFullState();
            case 'replace_selection':
                return await cmdReplaceSelection(safeParams);
            case 'insert_text':
                return await cmdInsertText(safeParams);
            case 'style_selection':
                return await cmdStyleSelection(safeParams);
            case 'add_comment':
                return await cmdAddComment(safeParams);
            case 'excel_set_cells':
                return await cmdExcelSetCells(safeParams);
            case 'excel_format_table':
                return await cmdExcelFormatTable(safeParams);
            case 'excel_add_chart':
                return await cmdExcelAddChart(safeParams);
            case 'excel_conditional_format':
                return await cmdExcelConditionalFormat(safeParams);
            case 'excel_filter_sort':
                return await cmdExcelFilterSort(safeParams);
            case 'excel_pivot_table':
                return await cmdExcelPivotTable(safeParams);
            case 'word_insert_table':
                return await cmdWordInsertTable(safeParams);
            case 'word_paragraph_style':
                return await cmdWordParagraphStyle(safeParams);
            case 'word_insert_page':
                return await cmdWordInsertPage(safeParams);
            case 'word_insert_image':
                return await cmdWordInsertImage(safeParams);
            case 'word_insert_form':
                return await cmdWordInsertForm(safeParams);
            case 'ppt_add_slide':
                return await cmdPptAddSlide(safeParams);
            case 'ppt_update_slide':
                return await cmdPptUpdateSlide(safeParams);
            case 'ppt_add_table':
                return await cmdPptAddTable(safeParams);
            case 'ppt_add_chart':
                return await cmdPptAddChart(safeParams);
            case 'ppt_manage_slide':
                return await cmdPptManageSlide(safeParams);
            case 'ppt_insert_image':
                return await cmdPptInsertImage(safeParams);
            case 'ppt_generate_deck':
                return await cmdPptGenerateDeck(safeParams);
            case 'office_macro':
                return await cmdOfficeMacro(safeParams);
            default:
                throw new Error('Unknown office bridge command: ' + cmd);
        }
    }

    // ------------------------------------------------------------------
    // OnlyOffice right-click context menu ("DooTask AI")
    // ------------------------------------------------------------------

    function isZhLocale() {
        var lang = (window.Asc && window.Asc.plugin && window.Asc.plugin.info && window.Asc.plugin.info.lang) || '';
        return /^zh/i.test(String(lang));
    }

    function registerContextMenu() {
        if (contextMenuRegistered) {
            return;
        }
        if (!window.Asc || !window.Asc.ButtonContextMenu || !window.Asc.Buttons || typeof window.Asc.Buttons.registerContextMenu !== 'function') {
            return;
        }
        var type = editorType();
        if (type !== 'word' && type !== 'cell' && type !== 'slide') {
            return;
        }
        contextMenuRegistered = true;
        var zh = isZhLocale();

        var root = new window.Asc.ButtonContextMenu();
        root.text = 'AI';
        root.icons = 'icons/%theme-type%(light|dark)/ai%scale%(default|*).%extension%(png|svg)';
        root.editors = [type];
        root.addCheckers('All');

        function addActionItem(cfg) {
            var btn = new window.Asc.ButtonContextMenu(root);
            btn.text = zh ? cfg.zh : cfg.en;
            btn.editors = [type];
            if (cfg.separator) {
                btn.separator = true;
            }
            if (cfg.lockInViewMode) {
                btn.lockInViewMode = true;
            }
            btn.addCheckers('All');
            btn.attachOnClick(async function () {
                var sel = null;
                try {
                    sel = await readSelectionOnly();
                } catch (_e) {
                    // ignore
                }
                if (sel) {
                    lastSelectionKey = JSON.stringify(sel);
                }
                postToHost({
                    action: 'context_menu',
                    menuAction: cfg.id,
                    editorType: type,
                    prompt: zh ? cfg.promptZh : cfg.promptEn,
                    autoSend: cfg.autoSend === true,
                    selection: sel,
                });
            });
        }

        if (type === 'word') {
            addActionItem({
                id: 'ask',
                zh: '用 AI 处理选区…',
                en: 'Ask AI about selection…',
                promptZh: '',
                promptEn: '',
                autoSend: false,
            });
            addActionItem({
                id: 'word_polish',
                zh: '润色改写（修订模式）',
                en: 'Rewrite selection (Track Changes)',
                promptZh: '请直接在这个打开的 Word 文档中，用修订模式（review=true）把当前选中的内容润色改写得更专业、清晰流畅。',
                promptEn: 'Please rewrite the selected text in this open Word document using Track Changes (review=true) to make it clearer and more professional.',
                lockInViewMode: true,
                autoSend: true,
                separator: true,
            });
            addActionItem({
                id: 'word_shorten',
                zh: '精简提炼选区',
                en: 'Shorten selection',
                promptZh: '请直接在这个打开的 Word 文档中，用修订模式把当前选中的内容精简提炼，保留关键信息并去掉冗余表述。',
                promptEn: 'Please shorten the selected text in this open Word document using Track Changes while keeping all key points.',
                lockInViewMode: true,
                autoSend: true,
            });
            addActionItem({
                id: 'word_beautify',
                zh: '美化当前排版与样式',
                en: 'Beautify formatting',
                promptZh: '请直接在这个打开的 Word 文档中，用原地样式工具美化当前选区/段落的重点样式与段落排版。',
                promptEn: 'Please beautify the formatting and typography of the selected text/paragraph directly in this open Word document.',
                lockInViewMode: true,
                autoSend: true,
            });
            addActionItem({
                id: 'word_comment',
                zh: '添加 AI 审阅批注',
                en: 'Add AI review comment',
                promptZh: '请审阅当前 Word 选区/段落的内容，直接通过 add_comment 在文档原地添加一条有建设性的审阅批注。',
                promptEn: 'Please review the selected text/paragraph and add a constructive review comment directly in this open Word document.',
                lockInViewMode: true,
                autoSend: true,
            });
            addActionItem({
                id: 'word_translate',
                zh: '翻译选区（中英互译）',
                en: 'Translate selection (ZH/EN)',
                promptZh: '请把当前选中的内容做中英互译（中文译成地道英文，英文译成自然简体中文），并给出清晰译文。',
                promptEn: 'Please translate the selected text between Chinese and English accurately and naturally.',
                autoSend: true,
                separator: true,
            });
        } else if (type === 'cell') {
            addActionItem({
                id: 'ask',
                zh: '用 AI 处理选区…',
                en: 'Ask AI about selection…',
                promptZh: '',
                promptEn: '',
                autoSend: false,
            });
            addActionItem({
                id: 'excel_format',
                zh: '一键美化当前表格',
                en: 'Beautify table',
                promptZh: '请不要关闭当前 Excel，直接用 excel_format_table 对当前表格做蓝色主题美化（表头配色、斑马纹、边框、自动列宽）。',
                promptEn: 'Please beautify the current table directly in this open Excel spreadsheet using excel_format_table (blue theme, borders, zebra rows, auto-fit).',
                lockInViewMode: true,
                autoSend: true,
                separator: true,
            });
            addActionItem({
                id: 'excel_chart',
                zh: '基于数据插入对比图表',
                en: 'Insert comparison chart',
                promptZh: '请不要关闭当前 Excel，直接用 excel_add_chart 基于当前选区或数据表插入一个最合适的原生图表并加上清晰的标题。',
                promptEn: 'Please insert an appropriate native chart for the selected/used table data directly in this open Excel spreadsheet using excel_add_chart.',
                lockInViewMode: true,
                autoSend: true,
            });
            addActionItem({
                id: 'excel_analyze',
                zh: '分析当前表格数据',
                en: 'Analyze table data',
                promptZh: '请读取并分析当前 Excel 选区与活动工作表数据，提炼核心结论、趋势变化和异常点。',
                promptEn: 'Please analyze the current Excel selection and active sheet data, summarizing key findings, trends, and anomalies.',
                autoSend: true,
            });
            addActionItem({
                id: 'excel_pivot',
                zh: '生成数据透视表',
                en: 'Create pivot table',
                promptZh: '请不要关闭当前 Excel，直接用 excel_pivot_table 基于当前数据表在新工作表生成一个原生数据透视表做汇总分析。',
                promptEn: 'Please create a native pivot table on a new worksheet from the current table data using excel_pivot_table.',
                lockInViewMode: true,
                autoSend: true,
                separator: true,
            });
            addActionItem({
                id: 'excel_cf',
                zh: '高亮异常值与三色色阶',
                en: 'Highlight anomalies & color scale',
                promptZh: '请不要关闭当前 Excel，直接用 excel_conditional_format 对当前选区或数值列应用三色色阶条件格式，并指出明显异常值。',
                promptEn: 'Please apply a 3-color scale conditional format to the selected or numeric cells using excel_conditional_format and point out notable outliers.',
                lockInViewMode: true,
                autoSend: true,
            });
        } else if (type === 'slide') {
            addActionItem({
                id: 'ask',
                zh: '用 AI 处理当前页…',
                en: 'Ask AI about this slide…',
                promptZh: '',
                promptEn: '',
                autoSend: false,
            });
            addActionItem({
                id: 'ppt_polish',
                zh: '优化当前页文案',
                en: 'Polish current slide text',
                promptZh: '请查看当前 PPT 这一页的内容，直接用 ppt_update_slide 把文案优化得更精炼有力、适合演示汇报。',
                promptEn: 'Please review the current slide and polish its copy directly using ppt_update_slide to make it concise and impactful.',
                lockInViewMode: true,
                autoSend: true,
                separator: true,
            });
            addActionItem({
                id: 'ppt_next',
                zh: '基于当前页续写下一页',
                en: 'Add follow-up slide',
                promptZh: '请结合当前 PPT 这一页的主题与上下文，直接用 ppt_add_slide 顺畅续写下一页幻灯片（含标题与 3 条精炼要点）。',
                promptEn: 'Based on the current slide, please add a logical follow-up slide directly using ppt_add_slide with a clear title and 3 concise bullets.',
                lockInViewMode: true,
                autoSend: true,
            });
            addActionItem({
                id: 'ppt_beautify',
                zh: '美化当前页背景',
                en: 'Beautify slide background',
                promptZh: '请直接用 ppt_manage_slide 给当前幻灯片应用清爽专业的渐变背景配色，提升视觉层次感。',
                promptEn: 'Please apply a clean, professional gradient background to the current slide using ppt_manage_slide.',
                lockInViewMode: true,
                autoSend: true,
            });
        }

        try {
            window.Asc.Buttons.registerContextMenu();
        } catch (_e) {
            // ignore on older OnlyOffice builds without context menu API
        }

        promoteAiContextMenuToTop(zh ? (type === 'slide' ? '用 AI 处理当前页…' : '用 AI 处理选区…') : (type === 'slide' ? 'Ask AI about this slide…' : 'Ask AI about selection…'));
    }

    var menuObserver = null;

    function promoteAiContextMenuToTop(markerText) {
        if (menuObserver) {
            return;
        }
        try {
            var parentDoc = window.parent && window.parent.document;
            if (!parentDoc || !parentDoc.body) {
                return;
            }
            var moveIfNeeded = function () {
                var subs = parentDoc.querySelectorAll('ul.dropdown-menu > li.dropdown-submenu');
                for (var i = 0; i < subs.length; i++) {
                    var li = subs[i];
                    var labelEl = li.firstElementChild;
                    if (!labelEl || (labelEl.textContent || '').trim() !== 'AI') {
                        continue;
                    }
                    var nestedFirst = li.querySelector(':scope > ul.dropdown-menu > li > a');
                    if (!nestedFirst || (nestedFirst.textContent || '').trim() !== markerText) {
                        continue;
                    }
                    var ul = li.parentElement;
                    if (!ul || ul.firstElementChild === li) {
                        continue;
                    }
                    // If OnlyOffice inserted a separator right before our plugin item at the bottom, move/reuse it
                    var prev = li.previousElementSibling;
                    if (prev && prev.classList && prev.classList.contains('divider')) {
                        prev.remove();
                    }
                    // Remove stale divider if menu DOM was reused
                    var oldDiv = ul.querySelector(':scope > li[data-dootask-ai-divider="1"]');
                    if (oldDiv) {
                        oldDiv.remove();
                    }
                    ul.insertBefore(li, ul.firstChild);
                    var divider = parentDoc.createElement('li');
                    divider.className = 'divider';
                    divider.setAttribute('data-dootask-ai-divider', '1');
                    ul.insertBefore(divider, li.nextSibling);
                }
            };
            var rafId = 0;
            var scheduleMove = function () {
                if (rafId) {
                    return;
                }
                rafId = window.requestAnimationFrame(function () {
                    rafId = 0;
                    moveIfNeeded();
                });
            };
            menuObserver = new MutationObserver(scheduleMove);
            menuObserver.observe(parentDoc.body, {
                childList: true,
                subtree: true,
                attributes: true,
                attributeFilter: ['style', 'class'],
            });
            var origOnShow = window.Asc && window.Asc.plugin && window.Asc.plugin.event_onContextMenuShow;
            if (typeof origOnShow === 'function') {
                window.Asc.plugin.event_onContextMenuShow = function () {
                    var ret = origOnShow.apply(this, arguments);
                    setTimeout(moveIfNeeded, 0);
                    setTimeout(moveIfNeeded, 60);
                    return ret;
                };
            }
            window.addEventListener('beforeunload', function () {
                if (menuObserver) {
                    menuObserver.disconnect();
                    menuObserver = null;
                }
            });
        } catch (_e) {
            // Cross-origin parent iframe: keep default OnlyOffice plugin menu order
        }
    }

    // ------------------------------------------------------------------
    // Selection poller & host messaging
    // ------------------------------------------------------------------

    async function pollSelection(force) {
        if (!initialized || !bridgeToken || pollBusy || activeRpcCount > 0 || document.visibilityState === 'hidden') {
            return;
        }
        pollBusy = true;
        try {
            var sel = await readSelectionOnly();
            var key = sel ? JSON.stringify(sel) : '';
            if (force || key !== lastSelectionKey) {
                lastSelectionKey = key;
                postToHost({action: 'selection', selection: sel, forced: force === true});
            }
        } catch (_e) {
            // ignore transient selection errors during editor transitions
        } finally {
            pollBusy = false;
        }
    }

    function startPolling() {
        if (pollTimer) {
            clearInterval(pollTimer);
        }
        pollTimer = setInterval(function () {
            void pollSelection();
        }, SELECTION_POLL_MS);
    }

    function announceReady() {
        postToHost({
            action: 'ready',
            editorType: editorType(),
        });
    }

    window.addEventListener('message', function (event) {
        var data = event.data;
        if (!data || data.source !== SOURCE) {
            return;
        }
        if (data.action === 'init_ack' && typeof data.token === 'string' && data.token) {
            // Only accept init_ack from our hostWindow
            if (hostWindow && event.source !== hostWindow) {
                return;
            }
            hostWindow = event.source || hostWindow;
            hostOrigin = event.origin && event.origin !== 'null' ? event.origin : detectSameOriginHost();
            bridgeToken = data.token;
            if (readyRetryTimer) {
                clearInterval(readyRetryTimer);
                readyRetryTimer = null;
            }
            if (data.aiEnabled !== false) {
                registerContextMenu();
            }
            startPolling();
            void pollSelection();
            return;
        }

        // All operational messages require an authenticated handshake
        if (!bridgeToken || data.token !== bridgeToken) {
            return;
        }
        if (hostOrigin && event.origin !== hostOrigin) {
            return;
        }
        if (data.action === 'enable_context_menu') {
            registerContextMenu();
            return;
        }
        if (data.action === 'poll_selection') {
            void pollSelection(true);
            return;
        }
        if (data.action === 'rpc' && data.id && data.cmd) {
            activeRpcCount++;
            rpcQueue = rpcQueue.then(function () {
                return executeRpc(data.cmd, data.params);
            }).then(function (result) {
                if (result && result.__error) {
                    postToHost({action: 'rpc_result', id: data.id, ok: false, error: result.__error});
                    return;
                }
                if (result && result.error) {
                    postToHost({action: 'rpc_result', id: data.id, ok: false, error: String(result.error)});
                    return;
                }
                postToHost({action: 'rpc_result', id: data.id, ok: true, result: result});
                // Refresh selection badge after mutating commands
                if (data.cmd !== 'get_state') {
                    setTimeout(function () { void pollSelection(); }, 50);
                }
            }).catch(function (err) {
                postToHost({
                    action: 'rpc_result',
                    id: data.id,
                    ok: false,
                    error: err && err.message ? err.message : String(err),
                });
            }).finally(function () {
                activeRpcCount = Math.max(0, activeRpcCount - 1);
            });
        }
    });

    window.Asc.plugin.init = function () {
        initialized = true;
        hostWindow = resolveHostWindow();
        hostOrigin = detectSameOriginHost();
        announceReady();
        // Retry ready briefly in case host listener finishes mounting slightly later
        readyAttempts = 0;
        if (readyRetryTimer) {
            clearInterval(readyRetryTimer);
        }
        readyRetryTimer = setInterval(function () {
            if (bridgeToken || ++readyAttempts > 15) {
                clearInterval(readyRetryTimer);
                readyRetryTimer = null;
                return;
            }
            announceReady();
        }, 400);
    };

    window.Asc.plugin.button = function () {
        this.executeCommand('close', '');
    };
})(window);

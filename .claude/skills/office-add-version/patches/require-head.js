
;(function(window) {
    try {
        window.localStorage.removeItem('ui-theme-id')
    } catch (e) {}
    //
    if (window.parent) {
        window._toolbarClick = function(el, action) {
            window.parent.postMessage({
                source: 'onlyoffice',
                action: action,
                rect: el.getBoundingClientRect()
            }, "*");
        };
        window._toolbarInter = setInterval(function() {
            if (typeof $ === "function") {
                var toolbar = $("#toolbar");
                if (toolbar.find(".hedset").length > 0) {
                    clearInterval(window._toolbarInter);
                    window.parent.postMessage({
                        source: 'onlyoffice',
                        action: 'ready',
                    }, "*");
                }
            }
        }, 1000);
        window.addEventListener('message', function(event) {
            if (event.data === "createMenu") {
                var toolbar = $("#toolbar");
                if (toolbar.find(".hedset").length > 0 && toolbar.find("#doo-hedset").length === 0) {
                    var linkSvg = '<svg xmlns="http://www.w3.org/2000/svg" class="ionicon" viewBox="0 0 512 512" style="opacity:0.8;width:17px;vertical-align:middle;color:var(--text-toolbar-header)"><path d="M208 352h-64a96 96 0 010-192h64M304 160h64a96 96 0 010 192h-64M163.29 256h187.42" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="36"></path></svg>';
                    var historySvg = '<svg xmlns="http://www.w3.org/2000/svg" class="ionicon" viewBox="0 0 512 512" style="opacity:0.8;width:17px;vertical-align:middle;color:var(--text-toolbar-header)"><path d="M112.91 128A191.85 191.85 0 0064 254c-1.18 106.35 85.65 193.8 192 194 106.2.2 192-85.83 192-192 0-104.54-83.55-189.61-187.5-192a4.36 4.36 0 00-4.5 4.37V152" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="32"/><path d="M233.38 278.63l-79-113a8.13 8.13 0 0111.32-11.32l113 79a32.5 32.5 0 01-37.25 53.26 33.21 33.21 0 01-8.07-7.94z" fill="currentColor"/></svg>';
                    toolbar.find(".hedset").last().before('<div id="doo-hedset" class="hedset">' +
                        '<div class="btn-slot"><button onclick="_toolbarClick(this, \'link\')" type="button" class="btn btn-header">' + linkSvg + '</button></div>' +
                        '<div class="btn-slot"><button onclick="_toolbarClick(this, \'history\')" type="button" class="btn btn-header">' + historySvg + '</button></div>' +
                        '</div>')
                }
            }
            if (event.data === "disableDownload") {
                document.body.classList.add("disable-download");
                window._disableDownload = setInterval(function() {
                    var downloadBtn = document.getElementById("slot-hbtn-download")
                    if(downloadBtn) {
                        clearInterval(window._disableDownload);
                        document.getElementById("slot-hbtn-download")?.remove()
                        document.getElementById("fm-btn-download")?.remove()
                    }
                }, 1000);
            }
        });
        // Keep DooTask AI context menu item pinned to the top of OnlyOffice right-click menus
        var aiMarkers = ['用 AI 处理选区…', '用 AI 处理当前页…', 'Ask AI about selection…', 'Ask AI about this slide…'];
        var promoteAiMenu = function() {
            var subs = document.querySelectorAll('ul.dropdown-menu > li.dropdown-submenu');
            for (var i = 0; i < subs.length; i++) {
                var li = subs[i];
                var label = li.firstElementChild;
                if (!label || (label.textContent || '').trim() !== 'AI') continue;
                var firstSub = li.querySelector(':scope > ul.dropdown-menu > li > a');
                if (!firstSub || aiMarkers.indexOf((firstSub.textContent || '').trim()) === -1) continue;
                var ul = li.parentElement;
                if (!ul || ul.firstElementChild === li) continue;
                var prev = li.previousElementSibling;
                if (prev && prev.classList && prev.classList.contains('divider')) prev.remove();
                var oldDiv = ul.querySelector(':scope > li[data-dootask-ai-divider="1"]');
                if (oldDiv) oldDiv.remove();
                ul.insertBefore(li, ul.firstChild);
                var divider = document.createElement('li');
                divider.className = 'divider';
                divider.setAttribute('data-dootask-ai-divider', '1');
                ul.insertBefore(divider, li.nextSibling);
            }
        };
        var startAiMenuObserver = function() {
            if (!document.body || typeof MutationObserver !== 'function') return;
            var raf = 0;
            new MutationObserver(function() {
                if (raf) return;
                raf = requestAnimationFrame(function() { raf = 0; promoteAiMenu(); });
            }).observe(document.body, {childList: true, subtree: true, attributes: true, attributeFilter: ['style', 'class']});
        };
        if (document.readyState === 'loading') {
            document.addEventListener('DOMContentLoaded', startAiMenuObserver);
        } else {
            startAiMenuObserver();
        }
        // Track canvas text/cell selection pointer gestures for DooTask's selection floating AI bar
        var selDown = null;
        var postSelClear = function() {
            window.parent.postMessage({source: 'onlyoffice', action: 'selectionPointerClear'}, '*');
        };
        var getSdkBounds = function() {
            var sdk = document.getElementById('editor_sdk');
            if (sdk) return sdk.getBoundingClientRect();
            return {left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight};
        };
        var isUiOverlay = function(target) {
            if (!target || typeof target.closest !== 'function') return false;
            return !!target.closest('.dropdown-menu, .modal, #toolbar, #left-menu, #right-menu, #statusbar, #file-menu-panel, #plugin-fab-container');
        };
        window.addEventListener('pointerdown', function(e) {
            selDown = null;
            if (e.button !== 0 || isUiOverlay(e.target)) {
                postSelClear();
                return;
            }
            var b = getSdkBounds();
            if (e.clientX < b.left || e.clientX > b.right || e.clientY < b.top || e.clientY > b.bottom) {
                postSelClear();
                return;
            }
            postSelClear();
            selDown = {x: e.clientX, y: e.clientY};
        }, true);
        window.addEventListener('pointerup', function(e) {
            if (!selDown || e.button !== 0) {
                selDown = null;
                return;
            }
            var start = selDown;
            selDown = null;
            var dist = Math.hypot(e.clientX - start.x, e.clientY - start.y);
            if (dist < 6 && (e.detail || 0) < 2) return;
            var b = getSdkBounds();
            window.parent.postMessage({
                source: 'onlyoffice',
                action: 'selectionPointer',
                rect: {
                    x: Math.round((start.x + e.clientX) / 2),
                    topY: Math.round(Math.min(start.y, e.clientY)),
                    bottomY: Math.round(Math.max(start.y, e.clientY)),
                    bounds: {
                        left: Math.round(b.left),
                        top: Math.round(b.top),
                        right: Math.round(b.right),
                        bottom: Math.round(b.bottom),
                    }
                }
            }, '*');
        }, true);
        window.addEventListener('contextmenu', postSelClear, true);
        window.addEventListener('wheel', postSelClear, {capture: true, passive: true});
        window.addEventListener('keydown', function(e) {
            if (e.key === 'Shift' || e.key === 'Control' || e.key === 'Alt' || e.key === 'Meta') return;
            postSelClear();
        }, true);
    }
})(window);


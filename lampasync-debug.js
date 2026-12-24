(function () {
    'use strict';

    var PLUGIN_KEY = 'lampasync_debug_loaded';
    var STORAGE_KEY = 'lampasync_debug_log_v1';
    var MAX_EVENTS = 250;
    var events = [];
    var panel = null;
    var panelBody = null;
    var activePlayerData = null;
    var lastTimeLog = 0;
    var timeUpdateCount = 0;
    var playerVideoHandlers = [];
    var playerHandlers = [];
    var appHandler = null;

    if (window[PLUGIN_KEY]) return;
    window[PLUGIN_KEY] = true;

    function now() {
        return new Date().toISOString();
    }

    function safeUrl(value) {
        if (typeof value !== 'string') return value;
        try {
            var a = document.createElement('a');
            a.href = value;
            return a.protocol + '//' + a.host + a.pathname + (a.search ? '?[query hidden]' : '');
        } catch (e) {
            return '[url hidden]';
        }
    }

    function clean(value, depth) {
        var out, key, i;
        depth = depth || 0;
        if (depth > 4) return '[depth limit]';
        if (value === null || typeof value === 'undefined') return value;
        if (typeof value === 'string') {
            if (/^https?:\/\//i.test(value)) return safeUrl(value);
            return value.length > 500 ? value.slice(0, 500) + '…' : value;
        }
        if (typeof value === 'number' || typeof value === 'boolean') return value;
        if (typeof value === 'function') return '[function]';
        if (Object.prototype.toString.call(value) === '[object Array]') {
            out = [];
            for (i = 0; i < Math.min(value.length, 30); i++) out.push(clean(value[i], depth + 1));
            if (value.length > 30) out.push('[… ' + (value.length - 30) + ' more]');
            return out;
        }
        out = {};
        for (key in value) {
            if (!Object.prototype.hasOwnProperty.call(value, key)) continue;
            if (/token|authorization|cookie|password|secret|api.?key/i.test(key)) {
                out[key] = '[redacted]';
            } else if (/url|src|file|link/i.test(key) && typeof value[key] === 'string') {
                out[key] = safeUrl(value[key]);
            } else {
                try { out[key] = clean(value[key], depth + 1); }
                catch (e) { out[key] = '[unavailable]'; }
            }
        }
        return out;
    }

    function persist() {
        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(events));
        } catch (e) {}
    }

    function render() {
        if (!panelBody) return;
        var lines = [];
        var start = Math.max(0, events.length - 18);
        for (var i = start; i < events.length; i++) {
            var item = events[i];
            lines.push(item.time.slice(11, 19) + '  ' + item.name +
                (item.data ? '\n' + JSON.stringify(item.data) : ''));
        }
        panelBody.textContent = lines.join('\n\n') || 'Ожидание событий…';
        panelBody.scrollTop = panelBody.scrollHeight;
    }

    function log(name, data) {
        var item = {
            time: now(),
            name: name,
            data: typeof data === 'undefined' ? null : clean(data)
        };
        events.push(item);
        if (events.length > MAX_EVENTS) events.shift();
        persist();
        render();
        try { console.log('[LampaSync Debug]', item); } catch (e) {}
    }

    function makePanel() {
        if (panel || !document.body) return;
        panel = document.createElement('div');
        panel.id = 'lampasync-debug-panel';
        panel.style.cssText = 'position:fixed;z-index:2147483647;right:12px;bottom:12px;width: min(560px, calc(100vw - 24px));max-height:48vh;background:rgba(8,12,18,.96);color:#eaf2ff;border:2px solid #4b9cff;border-radius:8px;padding:10px;font:14px/1.35 monospace;box-sizing:border-box;';
        var header = document.createElement('div');
        header.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px;font:bold 14px sans-serif;';
        header.textContent = 'LampaSync Debug · 1.0.0';
        var controls = document.createElement('div');
        controls.style.cssText = 'display:flex;gap:6px;margin-bottom:8px;';
        function button(label, fn) {
            var b = document.createElement('button');
            b.textContent = label;
            b.style.cssText = 'font:13px sans-serif;padding:6px 10px;color:#111;background:#d9eaff;border:0;border-radius:4px;';
            b.onclick = fn;
            controls.appendChild(b);
        }
        button('Скопировать лог', function () {
            var value = JSON.stringify(events, null, 2);
            var area = document.createElement('textarea');
            area.value = value;
            area.style.cssText = 'position:fixed;left:-10000px;top:0;';
            document.body.appendChild(area);
            area.select();
            try {
                document.execCommand('copy');
                log('debug.copy', { result: 'copy command executed; verify clipboard on device' });
            } catch (e) {
                log('debug.copy_error', { message: String(e) });
            }
            document.body.removeChild(area);
        });
        button('Очистить', function () {
            events = [];
            persist();
            render();
        });
        button('Скрыть', function () {
            panel.style.display = 'none';
        });
        panelBody = document.createElement('pre');
        panelBody.style.cssText = 'white-space:pre-wrap;word-break:break-word;overflow:auto;max-height:calc(48vh - 92px);margin:0;font:11px/1.35 monospace;';
        panel.appendChild(header);
        panel.appendChild(controls);
        panel.appendChild(panelBody);
        document.body.appendChild(panel);
        render();
    }

    function showPanel() {
        makePanel();
        if (panel) panel.style.display = 'block';
    }

    function addPlayerVideoListener(type, fn) {
        if (!window.Lampa || !Lampa.PlayerVideo || !Lampa.PlayerVideo.listener) return;
        Lampa.PlayerVideo.listener.follow(type, fn);
        playerVideoHandlers.push({ type: type, fn: fn });
    }

    function removePlayerVideoListeners() {
        if (window.Lampa && Lampa.PlayerVideo && Lampa.PlayerVideo.listener) {
            for (var i = 0; i < playerVideoHandlers.length; i++) {
                Lampa.PlayerVideo.listener.remove(playerVideoHandlers[i].type, playerVideoHandlers[i].fn);
            }
        }
        playerVideoHandlers = [];
    }

    function onPlayerStart(data) {
        activePlayerData = data || {};
        timeUpdateCount = 0;
        lastTimeLog = 0;
        log('Player.start', {
            title: data && data.title,
            movie: data && data.movie,
            torrent_hash: data && data.torrent_hash,
            file_index: data && data.id,
            url: data && data.url,
            data_keys: data ? Object.keys(data) : []
        });
        removePlayerVideoListeners();

        addPlayerVideoListener('timeupdate', function (e) {
            timeUpdateCount++;
            var current = e && Number(e.current);
            var duration = e && Number(e.duration);
            var stamp = new Date().getTime();
            if (stamp - lastTimeLog >= 5000) {
                lastTimeLog = stamp;
                log('PlayerVideo.timeupdate', {
                    current: isFinite(current) ? current : null,
                    duration: isFinite(duration) ? duration : null,
                    count_since_start: timeUpdateCount
                });
            }
        });
        addPlayerVideoListener('pause', function (e) {
            log('PlayerVideo.pause', e || {});
        });
        addPlayerVideoListener('play', function (e) {
            log('PlayerVideo.play', e || {});
        });
        addPlayerVideoListener('rewind', function (e) {
            log('PlayerVideo.rewind', e || {});
        });
        addPlayerVideoListener('ended', function (e) {
            log('PlayerVideo.ended', e || {});
        });
        addPlayerVideoListener('error', function (e) {
            log('PlayerVideo.error', e || {});
        });
        addPlayerVideoListener('canplay', function (e) {
            log('PlayerVideo.canplay', e || {});
        });
    }

    function onPlayerDestroy(data) {
        log('Player.destroy', {
            event: data || {},
            player_data_present: !!activePlayerData,
            timeupdate_events: timeUpdateCount
        });
        removePlayerVideoListeners();
        activePlayerData = null;
    }

    function onPlayerExternal(data) {
        log('Player.external', {
            title: data && data.title,
            url: data && data.url,
            data: data
        });
    }

    function onPlayerCreate(data) {
        log('Player.create', data || {});
    }

    function onPlayerReady(data) {
        log('Player.ready', data || {});
        try {
            if (Lampa.Player && typeof Lampa.Player.playdata === 'function') {
                log('Player.playdata()', Lampa.Player.playdata());
            }
        } catch (e) {
            log('Player.playdata.error', { message: String(e) });
        }
    }

    function init() {
        if (!window.Lampa || !Lampa.Listener || !Lampa.Player || !Lampa.Player.listener) {
            log('init.error', { message: 'Lampa event API not available' });
            return;
        }

        makePanel();
        log('plugin.ready', {
            userAgent: navigator.userAgent,
            appready: window.appready,
            platform: Lampa.Platform || null,
            lampa_api: {
                Listener: !!Lampa.Listener,
                Player: !!Lampa.Player,
                PlayerVideo: !!Lampa.PlayerVideo,
                Storage: !!Lampa.Storage,
                playdata: !!(Lampa.Player && Lampa.Player.playdata)
            }
        });

        appHandler = function (e) {
            log('Lampa.Listener.app', e || {});
        };
        Lampa.Listener.follow('app', appHandler);

        var subscriptions = [
            ['start', onPlayerStart],
            ['create', onPlayerCreate],
            ['ready', onPlayerReady],
            ['destroy', onPlayerDestroy],
            ['external', onPlayerExternal]
        ];
        for (var i = 0; i < subscriptions.length; i++) {
            Lampa.Player.listener.follow(subscriptions[i][0], subscriptions[i][1]);
            playerHandlers.push({ type: subscriptions[i][0], fn: subscriptions[i][1] });
        }

        log('instructions', {
            test: 'Запустите видео, подождите 15 секунд, поставьте на паузу, перемотайте, затем выйдите из плеера.',
            privacy: 'URL query parameters and credential-like fields are redacted before logging.'
        });
    }

    function waitForApp() {
        if (window.appready && window.Lampa) {
            init();
        } else if (window.Lampa && Lampa.Listener) {
            Lampa.Listener.follow('app', function (e) {
                if (e && e.type === 'ready') init();
            });
        } else {
            setTimeout(waitForApp, 500);
        }
    }

    window.LampaSyncDebug = {
        exportLog: function () { return JSON.stringify(events, null, 2); },
        show: showPanel,
        clear: function () { events = []; persist(); render(); },
        version: '1.0.0'
    };

    try {
        var saved = localStorage.getItem(STORAGE_KEY);
        if (saved) {
            var parsed = JSON.parse(saved);
            if (Object.prototype.toString.call(parsed) === '[object Array]') events = parsed.slice(-MAX_EVENTS);
        }
    } catch (e) {}

    waitForApp();
}());
/* LampaSync Diagnostic v0.2.0 | ES5 | temporary read-only probe */
(function (global) {
    'use strict';

    var KEY = 'lampasync_diag_report_v040';
    var VERSION = '0.4.0';
    var SAFE_FIELDS = [
        'id', 'card', 'source', 'type', 'title', 'original_title', 'name', 'original_name',
        'season', 'episode', 'season_number', 'episode_number', 'tmdb_id', 'imdb_id',
        'kinopoisk_id', 'release_date', 'first_air_date', 'media_type', 'content_type'
    ];
    var NESTED_KEYS = ['card', 'movie', 'object', 'element', 'episode', 'item', 'meta', 'playlist'];
    var report = {
        version: VERSION,
        startedAt: new Date().toISOString(),
        environment: {},
        events: [],
        samples: [],
        timelineViewCalls: [],
        notes: [
            'Read-only diagnostic. No playback settings or progress are changed.',
            'Only whitelisted metadata values and object key names are collected.',
            'URLs, file paths, torrent hashes, tokens, cookies and stream data are not collected.'
        ]
    };
    var playerListener = null;
    var playerHandlers = [];
    var timer = null;
    var readyTimer = null;
    var active = false;
    var lastSampleKey = '';
    var lastSampleAt = 0;
    var panel = null;
    var panelText = null;
    var pill = null;
    var stopped = false;
    var originalTimelineView = null;
    var wrappedTimelineView = null;

    function typeOf(value) {
        if (value === null) return 'null';
        if (typeof value === 'undefined') return 'undefined';
        if (Object.prototype.toString.call(value) === '[object Array]') return 'array';
        return typeof value;
    }

    function safeGet(object, key) {
        try {
            if (object && Object.prototype.hasOwnProperty.call(object, key) && typeof object[key] !== 'undefined') return object[key];
        } catch (ignore) {}
        return null;
    }

    function safeValue(value) {
        if (value === null || typeof value === 'undefined') return null;
        if (typeof value === 'number' || typeof value === 'boolean') return value;
        if (typeof value === 'string') {
            if (/^(https?:|magnet:|file:|data:)/i.test(value) || /^[a-f0-9]{32,64}$/i.test(value)) return '[redacted]';
            return value.substring(0, 100);
        }
        return '[type:' + typeOf(value) + ']';
    }

    function ownKeys(object, limit) {
        var result = [];
        var keys;
        var i;
        try {
            if (!object || typeof object !== 'object') return result;
            keys = Object.keys(object);
            for (i = 0; i < keys.length && result.length < (limit || 60); i++) {
                if (!/(url|file|torrent|hash|token|cookie|secret|pass(word)?|auth|header|stream|path)/i.test(keys[i])) result.push(keys[i]);
            }
        } catch (ignore) {}
        return result;
    }

    function safeFields(object) {
        var result = {};
        var i;
        var value;
        for (i = 0; i < SAFE_FIELDS.length; i++) {
            value = safeGet(object, SAFE_FIELDS[i]);
            if (value !== null) result[SAFE_FIELDS[i]] = safeValue(value);
        }
        return result;
    }

    function nestedSummary(object) {
        var result = {};
        var i;
        var key;
        var value;
        for (i = 0; i < NESTED_KEYS.length; i++) {
            key = NESTED_KEYS[i];
            value = safeGet(object, key);
            if (value && typeof value === 'object') {
                if (Object.prototype.toString.call(value) === '[object Array]') {
                    result[key] = { type: 'array', length: value.length, firstItemKeys: value.length ? ownKeys(value[0], 40) : [] };
                } else {
                    result[key] = { type: 'object', keys: ownKeys(value, 50), fields: safeFields(value) };
                }
            } else if (value !== null) {
                result[key] = { type: typeOf(value), value: safeValue(value) };
            }
        }
        return result;
    }

    function pushLimited(array, item, limit) {
        array.push(item);
        while (array.length > limit) array.shift();
    }

    function saveReport() {
        var lampa = global.Lampa;
        try {
            if (lampa && lampa.Storage && typeof lampa.Storage.set === 'function') {
                lampa.Storage.set(KEY, report);
                return true;
            }
        } catch (ignoreStorage) {}
        try {
            if (global.localStorage) {
                global.localStorage.setItem(KEY, JSON.stringify(report));
                return true;
            }
        } catch (ignoreLocal) {}
        return false;
    }

    function notify(message) {
        try {
            if (global.Lampa && global.Lampa.Noty && typeof global.Lampa.Noty.show === 'function') {
                global.Lampa.Noty.show('[LampaSync DIAG] ' + message);
            }
        } catch (ignore) {}
    }

    function addEvent(name, detail) {
        pushLimited(report.events, { at: new Date().toISOString(), event: name, detail: detail || null }, 100);
        saveReport();
        refreshPanel();
    }

    function getPlayerData() {
        try {
            if (global.Lampa && global.Lampa.Player && typeof global.Lampa.Player.playdata === 'function') {
                return global.Lampa.Player.playdata();
            }
        } catch (ignore) {}
        return null;
    }

    function makeSample(data) {
        var timeline = safeGet(data, 'timeline');
        var card = safeGet(data, 'card');
        return {
            at: new Date().toISOString(),
            playdataType: typeOf(data),
            playdataKeys: ownKeys(data, 80),
            playdataFields: safeFields(data),
            nested: nestedSummary(data),
            cardType: typeOf(card),
            cardKeys: ownKeys(card, 80),
            cardFields: safeFields(card),
            timelineType: typeOf(timeline),
            timelineKeys: ownKeys(timeline, 40),
            timelineHash: safeValue(safeGet(timeline, 'hash')),
            time: safeValue(safeGet(timeline, 'time')),
            duration: safeValue(safeGet(timeline, 'duration')),
            percent: safeValue(safeGet(timeline, 'percent'))
        };
    }

    function summarizeTimelineObject(value) {
        return {
            type: typeOf(value),
            keys: ownKeys(value, 40),
            hash: safeValue(safeGet(value, 'hash')),
            card: safeValue(safeGet(value, 'card')),
            season: safeValue(safeGet(value, 'season')),
            episode: safeValue(safeGet(value, 'episode')),
            time: safeValue(safeGet(value, 'time')),
            duration: safeValue(safeGet(value, 'duration')),
            percent: safeValue(safeGet(value, 'percent'))
        };
    }

    /* Observe Timeline.view(hash, meta) calls without changing arguments or return values. */
    function hookTimelineView() {
        var timeline = global.Lampa && global.Lampa.Timeline;
        if (!timeline || typeof timeline.view !== 'function' || timeline.__lampasyncDiagHook) return false;
        originalTimelineView = timeline.view;
        wrappedTimelineView = function () {
            var args = arguments;
            var result = originalTimelineView.apply(this, args);
            var meta = args.length > 1 ? args[1] : null;
            pushLimited(report.timelineViewCalls, {
                at: new Date().toISOString(),
                hash: safeValue(args[0]),
                meta: safeFields(meta),
                metaKeys: ownKeys(meta, 40),
                result: summarizeTimelineObject(result)
            }, 80);
            saveReport();
            refreshPanel();
            return result;
        };
        timeline.view = wrappedTimelineView;
        timeline.__lampasyncDiagHook = true;
        return true;
    }

    function samplePlayer(force) {
        var data = getPlayerData();
        var sample;
        var key;
        var now = new Date().getTime();
        if (!data) return;
        active = true;
        sample = makeSample(data);
        key = [sample.timelineHash, sample.time, sample.duration, sample.percent, JSON.stringify(sample.playdataKeys), JSON.stringify(sample.playdataFields)].join('|');
        if (!force && key === lastSampleKey && now - lastSampleAt < 30000) return;
        if (!force && now - lastSampleAt < 8000) return;
        lastSampleKey = key;
        lastSampleAt = now;
        pushLimited(report.samples, sample, 60);
        saveReport();
        refreshPanel();
    }

    function subscribePlayerEvent(eventName) {
        var handler;
        if (!playerListener || typeof playerListener.follow !== 'function') return false;
        handler = (function (name) {
            return function (data) {
                if (name === 'start' || name === 'ready') {
                    active = true;
                    samplePlayer(true);
                }
                if (name === 'destroy' || name === 'external' || name === 'close') {
                    samplePlayer(true);
                    active = false;
                }
                addEvent(name, { payloadType: typeOf(data), payloadKeys: ownKeys(data, 30) });
            };
        })(eventName);
        try {
            playerListener.follow(eventName, handler);
            playerHandlers.push({ name: eventName, handler: handler });
            return true;
        } catch (ignore) { return false; }
    }

    function getApiInfo() {
        var lampa = global.Lampa || {};
        var player = lampa.Player || {};
        var timeline = lampa.Timeline || {};
        return {
            appready: !!global.appready,
            playerObject: !!lampa.Player,
            playerListenerFollow: !!(player.listener && typeof player.listener.follow === 'function'),
            playerPlaydata: typeof player.playdata,
            timelineView: typeof timeline.view,
            timelineUpdate: typeof timeline.update,
            timelineLink: typeof timeline.link,
            storageGet: typeof (lampa.Storage && lampa.Storage.get),
            storageSet: typeof (lampa.Storage && lampa.Storage.set),
            notyShow: typeof (lampa.Noty && lampa.Noty.show)
        };
    }

    function latestSample() { return report.samples.length ? report.samples[report.samples.length - 1] : null; }

    function buildPanelText() {
        var sample = latestSample();
        var lines = [];
        var events = report.events;
        var i;
        lines.push('LampaSync Diagnostic v' + VERSION);
        lines.push('Событий: ' + events.length + ' | Снимков: ' + report.samples.length);
        lines.push('Player.playdata: ' + report.environment.playerPlaydata + ' | listener: ' + report.environment.playerListenerFollow);
        lines.push('Timeline.view/update/link: ' + report.environment.timelineView + ' / ' + report.environment.timelineUpdate + ' / ' + report.environment.timelineLink);
        if (sample) {
            lines.push('');
            lines.push('Последний снимок: ' + sample.at);
            lines.push('Ключи playdata: ' + sample.playdataKeys.join(', '));
            lines.push('Безопасные поля playdata: ' + JSON.stringify(sample.playdataFields));
            lines.push('Тип card: ' + sample.cardType + ' | ключи: ' + sample.cardKeys.join(', '));
            lines.push('Поля card: ' + JSON.stringify(sample.cardFields));
            lines.push('Вложенные объекты: ' + JSON.stringify(sample.nested));
            lines.push('Timeline hash / позиция / длительность / %: ' + sample.timelineHash + ' / ' + sample.time + ' / ' + sample.duration + ' / ' + sample.percent);
            lines.push('Ключи timeline: ' + sample.timelineKeys.join(', '));
        } else lines.push('Пока нет данных воспроизведения. Запустите фильм или серию.');
        lines.push('');
        lines.push('Перехват Timeline.view: ' + report.timelineViewCalls.length + ' вызов(ов)');
        if (report.timelineViewCalls.length) {
            var call = report.timelineViewCalls[report.timelineViewCalls.length - 1];
            lines.push('Последний Timeline.view:');
            lines.push('hash: ' + call.hash);
            lines.push('meta keys: ' + call.metaKeys.join(', '));
            lines.push('meta: ' + JSON.stringify(call.meta));
            lines.push('result: ' + JSON.stringify(call.result));
        } else {
            lines.push('Вызовов пока нет. Откройте карточку сериала, список серий и запустите серию.');
        }
        lines.push('');
        lines.push('Последние события:');
        for (i = Math.max(0, events.length - 8); i < events.length; i++) lines.push(events[i].at.substring(11, 19) + ' — ' + events[i].event);
        lines.push('');
        lines.push('Полный JSON: window.LampaSyncDiag.getReportText()');
        return lines.join('\n');
    }

    function refreshPanel() { if (panelText) panelText.textContent = buildPanelText(); }

    function createPanel() {
        var doc = global.document;
        var wrap, head, close, pre;
        if (!doc || !doc.body || panel) return;
        wrap = doc.createElement('div');
        wrap.style.cssText = 'position:fixed;z-index:2147483646;right:10px;bottom:54px;width:360px;max-width:94vw;max-height:68vh;background:rgba(12,16,22,.97);color:#fff;border:1px solid #6b7785;border-radius:8px;padding:10px;box-sizing:border-box;font:12px/1.4 Arial,sans-serif;overflow:hidden;';
        head = doc.createElement('div');
        head.style.cssText = 'display:flex;justify-content:space-between;align-items:center;font-weight:bold;margin-bottom:6px;';
        head.appendChild(doc.createTextNode('LampaSync — диагностика v0.4'));
        close = doc.createElement('button');
        close.type = 'button';
        close.appendChild(doc.createTextNode('Скрыть'));
        close.style.cssText = 'font-size:12px;padding:5px 9px;color:#111;background:#ddd;border:0;border-radius:4px;';
        close.onclick = function () { wrap.style.display = 'none'; if (pill) pill.style.display = 'block'; };
        head.appendChild(close);
        pre = doc.createElement('pre');
        pre.style.cssText = 'white-space:pre-wrap;overflow:auto;max-height:58vh;margin:0;font:10px/1.35 monospace;';
        wrap.appendChild(head); wrap.appendChild(pre); doc.body.appendChild(wrap);
        panel = wrap; panelText = pre;
        pill = doc.createElement('button');
        pill.type = 'button'; pill.appendChild(doc.createTextNode('LS DIAG'));
        pill.style.cssText = 'position:fixed;z-index:2147483646;right:10px;bottom:10px;padding:8px 12px;background:#263746;color:#fff;border:1px solid #8da1b3;border-radius:5px;font:bold 12px Arial,sans-serif;';
        pill.onclick = function () { panel.style.display = 'block'; pill.style.display = 'none'; refreshPanel(); };
        doc.body.appendChild(pill); refreshPanel();
    }

    function start() {
        var player = (global.Lampa && global.Lampa.Player) || {};
        report.environment = getApiInfo();
        playerListener = player.listener || null;
        hookTimelineView();
        saveReport(); createPanel();
        notify('запущена. Откройте LS DIAG.');
        subscribePlayerEvent('start');
        subscribePlayerEvent('ready');
        subscribePlayerEvent('destroy');
        subscribePlayerEvent('external');
        subscribePlayerEvent('close');
        samplePlayer(true);
        timer = global.setInterval(function () {
            if (stopped) return;
            if (active) samplePlayer(false);
            else if (getPlayerData()) samplePlayer(true);
        }, 5000);
        addEvent('diagnostic.started', { api: report.environment });
    }

    function waitForReady() {
        var attempts = 0;
        readyTimer = global.setInterval(function () {
            attempts++;
            if (global.Lampa && global.Lampa.Player) {
                global.clearInterval(readyTimer); readyTimer = null; start();
            } else if (attempts >= 180) {
                global.clearInterval(readyTimer); readyTimer = null;
                report.environment = getApiInfo(); addEvent('diagnostic.timeout', { waitedSeconds: 90 });
                notify('Lampa API не обнаружен за 90 секунд.');
            }
        }, 500);
    }

    function stop() {
        var i;
        stopped = true;
        if (timer) global.clearInterval(timer);
        if (readyTimer) global.clearInterval(readyTimer);
        if (playerListener && typeof playerListener.remove === 'function') {
            for (i = 0; i < playerHandlers.length; i++) {
                try { playerListener.remove(playerHandlers[i].name, playerHandlers[i].handler); } catch (ignore) {}
            }
        }
        if (global.Lampa && global.Lampa.Timeline && originalTimelineView && wrappedTimelineView && global.Lampa.Timeline.view === wrappedTimelineView) {
            global.Lampa.Timeline.view = originalTimelineView;
            try { delete global.Lampa.Timeline.__lampasyncDiagHook; } catch (ignoreHook) {}
        }
        if (panel && panel.parentNode) panel.parentNode.removeChild(panel);
        if (pill && pill.parentNode) pill.parentNode.removeChild(pill);
        panel = null; panelText = null; pill = null; saveReport();
    }

    global.LampaSyncDiag = {
        version: VERSION,
        getReport: function () { return JSON.parse(JSON.stringify(report)); },
        getReportText: function () { return JSON.stringify(report, null, 2); },
        refresh: function () { samplePlayer(true); refreshPanel(); return buildPanelText(); },
        stop: stop
    };
    waitForReady();
})(typeof window !== 'undefined' ? window : this);

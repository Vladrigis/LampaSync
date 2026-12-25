/* LampaSync Diagnostic v0.1.0 | ES5 | temporary read-only probe */
(function (global) {
    'use strict';

    var KEY = 'lampasync_diag_report_v010';
    var VERSION = '0.1.0';
    var report = {
        version: VERSION,
        startedAt: new Date().toISOString(),
        environment: {},
        events: [],
        samples: [],
        notes: [
            'Read-only diagnostic. No playback settings or progress are changed.',
            'URLs, file paths, torrent hashes, tokens and cookies are not collected.'
        ]
    };
    var playerListener = null;
    var playerHandlers = [];
    var timer = null;
    var active = false;
    var lastSampleKey = '';
    var lastSampleAt = 0;
    var panel = null;
    var panelText = null;
    var pill = null;
    var stopped = false;

    function typeOf(value) {
        if (value === null) return 'null';
        if (typeof value === 'undefined') return 'undefined';
        if (Object.prototype.toString.call(value) === '[object Array]') return 'array';
        return typeof value;
    }

    function safeGet(object, key) {
        try {
            if (object && typeof object[key] !== 'undefined') return object[key];
        } catch (ignore) {}
        return null;
    }

    function safeString(value) {
        var text;
        if (value === null || typeof value === 'undefined') return null;
        if (typeof value === 'number' || typeof value === 'boolean') return value;
        if (typeof value === 'string') {
            text = value.substring(0, 120);
            if (/^(https?:|magnet:|file:)/i.test(text) || /^[a-f0-9]{32,64}$/i.test(text)) return '[redacted]';
            return text;
        }
        return '[type:' + typeOf(value) + ']';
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
        var item = {
            at: new Date().toISOString(),
            event: name,
            detail: detail || null
        };
        pushLimited(report.events, item, 100);
        saveReport();
        refreshPanel();
        notify('событие: ' + name);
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
        var sample = {
            at: new Date().toISOString(),
            playdataType: typeOf(data),
            hasTimeline: !!timeline,
            timelineType: typeOf(timeline),
            hasCard: !!card,
            cardType: typeOf(card),
            cardId: safeString(safeGet(card, 'id')),
            cardSource: safeString(safeGet(card, 'source')),
            cardTypeValue: safeString(safeGet(card, 'type')),
            title: safeString(safeGet(card, 'title')),
            originalTitle: safeString(safeGet(card, 'original_title')),
            season: safeString(safeGet(card, 'season')),
            episode: safeString(safeGet(card, 'episode')),
            timelineHash: safeString(safeGet(timeline, 'hash')),
            time: safeString(safeGet(timeline, 'time')),
            duration: safeString(safeGet(timeline, 'duration')),
            percent: safeString(safeGet(timeline, 'percent')),
            timelineKeys: []
        };
        var keys;
        var i;
        try {
            if (timeline && typeof timeline === 'object') {
                keys = Object.keys(timeline);
                for (i = 0; i < keys.length && i < 30; i++) sample.timelineKeys.push(keys[i]);
            }
        } catch (ignoreKeys) {}
        return sample;
    }

    function samplePlayer(force) {
        var data = getPlayerData();
        var sample;
        var key;
        var now = new Date().getTime();
        if (!data) return;
        if (!active) active = true;
        sample = makeSample(data);
        key = [sample.timelineHash, sample.time, sample.duration, sample.percent,
            sample.cardId, sample.season, sample.episode].join('|');
        if (!force && key === lastSampleKey && now - lastSampleAt < 30000) return;
        if (!force && now - lastSampleAt < 8000) return;
        lastSampleKey = key;
        lastSampleAt = now;
        pushLimited(report.samples, sample, 120);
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
                if (name === 'destroy' || name === 'external') {
                    samplePlayer(true);
                    active = false;
                }
                addEvent(name, {
                    dataType: typeOf(data),
                    hasCard: !!safeGet(data, 'card'),
                    hasTimeline: !!safeGet(data, 'timeline')
                });
            };
        })(eventName);
        try {
            playerListener.follow(eventName, handler);
            playerHandlers.push({ name: eventName, handler: handler });
            return true;
        } catch (ignore) {
            return false;
        }
    }

    function getApiInfo() {
        var lampa = global.Lampa || {};
        var player = lampa.Player || {};
        var timeline = lampa.Timeline || {};
        var listener = lampa.Listener || {};
        return {
            appready: !!global.appready,
            lampaObject: !!global.Lampa,
            playerObject: !!lampa.Player,
            playerListener: !!player.listener,
            playerListenerFollow: !!(player.listener && typeof player.listener.follow === 'function'),
            playerListenerRemove: !!(player.listener && typeof player.listener.remove === 'function'),
            playerPlaydata: typeof player.playdata,
            playerPlay: typeof player.play,
            playerClose: typeof player.close,
            timelineObject: !!lampa.Timeline,
            timelineView: typeof timeline.view,
            timelineUpdate: typeof timeline.update,
            timelineLink: typeof timeline.link,
            lampaListenerFollow: typeof listener.follow,
            storageGet: typeof (lampa.Storage && lampa.Storage.get),
            storageSet: typeof (lampa.Storage && lampa.Storage.set),
            notyShow: typeof (lampa.Noty && lampa.Noty.show)
        };
    }

    function escapeHtml(value) {
        return String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    }

    function latestSample() {
        return report.samples.length ? report.samples[report.samples.length - 1] : null;
    }

    function buildPanelText() {
        var sample = latestSample();
        var lines = [];
        var events = report.events;
        var i;
        lines.push('LampaSync Diagnostic v' + VERSION);
        lines.push('Событий: ' + events.length + ' | Снимков: ' + report.samples.length);
        lines.push('Player.playdata: ' + report.environment.playerPlaydata);
        lines.push('Player.listener.follow: ' + report.environment.playerListenerFollow);
        lines.push('Timeline.view/update/link: ' + report.environment.timelineView + ' / ' + report.environment.timelineUpdate + ' / ' + report.environment.timelineLink);
        if (sample) {
            lines.push('');
            lines.push('Последний снимок: ' + sample.at);
            lines.push('Карточка: id=' + sample.cardId + ', source=' + sample.cardSource);
            lines.push('Тип/сезон/серия: ' + sample.cardTypeValue + ' / ' + sample.season + ' / ' + sample.episode);
            lines.push('Название: ' + sample.title);
            lines.push('Timeline hash: ' + sample.timelineHash);
            lines.push('Позиция / длительность / %: ' + sample.time + ' / ' + sample.duration + ' / ' + sample.percent);
            lines.push('Ключи timeline: ' + sample.timelineKeys.join(', '));
        } else {
            lines.push('');
            lines.push('Пока нет данных воспроизведения. Запустите фильм или серию.');
        }
        lines.push('');
        lines.push('Последние события:');
        for (i = Math.max(0, events.length - 8); i < events.length; i++) {
            lines.push(events[i].at.substring(11, 19) + ' — ' + events[i].event);
        }
        lines.push('');
        lines.push('Отчёт сохранён локально. Для полного JSON: LampaSyncDiag.getReport()');
        return lines.join('\n');
    }

    function refreshPanel() {
        if (panelText) panelText.textContent = buildPanelText();
    }

    function createPanel() {
        var doc = global.document;
        var wrap;
        var head;
        var close;
        var pre;
        if (!doc || !doc.body || panel) return;
        wrap = doc.createElement('div');
        wrap.style.cssText = 'position:fixed;z-index:2147483646;right:10px;bottom:54px;width:320px;max-width:92vw;max-height:58vh;background:rgba(12,16,22,.96);color:#fff;border:1px solid #6b7785;border-radius:8px;padding:10px;box-sizing:border-box;font:12px/1.4 Arial,sans-serif;overflow:hidden;';
        head = doc.createElement('div');
        head.style.cssText = 'display:flex;justify-content:space-between;align-items:center;font-weight:bold;margin-bottom:6px;';
        head.appendChild(doc.createTextNode('LampaSync — диагностика'));
        close = doc.createElement('button');
        close.type = 'button';
        close.appendChild(doc.createTextNode('Скрыть'));
        close.style.cssText = 'font-size:12px;padding:5px 9px;color:#111;background:#ddd;border:0;border-radius:4px;';
        close.onclick = function () { wrap.style.display = 'none'; if (pill) pill.style.display = 'block'; };
        head.appendChild(close);
        pre = doc.createElement('pre');
        pre.style.cssText = 'white-space:pre-wrap;overflow:auto;max-height:48vh;margin:0;font:11px/1.4 monospace;';
        wrap.appendChild(head);
        wrap.appendChild(pre);
        doc.body.appendChild(wrap);
        panel = wrap;
        panelText = pre;
        pill = doc.createElement('button');
        pill.type = 'button';
        pill.appendChild(doc.createTextNode('LS DIAG'));
        pill.style.cssText = 'position:fixed;z-index:2147483646;right:10px;bottom:10px;padding:8px 12px;background:#263746;color:#fff;border:1px solid #8da1b3;border-radius:5px;font:bold 12px Arial,sans-serif;';
        pill.onclick = function () { panel.style.display = 'block'; pill.style.display = 'none'; refreshPanel(); };
        doc.body.appendChild(pill);
        refreshPanel();
    }

    function start() {
        var lampa = global.Lampa || {};
        var player = lampa.Player || {};
        report.environment = getApiInfo();
        playerListener = player.listener || null;
        saveReport();
        createPanel();
        notify('запущена. Откройте кнопку LS DIAG для отчёта.');

        subscribePlayerEvent('start');
        subscribePlayerEvent('ready');
        subscribePlayerEvent('destroy');
        subscribePlayerEvent('external');

        if (typeof player.playdata === 'function') {
            samplePlayer(true);
        }
        timer = global.setInterval(function () {
            if (stopped) return;
            if (active) samplePlayer(false);
            else {
                var current = getPlayerData();
                if (current) {
                    active = true;
                    samplePlayer(true);
                }
            }
        }, 5000);
        addEvent('diagnostic.started', { api: report.environment });
    }

    function waitForReady() {
        var attempts = 0;
        var wait = global.setInterval(function () {
            attempts++;
            if (global.appready || (global.Lampa && global.Lampa.Player)) {
                global.clearInterval(wait);
                start();
            } else if (attempts >= 180) {
                global.clearInterval(wait);
                report.environment = getApiInfo();
                addEvent('diagnostic.timeout', { waitedSeconds: 90 });
                notify('Lampa API не обнаружен за 90 секунд.');
            }
        }, 500);
    }

    function stop() {
        var i;
        stopped = true;
        if (timer) global.clearInterval(timer);
        if (playerListener && typeof playerListener.remove === 'function') {
            for (i = 0; i < playerHandlers.length; i++) {
                try { playerListener.remove(playerHandlers[i].name, playerHandlers[i].handler); } catch (ignore) {}
            }
        }
        if (panel && panel.parentNode) panel.parentNode.removeChild(panel);
        if (pill && pill.parentNode) pill.parentNode.removeChild(pill);
        panel = null;
        panelText = null;
        pill = null;
        saveReport();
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

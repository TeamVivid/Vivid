(function () {
    function createXhr() {
        var r = null;
        if (window.XMLHttpRequest) {
            try { r = new XMLHttpRequest(); } catch (e0) { r = null; }
            if (r) return r;
        }
        try { return new ActiveXObject('Msxml2.XMLHTTP'); } catch (e1) {}
        try { return new ActiveXObject('Microsoft.XMLHTTP'); } catch (e2) {}
        return null;
    }

    function hasClass(el, name) {
        return !!el && (' ' + el.className + ' ').indexOf(' ' + name + ' ') > -1;
    }

    function between(s, a, b) {
        var i = s.indexOf(a);
        if (i < 0) return null;
        i += a.length;
        var j = s.indexOf(b, i);
        return j < 0 ? null : s.substring(i, j);
    }

    function fragUrl(href) {
        return href + (href.indexOf('?') > -1 ? '&' : '?') + 'frag=1';
    }

    function moveBefore(html, ref) {
        var d = document.createElement('div');
        d.innerHTML = html;
        while (d.firstChild) ref.parentNode.insertBefore(d.firstChild, ref);
    }

    function apply(a, rows, more) {
        var box;
        var p;
        if (hasClass(a, 'js-rep')) {
            box = document.createElement('div');
            box.className = 'rpl';
            box.innerHTML = rows + (more || '');
            a.parentNode.replaceChild(box, a);
        } else {
            p = a.parentNode;
            moveBefore(rows, p);
            if (more) moveBefore(more, p);
            p.parentNode.removeChild(p);
        }
    }

    function load(a) {
        if (a.vlBusy) return;
        var href = a.getAttribute('href', 2);
        var r = createXhr();
        if (!r || !href) { if (href) window.location.href = href; return; }
        a.vlBusy = true;
        var label = a.innerHTML;
        a.innerHTML = 'Loading...';
        r.open('GET', fragUrl(href), true);
        r.onreadystatechange = function () {
            if (r.readyState !== 4) return;
            var text = r.status === 200 ? String(r.responseText || '') : '';
            var rows = between(text, '<!--vl:a-->', '<!--/vl:a-->');
            if (rows === null) {
                a.vlBusy = false;
                a.innerHTML = label;
                window.location.href = href;
                return;
            }
            apply(a, rows, between(text, '<!--vl:more-->', '<!--/vl:more-->'));
        };
        r.send(null);
    }

    function onClick(e) {
        e = e || window.event;
        if (e.ctrlKey || e.metaKey || e.shiftKey) return;
        var t = e.target || e.srcElement;
        while (t && t.nodeType === 1) {
            if (t.tagName === 'A' && (hasClass(t, 'js-more') || hasClass(t, 'js-rep'))) break;
            t = t.parentNode;
        }
        if (!t || t.nodeType !== 1) return;
        if (e.preventDefault) e.preventDefault(); else e.returnValue = false;
        load(t);
        return false;
    }

    if (document.addEventListener) document.addEventListener('click', onClick, false);
    else if (document.attachEvent) document.attachEvent('onclick', onClick);

    var links = document.getElementsByTagName('a');
    var auto = [];
    var i;
    for (i = 0; i < links.length; i++) {
        if (hasClass(links[i], 'js-auto')) auto.push(links[i]);
    }
    for (i = 0; i < auto.length; i++) load(auto[i]);
})();

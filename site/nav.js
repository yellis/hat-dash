/*
 * Hat Dash - the header's script, on every page.
 *
 * 1. History: a button that opens the four pages about the past (the story,
 *    year by year, the cheat museum, the 2020 original). A plain disclosure:
 *    Enter or Space opens it, Down goes into the list, Up and Down move in
 *    it, Esc closes it and goes back to the button, and leaving it closes it.
 * 2. On a phone the links fold behind Menu, next to the Leaderboard button
 *    (the styles are in play/css/play.css, on body.nav-folds). The play page
 *    does this part itself (play/js/ui.js), so this file leaves it alone there.
 *
 * Without this script the header is a row of links, History's four included.
 */
(function () {
    'use strict';
    var doc = document;
    var head = doc.querySelector('header.site');
    if (!head) return;
    var group = head.querySelector('.nav-group');
    var btn = group && group.querySelector('.nav-group-btn');
    var list = group && group.querySelector('ul');
    var toggle = head.querySelector('.nav-toggle');
    // the play page folds its own menu (and hands Space back to the game)
    var ownMenu = toggle && !doc.querySelector('script[src$="js/ui.js"]');

    function isOpen(b) { return !!b && b.getAttribute('aria-expanded') == 'true'; }
    function setGroup(open) {
        group.classList.toggle('open', open);
        btn.setAttribute('aria-expanded', open ? 'true' : 'false');
    }
    function setMenu(open) {
        toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
        doc.body.classList.toggle('nav-open', open);
    }

    if (btn && list) {
        doc.documentElement.classList.add('js-nav');
        btn.hidden = false;
        btn.addEventListener('click', function (e) {
            var open = !isOpen(btn);
            setGroup(open);
            // closed with the mouse: let go of the button, so Space is the page's again (it starts a run)
            if (!open && e.detail > 0) btn.blur();
        });
        btn.addEventListener('keydown', function (e) {
            if (e.key != 'ArrowDown') return;
            e.preventDefault();
            setGroup(true);
            var first = list.querySelector('a');
            if (first) first.focus();
        });
        list.addEventListener('keydown', function (e) {
            if (e.key != 'ArrowDown' && e.key != 'ArrowUp') return;
            var links = [].slice.call(list.querySelectorAll('a')), i = links.indexOf(doc.activeElement);
            if (i < 0) return;
            e.preventDefault();
            links[(i + (e.key == 'ArrowDown' ? 1 : links.length - 1)) % links.length].focus();
        });
        group.addEventListener('focusout', function (e) {
            if (e.relatedTarget && !group.contains(e.relatedTarget)) setGroup(false);
        });
    }
    if (ownMenu) {
        toggle.hidden = false;
        doc.body.classList.add('nav-folds');
        toggle.addEventListener('click', function () { setMenu(!isOpen(toggle)); });
    }
    doc.addEventListener('keydown', function (e) {
        if (e.key != 'Escape') return;
        if (isOpen(btn)) { setGroup(false); btn.focus(); }
        else if (ownMenu && isOpen(toggle)) { setMenu(false); toggle.focus(); }
    });
    doc.addEventListener('pointerdown', function (e) {
        if (isOpen(btn) && !group.contains(e.target)) setGroup(false);
        if (ownMenu && isOpen(toggle) && !(e.target.closest && e.target.closest('header.site'))) setMenu(false);
    });
})();

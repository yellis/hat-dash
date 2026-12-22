/*
 * Hat Dash - the profile link a player may put next to their name on the
 * hosted leaderboard. One file for the page and the server
 * (tools/hosted/server.js requires it, as it does sim.js), so both apply the
 * same rule and the page can explain a refusal before anything is sent.
 *
 * Only profile pages on a few sites, never "any link": a free link on a
 * public board invites spam and phishing (docs/SECURITY-REVIEW.md).
 *
 *     GitHub          github.com/<user>
 *     GitLab          gitlab.com/<user>
 *     LinkedIn        linkedin.com/in/<name>        (www. or a country prefix too)
 *     Bluesky         bsky.app/profile/<handle>     (a handle such as name.bsky.social, made lower case)
 *     Mastodon        <instance>/@<user>            (or typed as @user@instance; only the instances in
 *                     MASTODON below: any other host would be a free link to any site)
 *     X               x.com/<handle>                (twitter.com too)
 *     YouTube         youtube.com/@<handle>         (or /channel/UC...)
 *     Twitch          twitch.tv/<user>              (made lower case)
 *     Instagram       instagram.com/<user>
 *     Stack Overflow  stackoverflow.com/users/<id>  (or /u/<id>; meta., ru., pt. ... too)
 *     Stack Exchange  <site>.stackexchange.com/users/<id>   (or /u/<id>; the network profile
 *                     stackexchange.com/users/<id> too)
 *
 * SITES is the same list in words ("a GitHub, ... profile"), for the page's
 * label, so the label and the rule never drift apart.
 *
 * clean(raw) -> { ok: true, link: '' }                 nothing given (the link is optional)
 *             | { ok: true, link, site, label }        link rebuilt from its parts:
 *                                                      https, no port, no query, no #fragment
 *             | { ok: false, message }
 *
 * The link is REBUILT from the parts that matched, never passed through, so
 * nothing the player typed beyond a user name or a number reaches the board.
 */
(function (root) {
    'use strict';

    var MAX = 200;
    var SITES = 'a GitHub, GitLab, LinkedIn, Bluesky, Mastodon, X, YouTube, Twitch, Instagram, Stack Overflow or Stack Exchange profile';
    var GH_USER = /^[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}$/;
    // GitHub pages that are not people
    var GH_RESERVED = ['about', 'apps', 'blog', 'collections', 'contact', 'customer-stories', 'enterprise', 'events',
        'explore', 'features', 'join', 'login', 'logout', 'marketplace', 'new', 'notifications', 'orgs', 'organizations',
        'pricing', 'pulls', 'issues', 'search', 'security', 'settings', 'site', 'sponsors', 'topics', 'trending'];
    // GitLab: letters and digits, single . _ - between them, at most 60
    var GL_USER = /^[A-Za-z0-9](?:[A-Za-z0-9]|[._-](?=[A-Za-z0-9])){0,59}$/;
    // GitLab pages that are not people
    var GL_RESERVED = ['admin', 'api', 'dashboard', 'explore', 'groups', 'help', 'projects', 'public', 'search',
        'snippets', 'u', 'user', 'users'];
    var LI_SLUG = /^[A-Za-z0-9_-]{3,100}$/;
    // Bluesky handle: a domain name, two to ten labels, the last one starting with a letter
    var BSKY_TLD = /^[a-z][a-z0-9-]*$/;
    var BSKY_NO_TLD = ['local', 'localhost', 'arpa', 'internal', 'invalid', 'onion', 'example', 'test', 'alt'];
    // Mastodon: a fixed list of large public instances. The instance is a host name, and a host name the
    // player may choose freely would be a link to any site at all, so only these are taken.
    var MASTODON = ['mastodon.social', 'mastodon.online', 'mstdn.social', 'mas.to', 'hachyderm.io', 'fosstodon.org',
        'infosec.exchange', 'techhub.social', 'mathstodon.xyz', 'indieweb.social', 'mastodon.world'];
    var MASTO_USER = /^[A-Za-z0-9_]{1,30}$/;
    var MASTO_TYPED = /^@?([A-Za-z0-9_]{1,30})@([A-Za-z0-9.-]{3,100})$/; // @user@instance, as people write it
    var X_USER = /^[A-Za-z0-9_]{1,15}$/;
    // X pages that are not people
    var X_RESERVED = ['about', 'compose', 'download', 'explore', 'hashtag', 'help', 'home', 'i', 'intent', 'jobs', 'login',
        'logout', 'messages', 'notifications', 'privacy', 'search', 'settings', 'share', 'signup', 'tos'];
    // YouTube: an @handle (letters, digits and . _ - , 3 to 30) or a channel id
    var YT_HANDLE = /^[A-Za-z0-9](?:[A-Za-z0-9._-]{1,28})[A-Za-z0-9]$/;
    var YT_CHANNEL = /^UC[A-Za-z0-9_-]{22}$/;
    var TW_USER = /^[a-z0-9][a-z0-9_]{3,24}$/;
    // Twitch pages that are not people
    var TW_RESERVED = ['bits', 'directory', 'downloads', 'drops', 'embed', 'friends', 'inventory', 'jobs', 'login',
        'messages', 'moderator', 'popout', 'prime', 'search', 'settings', 'signup', 'store', 'subscriptions', 'team',
        'turbo', 'user', 'videos', 'wallet'];
    // Instagram: letters, digits, _ and single dots inside, at most 30
    var IG_USER = /^(?!.*\.\.)[A-Za-z0-9_](?:[A-Za-z0-9._]{0,28}[A-Za-z0-9_])?$/;
    // Instagram pages that are not people
    var IG_RESERVED = ['about', 'accounts', 'developer', 'direct', 'explore', 'legal', 'locations', 'p', 'reel', 'reels',
        'stories', 'tags', 'tv'];
    var SE_ID = /^[1-9][0-9]{0,9}$/;
    var LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

    function no(message) { return { ok: false, message: message }; }
    function out(link, site, label) { return { ok: true, link: link, site: site, label: label }; }

    function clean(raw) {
        if (raw == null) return { ok: true, link: '' };
        if (typeof raw != 'string') return no('That is not a link.');
        var s = raw.trim();
        if (!s) return { ok: true, link: '' };
        if (s.length > MAX) return no('That link is too long.');
        if (/[\s<>"'`\\]/.test(s) || /[^\x21-\x7e]/.test(s)) return no('That does not look like a link. Paste the address of ' + SITES + '.');
        // Mastodon as people write it: @user@instance
        var typed = MASTO_TYPED.exec(s);
        if (typed) s = 'https://' + typed[2] + '/@' + typed[1];
        if (!/^[a-z][a-z0-9+.-]*:/i.test(s)) s = 'https://' + s.replace(/^\/+/, '');
        var u;
        try { u = new URL(s); } catch (e) { return no('That does not look like a link. Paste the address of ' + SITES + '.'); }
        if (u.protocol != 'https:' && u.protocol != 'http:') return no('Only https links, please.');
        if (u.username || u.password || u.port) return no('Only plain profile links, please.');
        var host = u.hostname.toLowerCase().replace(/\.$/, '');
        var parts = u.pathname.split('/').filter(function (p) { return p !== ''; });

        // GitHub
        if (host == 'github.com' || host == 'www.github.com') {
            if (parts.length != 1 || !GH_USER.test(parts[0]) || GH_RESERVED.indexOf(parts[0].toLowerCase()) >= 0) {
                return no('For GitHub, use your profile: github.com/your-name.');
            }
            return out('https://github.com/' + parts[0], 'GitHub', 'github.com/' + parts[0]);
        }
        // GitLab
        if (host == 'gitlab.com' || host == 'www.gitlab.com') {
            if (parts.length != 1 || !GL_USER.test(parts[0]) || /\.(git|atom)$/i.test(parts[0]) || GL_RESERVED.indexOf(parts[0].toLowerCase()) >= 0) {
                return no('For GitLab, use your profile: gitlab.com/your-name.');
            }
            return out('https://gitlab.com/' + parts[0], 'GitLab', 'gitlab.com/' + parts[0]);
        }
        // Bluesky
        if (host == 'bsky.app' || host == 'www.bsky.app') {
            var handle = parts.length == 2 && parts[0] == 'profile' ? parts[1].toLowerCase() : '';
            var hl = handle.split('.');
            if (!handle || handle.length > 253 || hl.length < 2 || hl.length > 10 || !hl.every(function (l) { return LABEL.test(l); }) ||
                !BSKY_TLD.test(hl[hl.length - 1]) || BSKY_NO_TLD.indexOf(hl[hl.length - 1]) >= 0) {
                return no('For Bluesky, use your profile: bsky.app/profile/your-handle.');
            }
            return out('https://bsky.app/profile/' + handle, 'Bluesky', 'bsky.app/profile/' + handle);
        }
        // Mastodon (the listed instances only)
        if (MASTODON.indexOf(host) >= 0) {
            var mu = parts.length == 1 && parts[0].charAt(0) == '@' ? parts[0].slice(1) : '';
            if (!MASTO_USER.test(mu)) return no('For Mastodon, use your profile: ' + host + '/@your-name.');
            return out('https://' + host + '/@' + mu, 'Mastodon', '@' + mu + '@' + host);
        }
        // X (twitter.com too)
        if (/^(www\.|mobile\.)?(x|twitter)\.com$/.test(host)) {
            if (parts.length != 1 || !X_USER.test(parts[0]) || X_RESERVED.indexOf(parts[0].toLowerCase()) >= 0) {
                return no('For X, use your profile: x.com/your-name.');
            }
            return out('https://x.com/' + parts[0], 'X', 'x.com/' + parts[0]);
        }
        // YouTube
        if (/^(www\.|m\.)?youtube\.com$/.test(host)) {
            if (parts.length == 1 && parts[0].charAt(0) == '@' && YT_HANDLE.test(parts[0].slice(1))) {
                return out('https://www.youtube.com/' + parts[0], 'YouTube', 'youtube.com/' + parts[0]);
            }
            if (parts.length == 2 && parts[0] == 'channel' && YT_CHANNEL.test(parts[1])) {
                return out('https://www.youtube.com/channel/' + parts[1], 'YouTube', 'youtube.com/channel/' + parts[1]);
            }
            return no('For YouTube, use your channel: youtube.com/@your-name.');
        }
        // Twitch
        if (/^(www\.|m\.)?twitch\.tv$/.test(host)) {
            var tw = parts.length == 1 ? parts[0].toLowerCase() : '';
            if (!TW_USER.test(tw) || TW_RESERVED.indexOf(tw) >= 0) return no('For Twitch, use your channel: twitch.tv/your-name.');
            return out('https://www.twitch.tv/' + tw, 'Twitch', 'twitch.tv/' + tw);
        }
        // Instagram
        if (host == 'instagram.com' || host == 'www.instagram.com') {
            if (parts.length != 1 || !IG_USER.test(parts[0]) || IG_RESERVED.indexOf(parts[0].toLowerCase()) >= 0) {
                return no('For Instagram, use your profile: instagram.com/your-name.');
            }
            return out('https://www.instagram.com/' + parts[0], 'Instagram', 'instagram.com/' + parts[0]);
        }
        // LinkedIn
        if (host == 'linkedin.com' || /^(www|[a-z]{2})\.linkedin\.com$/.test(host)) {
            if (parts.length != 2 || parts[0] != 'in' || !LI_SLUG.test(parts[1])) {
                return no('For LinkedIn, use your profile: linkedin.com/in/your-name.');
            }
            return out('https://www.linkedin.com/in/' + parts[1], 'LinkedIn', 'linkedin.com/in/' + parts[1]);
        }
        // Stack Overflow (and its meta and language sites), every Stack Exchange site
        var so = host == 'stackoverflow.com' || host == 'www.stackoverflow.com' || /\.stackoverflow\.com$/.test(host);
        var se = host == 'stackexchange.com' || /\.stackexchange\.com$/.test(host);
        if (so || se) {
            if (host == 'www.stackoverflow.com') host = 'stackoverflow.com';
            var labels = host.split('.');
            var sub = labels.slice(0, -2);
            if (sub.length > 2 || !sub.every(function (l) { return LABEL.test(l); })) {
                return no('That is not a Stack Exchange site address.');
            }
            if (parts.length < 2 || (parts[0] != 'users' && parts[0] != 'u') || !SE_ID.test(parts[1])) {
                return no('Use your profile page: ' + host + '/users/123456.');
            }
            return out('https://' + host + '/users/' + parts[1], so ? 'Stack Overflow' : 'Stack Exchange', host + '/users/' + parts[1]);
        }
        return no('Only ' + SITES + ', please.');
    }

    /** a link already on the board (scores.json): the same rule, and it must already be in its rebuilt form */
    function safe(link) {
        if (typeof link != 'string' || !link) return null;
        var c = clean(link);
        return c.ok && c.link && c.link === link ? c : null;
    }

    var api = { clean: clean, safe: safe, MAX: MAX, SITES: SITES, MASTODON: MASTODON };
    if (typeof module != 'undefined' && module.exports) module.exports = api;
    else root.HatDashLinks = api;
})(typeof self != 'undefined' ? self : this);

/**
 * Browser-only long-thread capture logic.
 *
 * This script is copied into a bookmarklet and runs only after the user
 * activates it on a ChatGPT public share page. It never fetches URLs, reads
 * cookies, opens authenticated endpoints, or sends conversation data away.
 */
export const CHATGPT_DOM_CAPTURE_SCRIPT = String.raw`(async function () {
  "use strict";

  var SHARE_PATH = /^\/share\/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\/?$/i;
  var MAX_HTML_BYTES = 8000000;
  var MAX_MESSAGES = 10000;
  var MAX_DURATION_MS = 10 * 60 * 1000;
  var NO_PROGRESS_LIMIT = 6;
  var FAST_RATIO = 0.72;
  var RECOVERY_RATIO = 0.38;
  var FAST_WAITS = [280, 480, 760, 1100];
  var RECOVERY_WAIT = 850;
  var SETTLE_MS = 120;
  var MUTATION_QUIET_MS = 200;
  var REQUIRED_TAIL_PASSES = 2;
  var REQUIRED_TOP_PASSES = 3;
  var TOP_TOLERANCE = 2;
  var BOTTOM_TOLERANCE = 3;
  var ROLE_SELECTOR = [
    '[data-message-author-role="user"]',
    '[data-message-author-role="assistant"]',
    '[data-conversation-role="user"]',
    '[data-conversation-role="assistant"]',
    '[data-role="user"]',
    '[data-role="assistant"]',
    '[data-message-author="user"]',
    '[data-message-author="assistant"]',
    '[data-user-message-bubble]'
  ].join(",");
  var FALLBACK_ROLE_SELECTOR = '[data-turn="user"],[data-turn="assistant"]';
  var STREAMING_SELECTOR = [
    '[data-testid="stop-button"]',
    'button[aria-label*="Stop generating" i]',
    'button[aria-label*="Stop streaming" i]',
    'form[data-chatgpt-composer] button[aria-label="Stop"]'
  ].join(",");
  var existingPanel = document.getElementById("chatpdf-full-capture-panel");
  if (existingPanel) existingPanel.remove();

  function escapeHtml(value) {
    return String(value).replace(/&/g, "&amp;").replace(/</g, "&lt;")
      .replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }
  function isSupportedMobileMessage(entry) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) return false;
    var message = entry.message && typeof entry.message === "object" && !Array.isArray(entry.message)
      ? entry.message : entry;
    return Boolean(message.author && typeof message.author === "object"
      && typeof message.author.role === "string"
      && message.content && typeof message.content === "object" && !Array.isArray(message.content));
  }
  function showHtmlDownloadFallback(html) {
    var fallbackPanel = null;
    var objectUrl = null;
    try {
      if (typeof Blob !== "function" || !window.URL
        || typeof window.URL.createObjectURL !== "function") return false;
      objectUrl = window.URL.createObjectURL(new Blob([html], { type: "text/html;charset=utf-8" }));
      fallbackPanel = createPanel();
      fallbackPanel.cancel.hidden = true;
      fallbackPanel.copy.hidden = true;
      fallbackPanel.close.hidden = false;
      fallbackPanel.status.textContent = "Clipboard access is unavailable. Use Download HTML fallback below, then import the saved file on your PDF website.";
      fallbackPanel.bar.style.width = "100%";
      fallbackPanel.download.href = objectUrl;
      fallbackPanel.download.download = "chatgpt-conversation-capture.html";
      fallbackPanel.download.hidden = false;
      fallbackPanel.download.addEventListener("click", function () {
        fallbackPanel.status.textContent = "Download started. Return to the PDF website and import the captured HTML file.";
      });
      fallbackPanel.close.addEventListener("click", function () {
        fallbackPanel.panel.remove();
        if (objectUrl && window.URL) window.URL.revokeObjectURL(objectUrl);
      }, { once: true });
      return true;
    } catch (_) {
      if (fallbackPanel && fallbackPanel.panel) fallbackPanel.panel.remove();
      if (objectUrl && window.URL) {
        try { window.URL.revokeObjectURL(objectUrl); } catch (_) { /* best effort */ }
      }
      return false;
    }
  }
  function normalizeText(value) {
    return String(value || "").replace(/\s+/g, " ").trim();
  }
  function isVisible(element) {
    if (!element || !element.isConnected) return false;
    if (element.hasAttribute("hidden") || element.getAttribute("aria-hidden") === "true") return false;
    var style;
    try { style = window.getComputedStyle(element); } catch (_) { style = null; }
    return !style || (style.display !== "none" && style.visibility !== "hidden");
  }
  function getRole(element) {
    if (!element) return null;
    var attrs = ["data-message-author-role", "data-conversation-role", "data-role", "data-message-author", "data-turn"];
    for (var i = 0; i < attrs.length; i++) {
      var value = element.getAttribute(attrs[i]);
      if (value === "user" || value === "assistant") return value;
    }
    return element.hasAttribute("data-user-message-bubble") ? "user" : null;
  }
  function messageShell(element) {
    if (!element || !element.closest) return element;
    return element.closest('[data-turn-key],[data-turn-id],[data-message-id],[data-message-uuid],[data-testid^="conversation-turn"],article[id],section[id]') || element;
  }
  function parseOrdinal(element, shell) {
    var value = element.getAttribute("data-testid") || (shell && shell.getAttribute("data-testid")) || "";
    var match = value.match(/conversation-turn[-_:]?(\d+)/i);
    if (!match) return undefined;
    var number = Number(match[1]);
    return Number.isSafeInteger(number) && number >= 0 ? number : undefined;
  }
  function identify(element, role, fallbackIndex, iteration) {
    var shell = messageShell(element);
    var messageId = element.getAttribute("data-message-id")
      || element.getAttribute("data-message-uuid")
      || shell.getAttribute("data-message-id")
      || shell.getAttribute("data-message-uuid");
    var ordinal = parseOrdinal(element, shell);
    if (messageId && messageId.trim()) {
      return { id: role + ":" + messageId.trim(), quality: "strong", ordinal: ordinal, groupScoped: false };
    }

    // Turn keys and turn-level DOM ids identify a container, not necessarily
    // one message. A container can hold multiple assistant messages.
    var turnKey = element.getAttribute("data-turn-key") || shell.getAttribute("data-turn-key");
    if (turnKey && turnKey.trim()) {
      return { id: "group:" + role + ":" + turnKey.trim(), quality: "strong", ordinal: ordinal, groupScoped: true };
    }

    var testId = element.getAttribute("data-testid") || shell.getAttribute("data-testid");
    var direct = element.getAttribute("data-turn-id") || shell.getAttribute("data-turn-id") || testId || shell.id;
    if (direct && direct.trim()) {
      return { id: "group:" + role + ":" + direct.trim(), quality: "strong", ordinal: ordinal, groupScoped: true };
    }
    return {
      id: "context:" + iteration + ":" + role + ":" + fallbackIndex,
      quality: "contextual",
      ordinal: undefined,
      groupScoped: false
    };
  }
  function hasSameRoleAncestor(element, role, shell) {
    var ancestor = element.parentElement;
    while (ancestor) {
      if (getRole(ancestor) === role) return true;
      if (ancestor === shell) break;
      ancestor = ancestor.parentElement;
    }
    return false;
  }
  // Position alone cannot prove completeness. Keep list IDs stable across
  // scroll passes and mark the capture partial when source IDs are absent.
  var LIST_TURN = 'ol[aria-label="Conversation"] > li';
  function listCandidates() {
    var result = [];
    var turns = document.querySelectorAll(LIST_TURN);
    for (var i = 0; i < turns.length; i++) {
      var turn = turns[i];
      var heading = turn.firstElementChild;
      if (!heading || heading.tagName !== "H4" || !isVisible(turn)) continue;
      var label = normalizeText(heading.getAttribute("aria-label") || heading.textContent);
      var role = /^You said\s*:?$/i.test(label) ? "user"
        : /^ChatGPT said\s*:?$/i.test(label) ? "assistant" : null;
      if (!role) continue;
      result.push({ element: turn, role: role, listTurn: true,
        identity: identify(turn, role, i, 0) });
    }
    return result;
  }
  function discoverCandidates(iteration) {
    // A share can have nested user bubbles but no legacy assistant markers.
    var publicTurns = listCandidates();
    if (publicTurns.length) return publicTurns;
    var raw = Array.prototype.slice.call(document.querySelectorAll(ROLE_SELECTOR));
    var fallback = Array.prototype.slice.call(document.querySelectorAll(FALLBACK_ROLE_SELECTOR));
    if (!raw.length) raw = raw.concat(fallback);


    // First remove nested role markers that belong to an already selected
    // message. Then count messages within each shared turn-level identity.
    var staged = [];
    var groupCounts = new Map();
    for (var i = 0; i < raw.length; i++) {
      var node = raw[i];
      var role = getRole(node);
      if (!role || !isVisible(node)) continue;
      var shell = messageShell(node);
      if (hasSameRoleAncestor(node, role, shell)) continue;
      var identity = identify(node, role, i, iteration);
      staged.push({ element: node, role: role, identity: identity });
      if (identity.groupScoped) {
        groupCounts.set(identity.id, (groupCounts.get(identity.id) || 0) + 1);
      }
    }

    var groupPositions = new Map();
    var seen = new Set();
    var result = [];
    for (var j = 0; j < staged.length; j++) {
      var candidate = staged[j];
      var identity = candidate.identity;
      if (identity.groupScoped) {
        var groupId = identity.id;
        var position = groupPositions.get(groupId) || 0;
        groupPositions.set(groupId, position + 1);
        identity.id = groupId + ":message:" + position;

        // A positional suffix prevents message loss, but it is not a true
        // per-message source ID. Keep such captures visibly partial when a
        // turn contains multiple messages with the same role.
        if ((groupCounts.get(groupId) || 0) > 1) identity.quality = "contextual";
      }
      var key = candidate.role + "|" + identity.id;
      if (seen.has(key)) continue;
      seen.add(key);
      result.push(candidate);
    }
    return result;
  }
  function selectContentRoot(node, role) {
    if (role === "user") {
      if (node.hasAttribute("data-user-message-bubble")) {
        return node.querySelector(".whitespace-pre-wrap,[data-message-content]") || node;
      }
      return node.querySelector('[data-user-message-bubble],[data-message-content],[data-testid="collapsible-user-message-content"],[data-testid*="user-message"],.whitespace-pre-wrap') || node;
    }
    var label = normalizeText(node.textContent);
    var labelOnly = /^(ChatGPT|Assistant) said\s*:?$/i.test(label) || node.matches(".sr-only");
    if (labelOnly) {
      var parent = node.parentElement;
      var root = node;
      while (parent && !parent.matches("main,body,html")) {
        root = parent;
        if (parent.matches('[data-turn-key],[data-turn-id],[data-testid^="conversation-turn"],article')) break;
        parent = parent.parentElement;
      }
      return root;
    }
    return node;
  }
  function cloneMessageHtml(candidate) {
    var contentRoot = candidate.listTurn ? candidate.element : selectContentRoot(candidate.element, candidate.role);
    if (!contentRoot || !contentRoot.cloneNode) return "";
    var clone = contentRoot.cloneNode(true);
    if (candidate.listTurn) clone.firstElementChild.remove();

    var discard = clone.querySelectorAll("script,style,noscript,template,iframe,nav,aside,footer,form,input,textarea,select,[hidden],[data-testid*='copy' i],[data-testid*='feedback' i],[data-testid*='regenerate' i],[data-testid*='share' i],[data-testid*='read-aloud' i],[aria-label*='Copy' i],[aria-label*='copied' i],[aria-label*='Read aloud' i],[aria-label*='Good response' i],[aria-label*='Bad response' i],[aria-label*='Regenerate' i],.turn-action-controls");
    Array.prototype.forEach.call(discard, function (element) { element.remove(); });

    var buttons = Array.prototype.slice.call(clone.querySelectorAll("button,[role='button']"));
    buttons.forEach(function (button) {
      var images = Array.prototype.slice.call(button.querySelectorAll("img"));
      var contentImage = images.some(function (img) {
        var width = img.naturalWidth || Number(img.getAttribute("width")) || img.clientWidth || 0;
        var height = img.naturalHeight || Number(img.getAttribute("height")) || img.clientHeight || 0;
        return Math.max(width, height) > 80;
      });
      if (contentImage) button.replaceWith.apply(button, Array.prototype.slice.call(button.childNodes));
      else button.remove();
    });

    var nested = Array.prototype.slice.call(clone.querySelectorAll("*"));
    nested.forEach(function (element) {
      if (element.getAttribute("aria-hidden") === "true"
        && !element.matches(".katex,.katex *,math,math *,svg")) {
        element.remove();
        return;
      }
      ["data-message-author-role","data-conversation-role","data-role","data-message-author","data-turn","data-user-message-bubble"]
        .forEach(function (attribute) { element.removeAttribute(attribute); });
    });
    return clone.innerHTML || "";
  }
  function createMessageRecord(candidate) {
    var html = cloneMessageHtml(candidate);
    if (!html.trim()) return null;
    var text = normalizeText(selectContentRoot(candidate.element, candidate.role).textContent);
    if (!text && !html.trim()) return null;
    return {
      id: candidate.identity.id,
      role: candidate.role,
      quality: candidate.identity.quality,
      ordinal: candidate.identity.ordinal,
      html: html,
      textLength: text.length,
      text: text
    };
  }
  function mergeOrder(current, snapshot) {
    if (!current.length) return snapshot.slice();
    if (!snapshot.length) return current.slice();
    var currentSet = new Set(current);
    var overlapIndex = -1;
    for (var i = 0; i < snapshot.length; i++) {
      if (currentSet.has(snapshot[i])) { overlapIndex = i; break; }
    }
    if (overlapIndex < 0) {
      return snapshot.filter(function (id) { return !currentSet.has(id); }).concat(current);
    }
    var overlapId = snapshot[overlapIndex];
    var next = current.slice();
    var overlapCurrentIndex = next.indexOf(overlapId);
    var before = snapshot.slice(0, overlapIndex).filter(function (id) { return !currentSet.has(id); });
    next.splice.apply(next, [overlapCurrentIndex, 0].concat(before));
    var nextSet = new Set(next);
    var cursor = next.indexOf(overlapId) + 1;
    snapshot.slice(overlapIndex + 1).forEach(function (id) {
      if (nextSet.has(id)) {
        var existingIndex = next.indexOf(id);
        if (existingIndex >= cursor) cursor = existingIndex + 1;
        return;
      }
      next.splice(cursor, 0, id);
      nextSet.add(id);
      cursor++;
    });
    return next;
  }
  function ordinalGaps(values) {
    var sorted = Array.from(new Set(values)).sort(function (a, b) { return a - b; });
    var gaps = [];
    for (var i = 1; i < sorted.length; i++) {
      if (sorted[i] > sorted[i - 1] + 1) gaps.push({ from: sorted[i - 1] + 1, to: sorted[i] - 1 });
    }
    return gaps;
  }
  function checkContinuity(previous, current) {
    if (!previous || !previous.ids.length || !current.ids.length) return { continuous: false, overlap: 0 };
    var previousSet = new Set(previous.ids);
    var overlap = current.ids.reduce(function (count, id) { return count + (previousSet.has(id) ? 1 : 0); }, 0);
    if (previous.allOrdinalsReliable && current.allOrdinalsReliable) {
      var gaps = ordinalGaps(previous.ordinals.concat(current.ordinals));
      return { continuous: gaps.length === 0, overlap: overlap, gaps: gaps };
    }
    return { continuous: overlap > 0, overlap: overlap, gaps: [] };
  }
  function scrollRange(element) {
    var height = Number(element.scrollHeight) || 0;
    var viewport = Number(element.clientHeight) || Number(window.innerHeight) || 720;
    return Math.max(0, height - viewport);
  }
  function usesNegativeScroll(element) {
    var original = element.scrollTop;
    element.scrollTop = -1;
    var negative = element.scrollTop < 0;
    element.scrollTop = original;
    return negative;
  }
  function scrollPosition(element, negative) {
    var range = scrollRange(element);
    var raw = element.scrollTop || 0;
    return Math.max(0, Math.min(range, negative ? range + raw : raw));
  }
  function setScrollPosition(element, position, negative) {
    var range = scrollRange(element);
    var next = Math.max(0, Math.min(range, position));
    element.scrollTop = negative ? next - range : next;
  }
  function canScroll(element) {
    if (!element || scrollRange(element) < 120) return false;
    var viewport = element.clientHeight || window.innerHeight || 720;
    if (viewport < 100) return false;
    var style;
    try { style = window.getComputedStyle(element); } catch (_) { style = null; }
    var overflow = style && /(auto|scroll)/.test(style.overflowY);
    var original = element.scrollTop;
    element.scrollTop = original < scrollRange(element) ? original + 1 : original - 1;
    var moved = Math.abs(element.scrollTop - original) > 0.5;
    element.scrollTop = original;
    return Boolean(overflow || moved);
  }
  function findScrollElement() {
    var nodes = discoverCandidates(0);
    var anchor = nodes[Math.floor(nodes.length / 2)];
    var current = anchor ? anchor.element.parentElement : document.querySelector("main");
    var narrow = null;
    while (current && current !== document.body && current !== document.documentElement) {
      if (canScroll(current)) {
        if ((current.clientWidth || window.innerWidth) >= Math.min(520, window.innerWidth * 0.55)) return current;
        if (!narrow) narrow = current;
      }
      current = current.parentElement;
    }
    if (narrow) return narrow;
    return document.scrollingElement || document.documentElement;
  }
  function fireScroll(element) {
    element.dispatchEvent(new Event("scroll", { bubbles: true }));
    if (element === document.scrollingElement || element === document.documentElement || element === document.body) {
      window.dispatchEvent(new Event("scroll"));
    }
  }
  function nodeTouchesConversationMessage(node) {
    if (!node) return false;
    var element = node.nodeType === 1 ? node : node.parentElement;
    if (!element) return false;
    if (typeof element.matches === "function" && element.matches(ROLE_SELECTOR + "," + LIST_TURN)) return true;
    if (typeof element.closest === "function" && element.closest(ROLE_SELECTOR + "," + LIST_TURN)) return true;
    return typeof element.querySelector === "function" && Boolean(element.querySelector(ROLE_SELECTOR + "," + LIST_TURN));
  }
  function mutationTouchesConversationMessage(mutation) {
    if (mutation.type === "attributes" || mutation.type === "characterData") {
      return nodeTouchesConversationMessage(mutation.target);
    }
    if (mutation.type !== "childList") return false;
    if (nodeTouchesConversationMessage(mutation.target)) return true;
    var changedNodes = Array.prototype.slice.call(mutation.addedNodes)
      .concat(Array.prototype.slice.call(mutation.removedNodes));
    return changedNodes.some(nodeTouchesConversationMessage);
  }
  function waitForMutationQuiet(root, timeoutMs, requestedQuietMs) {
    return new Promise(function (resolve) {
      var quietMs = typeof requestedQuietMs === "number" && Number.isFinite(requestedQuietMs)
        ? Math.max(0, requestedQuietMs) : MUTATION_QUIET_MS;
      if (!window.MutationObserver || !root) {
        window.setTimeout(function () { resolve(false); }, timeoutMs + quietMs);
        return;
      }

      var finished = false;
      var changed = false;
      var quietTimer = null;
      var firstMutationTimer = null;
      var hardTimer = null;
      var observer = null;
      function finish() {
        if (finished) return;
        finished = true;
        if (observer) observer.disconnect();
        if (quietTimer !== null) window.clearTimeout(quietTimer);
        if (firstMutationTimer !== null) window.clearTimeout(firstMutationTimer);
        if (hardTimer !== null) window.clearTimeout(hardTimer);
        resolve(changed);
      }

      observer = new MutationObserver(function (mutations) {
        if (finished || !mutations.some(mutationTouchesConversationMessage)) return;
        changed = true;
        if (firstMutationTimer !== null) {
          window.clearTimeout(firstMutationTimer);
          firstMutationTimer = null;
        }
        if (quietTimer !== null) window.clearTimeout(quietTimer);
        quietTimer = window.setTimeout(finish, quietMs);
      });
      observer.observe(root, {
        childList: true,
        subtree: true,
        attributes: true,
        characterData: true,
        attributeFilter: ["data-message-author-role","data-conversation-role","data-role","data-turn-key","data-turn-id","data-message-id","data-message-uuid","data-testid","hidden","aria-hidden"]
      });

      // No conversation mutation: preserve the original bounded wait. After a
      // mutation, require a quiet window, but cap the full wait at timeout+quiet.
      firstMutationTimer = window.setTimeout(function () {
        if (!changed) finish();
      }, timeoutMs);
      hardTimer = window.setTimeout(finish, timeoutMs + quietMs);
    });
  }
  function wait(ms) {
    return new Promise(function (resolve) { window.setTimeout(resolve, ms); });
  }
  function viewportTop(element) {
    if (element === document.scrollingElement || element === document.documentElement || element === document.body) return 0;
    return element.getBoundingClientRect().top;
  }
  function currentVisibleAnchor(element, negative) {
    var top = viewportTop(element);
    var bottom = top + (element.clientHeight || window.innerHeight || 720);
    var candidates = discoverCandidates(0);
    var best = null;
    var bestDistance = Infinity;
    candidates.forEach(function (candidate) {
      if (candidate.identity.quality !== "strong") return;
      var rect = candidate.element.getBoundingClientRect();
      if (rect.bottom <= top || rect.top >= bottom) return;
      var distance = Math.abs(rect.top - top);
      if (distance < bestDistance) {
        bestDistance = distance;
        best = { id: candidate.identity.id, offset: rect.top - top };
      }
    });
    return {
      position: scrollPosition(element, negative),
      range: scrollRange(element),
      bottomOffset: Math.max(0, scrollRange(element) - scrollPosition(element, negative)),
      anchor: best
    };
  }
  function restoreScroll(element, negative, point) {
    if (!element || !element.isConnected) return Promise.resolve();
    var range = scrollRange(element);
    var target = Math.min(point.position, range);
    if (point.bottomOffset <= Math.max((element.clientHeight || window.innerHeight || 720) * 1.5, 800)) {
      target = Math.max(0, range - point.bottomOffset);
    } else if (point.range > 0 && range > 0 && point.position > range) {
      target = Math.min(range, (point.position / point.range) * range);
    }
    var pending = waitForMutationQuiet(element, 260, 50);
    setScrollPosition(element, target, negative);
    fireScroll(element);
    return pending.then(function () { return wait(50); }).then(function () {
      if (!point.anchor) return;
      var top = viewportTop(element);
      var candidates = discoverCandidates(0);
      var match = candidates.find(function (candidate) { return candidate.identity.id === point.anchor.id; });
      if (!match) return;
      var currentOffset = match.element.getBoundingClientRect().top - top;
      var position = scrollPosition(element, negative) + currentOffset - point.anchor.offset;
      setScrollPosition(element, position, negative);
      fireScroll(element);
    });
  }
  function isStreaming() {
    return Array.prototype.some.call(document.querySelectorAll(STREAMING_SELECTOR), isVisible);
  }
  function createPanel() {
    var panel = document.createElement("div");
    panel.id = "chatpdf-full-capture-panel";
    panel.style.cssText = "position:fixed;z-index:2147483647;right:18px;top:18px;width:min(360px,calc(100vw - 36px));padding:16px;border:1px solid #4b5563;border-radius:14px;background:#111827;color:#f9fafb;font:13px/1.5 system-ui,sans-serif;box-shadow:0 12px 36px rgba(0,0,0,.38)";
    var heading = document.createElement("div");
    heading.textContent = "ChatGPT conversation capture";
    heading.style.cssText = "font-weight:700;font-size:14px;margin-bottom:8px";
    var status = document.createElement("div");
    status.id = "chatpdf-capture-status";
    status.textContent = "Preparing the conversation...";
    status.style.cssText = "white-space:pre-wrap;overflow-wrap:anywhere;margin-bottom:10px;color:#d1d5db";
    var progress = document.createElement("div");
    progress.id = "chatpdf-capture-progress";
    progress.style.cssText = "height:5px;border-radius:4px;background:#374151;overflow:hidden;margin:10px 0";
    var bar = document.createElement("div");
    bar.style.cssText = "height:100%;width:0;background:#34d399;transition:width .15s";
    progress.appendChild(bar);
    var actions = document.createElement("div");
    actions.style.cssText = "display:flex;gap:8px;flex-wrap:wrap";
    var cancel = document.createElement("button");
    cancel.id = "chatpdf-capture-cancel";
    cancel.type = "button";
    cancel.textContent = "Cancel scan";
    cancel.style.cssText = "border:1px solid #6b7280;border-radius:8px;padding:7px 10px;background:#374151;color:#fff;cursor:pointer";
    var copy = document.createElement("button");
    copy.id = "chatpdf-capture-copy";
    copy.type = "button";
    copy.textContent = "Copy captured HTML";
    copy.hidden = true;
    copy.style.cssText = "border:0;border-radius:8px;padding:7px 10px;background:#059669;color:#fff;font-weight:700;cursor:pointer";
    var close = document.createElement("button");
    close.type = "button";
    close.textContent = "Close";
    close.hidden = true;
    close.style.cssText = "border:1px solid #6b7280;border-radius:8px;padding:7px 10px;background:#374151;color:#fff;cursor:pointer";
    var download = document.createElement("a");
    download.id = "chatpdf-capture-download";
    download.textContent = "Download HTML fallback";
    download.hidden = true;
    download.style.cssText = "color:#a7f3d0;text-decoration:underline;padding:7px 2px";
    actions.append(cancel, copy, download, close);
    panel.append(heading, status, progress, actions);
    document.body.appendChild(panel);
    return { panel: panel, status: status, bar: bar, cancel: cancel, copy: copy, close: close, download: download };
  }

  if (location.hostname !== "chatgpt.com" || !SHARE_PATH.test(location.pathname)) {
    alert("ChatGPT capture: open a public shared conversation (/share/...) first.");
    return;
  }
  var sourceUrl = location.origin + location.pathname.replace(/\/$/, "");
  var title = document.title.replace(/\s*[|–—-]\s*ChatGPT\s*$/i, "").trim() || "ChatGPT Conversation";
  var mobileCaptureWarning = "";
  var mobileScript = document.querySelector("script#__WEB_MOBILE_DATA__");
  var mobileJson = mobileScript ? (mobileScript.textContent || "") : "";
  if (mobileJson) {
    var mobilePayload;
    try {
      mobilePayload = JSON.parse(mobileJson);
    } catch (_) {
      mobileCaptureWarning = "The embedded transcript was malformed; trying rendered-message capture instead.";
    }

    var mobileProtocol = mobilePayload && mobilePayload.conversationSourceProtocol;
    var supportedMobileProtocol = mobileProtocol === "2" || mobileProtocol === 2;
    if (typeof mobilePayload === "undefined") {
      // JSON parsing already set a precise malformed-payload warning above.
    } else if (!mobilePayload || typeof mobilePayload !== "object" || Array.isArray(mobilePayload)) {
      mobileCaptureWarning = "The embedded transcript is not a recognized data object; trying rendered-message capture instead.";
    } else if (!supportedMobileProtocol) {
      mobileCaptureWarning = "The embedded transcript protocol is unsupported; trying rendered-message capture instead.";
    } else if (supportedMobileProtocol && mobilePayload.kind === "not_found") {
      var failedStatus = mobilePayload.failedEntity && mobilePayload.failedEntity.status;
      alert(failedStatus >= 500
        ? "ChatGPT did not return this transcript (upstream HTTP " + failedStatus + "). Try a ChatGPT data export."
        : "ChatGPT could not find this shared conversation. It may be deleted, unshared, or restricted.");
      return;
    } else if (supportedMobileProtocol && mobilePayload.kind === "conversation") {
      var mobileConversation = mobilePayload.conversation;
      var mobileMessages = mobileConversation && mobileConversation.messages;
      var validMobileMessages = Array.isArray(mobileMessages)
        && mobileMessages.length > 0
        && mobileMessages.length <= MAX_MESSAGES
        && mobileMessages.every(isSupportedMobileMessage);

      if (validMobileMessages) {
        var safeJson = mobileJson.replace(/<\/script/gi, "<\\/script");
        var mobileTitle = mobileConversation && typeof mobileConversation.title === "string"
          ? mobileConversation.title : title;
        var mobileHtml = "<!doctype html><html><head><meta charset='utf-8'><title>" + escapeHtml(mobileTitle)
          + "</title><meta name='chatpdf-capture-source' content='" + escapeHtml(sourceUrl)
          + "'></head><body><script id='__WEB_MOBILE_DATA__' type='application/json'>" + safeJson
          + "</script></body></html>";
        if (new TextEncoder().encode(mobileHtml).length <= MAX_HTML_BYTES) {
          try {
            if (!navigator.clipboard || typeof navigator.clipboard.writeText !== "function") {
              throw new Error("Clipboard writing is unavailable.");
            }
            await navigator.clipboard.writeText(mobileHtml);
            alert("Copied the embedded ChatGPT transcript (" + mobileMessages.length + " messages). Return to your PDF website and click Import captured conversation.");
          } catch (_) {
            if (!showHtmlDownloadFallback(mobileHtml)) {
              alert("Clipboard access and the local download fallback were blocked. Allow file downloads or use a ChatGPT data export.");
            }
          }
          return;
        }
        mobileCaptureWarning = "The embedded transcript exceeds 8 MB; trying bounded rendered-message capture instead.";
      } else {
        mobileCaptureWarning = "The embedded conversation uses an unsupported or incomplete message schema; trying rendered-message capture instead.";
      }
    } else if (supportedMobileProtocol) {
      mobileCaptureWarning = "The embedded response type is unsupported; trying rendered-message capture instead.";
    }
  }
  if (isStreaming()) {
    alert("ChatGPT capture: ChatGPT is still generating. Wait for generation to finish, then run capture again.");
    return;
  }
  if (discoverCandidates(0).length === 0) {
    alert("ChatGPT capture: no semantic conversation messages were found on this page."
      + (mobileCaptureWarning ? "\n" + mobileCaptureWarning : ""));
    return;
  }

  var panel = createPanel();
  var cancelled = false;
  var stopReason = null;
  var iteration = 0;
  var noProgress = 0;
  var topStability = 0;
  var tailStability = 0;
  var gapsDetected = 0;
  var gapsRecovered = 0;
  var unresolvedGaps = 0;
  var continuityVerified = true;
  var verifiedBeginning = false;
  var verifiedEnd = false;
  var beginningEvidence = null;
  var duplicateCandidatesSkipped = 0;
  var previousBatch = null;
  var tailIds = [];
  var recoveryTarget = null;
  var messageStore = new Map();
  var observedIds = new Set();
  var order = [];
  var state = { totalBytes: 0 };
  var started = performance.now();
  var capturedIdentity = location.origin + location.pathname + location.search;
  var scrollElement = null;
  var negativeScroll = false;
  var restorePoint = null;
  var finalHtml = "";

  panel.cancel.addEventListener("click", function () { cancelled = true; panel.cancel.disabled = true; panel.status.textContent = "Finishing the current viewport, then restoring your original position..."; });
  panel.close.addEventListener("click", function () {
    panel.panel.remove();
    if (panel.download.href && panel.download.href.indexOf("blob:") === 0) URL.revokeObjectURL(panel.download.href);
  });
  panel.copy.addEventListener("click", async function () {
    try {
      await navigator.clipboard.writeText(finalHtml);
      panel.status.textContent = "Copied " + messageStore.size + " messages. Return to the PDF website and select Import captured conversation.";
      panel.copy.disabled = true;
      panel.copy.textContent = "Copied";
    } catch (_) {
      panel.status.textContent = "Clipboard access was blocked. Use Download HTML fallback, then import the saved file on the PDF website.";
      panel.download.hidden = false;
    }
  });

  function updatePanel(phase) {
    var elapsed = Math.round((performance.now() - started) / 1000);
    panel.status.textContent = (mobileCaptureWarning ? mobileCaptureWarning + "\n" : "") + phase + "\n"
      + messageStore.size + " captured messages · " + iteration + " scroll passes · "
      + elapsed + "s elapsed\n"
      + "Top stability: " + topStability + "/" + REQUIRED_TOP_PASSES
      + " · Tail stability: " + tailStability + "/" + REQUIRED_TAIL_PASSES
      + " · Suspected gaps: " + gapsDetected;
    var range = scrollElement ? scrollRange(scrollElement) : 0;
    var position = scrollElement ? scrollPosition(scrollElement, negativeScroll) : 0;
    panel.bar.style.width = (range > 0 ? Math.max(0, Math.min(100, (1 - position / range) * 100)) : 100) + "%";
  }
  function assertCaptureCanContinue() {
    if (stopReason) return false;
    if (cancelled) { stopReason = "user-cancelled"; return false; }
    if (location.origin + location.pathname + location.search !== capturedIdentity) { stopReason = "page-changed"; return false; }
    if (isStreaming()) { stopReason = "streaming-started"; return false; }
    if (!scrollElement || !scrollElement.isConnected) { stopReason = "scroll-container-lost"; return false; }
    if (performance.now() - started >= MAX_DURATION_MS) { stopReason = "timeout"; return false; }
    if (messageStore.size >= MAX_MESSAGES || state.totalBytes >= MAX_HTML_BYTES) { stopReason = "load-limit"; return false; }
    return true;
  }
  function captureSnapshot() {
    var candidates = discoverCandidates(iteration);
    var ids = [];
    var ordinals = [];
    var allOrdinalsReliable = candidates.length > 0;
    var added = 0;
    var updated = 0;
    var skipped = 0;
    for (var i = 0; i < candidates.length; i++) {
      var candidate = candidates[i];
      var record = createMessageRecord(candidate);
      if (!record) { skipped++; continue; }
      if (record.quality === "contextual") allOrdinalsReliable = false;
      if (record.ordinal === undefined) allOrdinalsReliable = false;
      else ordinals.push(record.ordinal);
      var previous = messageStore.get(record.id);
      if (previous) {
        if (record.textLength > previous.textLength || (record.textLength === previous.textLength && record.html.length > previous.html.length)) {
          if (previous.textLength > record.textLength && previous.text.indexOf(record.text) >= 0) {
            skipped++;
          } else {
            var nextBytes = new TextEncoder().encode(record.html).length;
            var delta = nextBytes - previous.bytes;
            if (state.totalBytes + delta > MAX_HTML_BYTES) { stopReason = "load-limit"; break; }
            record.bytes = nextBytes;
            messageStore.set(record.id, record);
            state.totalBytes += delta;
            updated++;
          }
        } else skipped++;
      } else {
        var bytes = new TextEncoder().encode(record.html).length;
        if (messageStore.size >= MAX_MESSAGES || state.totalBytes + bytes > MAX_HTML_BYTES) {
          stopReason = "load-limit";
          break;
        }
        record.bytes = bytes;
        messageStore.set(record.id, record);
        state.totalBytes += bytes;
        added++;
      }
      ids.push(record.id);
      observedIds.add(record.id);
    }
    duplicateCandidatesSkipped += skipped;
    order = mergeOrder(order, ids);
    return {
      added: added,
      updated: updated,
      skipped: skipped,
      snapshot: {
        ids: ids,
        ordinals: ordinals,
        allOrdinalsReliable: allOrdinalsReliable && ordinals.length === candidates.length
      },
      oldestId: ids[0],
      newestId: ids[ids.length - 1]
    };
  }
  function waitAndSettle(position, timeout, settle) {
    var quietWindow = Math.max(settle, MUTATION_QUIET_MS);
    var pending = waitForMutationQuiet(scrollElement, timeout, quietWindow);
    setScrollPosition(scrollElement, position, negativeScroll);
    fireScroll(scrollElement);
    return pending;
  }
  function finishHtml() {
    var messages = order.map(function (id) { return messageStore.get(id); }).filter(Boolean);
    if (messages.length && messages.every(function (message) { return message.ordinal !== undefined; })) {
      messages = messages.map(function (message, index) { return { message: message, index: index }; })
        .sort(function (a, b) { return a.message.ordinal - b.message.ordinal || a.index - b.index; })
        .map(function (item) { return item.message; });
    }
    var identityReliable = messages.length > 0 && messages.every(function (message) { return message.quality === "strong"; });
    var missingObserved = Array.from(observedIds).some(function (id) { return order.indexOf(id) < 0; });
    if (missingObserved) { continuityVerified = false; unresolvedGaps = Math.max(1, unresolvedGaps); stopReason = stopReason || "unresolved-gap"; }
    var startsAfterZero = messages.length > 0
      && messages.every(function (message) { return message.ordinal !== undefined; })
      && Math.min.apply(Math, messages.map(function (message) { return message.ordinal; })) > 0;
    var finalGaps = messages.every(function (message) { return message.ordinal !== undefined; })
      ? ordinalGaps(messages.map(function (message) { return message.ordinal; })) : [];
    if (startsAfterZero || finalGaps.length) { continuityVerified = false; unresolvedGaps = Math.max(unresolvedGaps, finalGaps.length || 1); }
    if (!identityReliable) { continuityVerified = false; stopReason = stopReason || "identity-conflict"; }
    if (unresolvedGaps) { continuityVerified = false; stopReason = stopReason || "unresolved-gap"; }
    verifiedEnd = verifiedEnd && tailIds.every(function (id) { return messageStore.has(id) && order.indexOf(id) >= 0; });
    if (!verifiedEnd) stopReason = stopReason || "tail-missing";
    if (!verifiedBeginning) stopReason = stopReason || (continuityVerified ? "continuity-unverified" : "unresolved-gap");
    var complete = verifiedBeginning && verifiedEnd && continuityVerified && unresolvedGaps === 0 && !stopReason;
    var diagnostics = {
      state: complete ? "complete" : "known-partial",
      reason: complete ? undefined : (stopReason === "capture-error" ? "unknown" : (stopReason || "continuity-unverified")),
      iterations: iteration,
      collectedMessages: messages.length,
      elapsedMs: Math.round(performance.now() - started),
      noProgressPasses: noProgress,
      topStabilityPasses: topStability,
      tailStabilityPasses: tailStability,
      reachedBeginning: verifiedBeginning,
      verifiedBeginning: verifiedBeginning,
      verifiedEnd: verifiedEnd,
      continuityVerified: continuityVerified,
      beginningEvidence: beginningEvidence || undefined,
      gapsDetected: gapsDetected,
      gapsRecovered: gapsRecovered,
      unresolvedGaps: unresolvedGaps,
      uniqueParsedMessages: messageStore.size,
      duplicateCandidatesSkipped: duplicateCandidatesSkipped,
      oldestMessageId: messages[0] && messages[0].id,
      newestMessageId: messages[messages.length - 1] && messages[messages.length - 1].id,
      scrollRangePx: Math.round(scrollRange(scrollElement)),
      scrollPositionPx: Math.round(scrollPosition(scrollElement, negativeScroll)),
      scrollCoordinateMode: negativeScroll ? "negative" : "standard"
    };
    var mainHtml = messages.map(function (message) {
      var attributes = ' data-message-author-role="' + message.role + '"';
      if (message.quality === "strong") attributes += ' data-message-id="' + escapeHtml(message.id) + '"';
      if (message.ordinal !== undefined) attributes += ' data-testid="conversation-turn-' + message.ordinal + '"';
      return "<article" + attributes + ">" + message.html + "</article>";
    }).join("");
    var encodedDiagnostics = encodeURIComponent(JSON.stringify(diagnostics));
    var docHtml = "<!doctype html><html><head><meta charset='utf-8'><title>" + escapeHtml(title)
      + "</title><meta name='chatpdf-capture-source' content='" + escapeHtml(sourceUrl)
      + "'><meta name='chatpdf-capture-diagnostics' content='" + encodedDiagnostics
      + "'></head><body><main>" + mainHtml + "</main></body></html>";
    if (new TextEncoder().encode(docHtml).length > MAX_HTML_BYTES) {
      throw new Error("Captured HTML exceeded the 8 MB final-document limit.");
    }
    finalHtml = docHtml;
    panel.cancel.hidden = true;
    panel.copy.hidden = false;
    panel.close.hidden = false;
    panel.download.hidden = false;
    var blobUrl = URL.createObjectURL(new Blob([docHtml], { type: "text/html;charset=utf-8" }));
    panel.download.href = blobUrl;
    panel.download.download = "chatgpt-conversation-capture.html";
    panel.status.textContent = (mobileCaptureWarning ? mobileCaptureWarning + "\n" : "")
      + (complete ? "Full history verified." : "Partial capture — review the warning.")
      + "\n" + messages.length + " messages · " + iteration + " scroll passes."
      + (stopReason ? "\nReason: " + stopReason : "")
      + (finalGaps.length ? "\nOrdinal gaps: " + finalGaps.map(function (gap) { return gap.from + "–" + gap.to; }).join(", ") : "")
      + "\nYour original scroll position has been restored.";
    panel.bar.style.width = "100%";
  }

  try {
    scrollElement = findScrollElement();
    if (!scrollElement || !scrollElement.isConnected) throw new Error("The conversation scroll container could not be found.");
    negativeScroll = usesNegativeScroll(scrollElement);
    restorePoint = currentVisibleAnchor(scrollElement, negativeScroll);

    var latest = captureSnapshot();
    updatePanel("Checking the newest messages...");
    var newestBefore = latest.newestId;
    while (tailStability < REQUIRED_TAIL_PASSES && assertCaptureCanContinue()) {
      iteration++;
      var targetBottom = scrollRange(scrollElement);
      await waitAndSettle(targetBottom, 280, SETTLE_MS);
      if (!assertCaptureCanContinue()) break;
      latest = captureSnapshot();
      var atBottom = Math.max(0, scrollRange(scrollElement) - scrollPosition(scrollElement, negativeScroll)) <= BOTTOM_TOLERANCE;
      if (atBottom && latest.added === 0 && latest.updated === 0 && latest.newestId === newestBefore) tailStability++;
      else tailStability = 0;
      newestBefore = latest.newestId;
      updatePanel("Checking the newest messages...");
    }
    tailIds = latest.snapshot.ids.slice();
    verifiedEnd = tailStability >= REQUIRED_TAIL_PASSES && tailIds.length > 0;
    order = tailIds.slice();
    previousBatch = latest.snapshot;

    var adaptiveWait = 0;
    while (!stopReason && !verifiedBeginning && assertCaptureCanContinue()) {
      iteration++;
      var topBefore = scrollPosition(scrollElement, negativeScroll);
      var oldestBefore = order[0];
      var heightBefore = scrollElement.scrollHeight;
      if (topBefore <= TOP_TOLERANCE) {
        if (recoveryTarget) {
          stopReason = "unresolved-gap";
          continuityVerified = false;
          unresolvedGaps = Math.max(1, unresolvedGaps);
          break;
        }
        var topWait = topStability === 0 ? 650 : (topStability === 1 ? 1000 : 1500);
        await waitForMutationQuiet(scrollElement, topWait, MUTATION_QUIET_MS);
        if (!assertCaptureCanContinue()) break;
        latest = captureSnapshot();
        var atTop = scrollPosition(scrollElement, negativeScroll) <= TOP_TOLERANCE;
        var stableOldest = oldestBefore === order[0];
        var stableHeight = Math.abs(scrollElement.scrollHeight - heightBefore) <= 2;
        if (atTop && latest.added === 0 && latest.updated === 0 && stableOldest && stableHeight) topStability++;
        else topStability = 0;
        if (topStability >= REQUIRED_TOP_PASSES) {
          verifiedBeginning = true;
          beginningEvidence = messagesHaveZeroOrdinal() ? "turn-ordinal" : "stable-top";
        }
        updatePanel("Verifying the beginning of the conversation...");
        continue;
      }

      var viewportHeight = scrollElement.clientHeight || window.innerHeight || 720;
      var mode = recoveryTarget ? "recovery" : "turbo";
      var ratio = mode === "recovery" ? RECOVERY_RATIO : FAST_RATIO;
      var requestedTop = Math.max(0, topBefore - viewportHeight * ratio);
      var waitTime = mode === "recovery"
        ? RECOVERY_WAIT
        : FAST_WAITS[Math.min(adaptiveWait, FAST_WAITS.length - 1)];
      updatePanel(mode === "recovery" ? "Recovering a possible gap with smaller overlapping steps..." : "Loading older messages...");
      await waitAndSettle(requestedTop, waitTime, mode === "recovery" ? 140 : SETTLE_MS);
      if (!assertCaptureCanContinue()) break;
      latest = captureSnapshot();
      var continuity = checkContinuity(previousBatch, latest.snapshot);
      var moved = Math.abs(scrollPosition(scrollElement, negativeScroll) - topBefore) > TOP_TOLERANCE;
      var meaningful = latest.added > 0 || latest.updated > 0 || oldestBefore !== order[0];

      if (mode === "turbo" && !continuity.continuous) {
        gapsDetected++;
        unresolvedGaps = Math.max(1, unresolvedGaps);
        continuityVerified = false;
        recoveryTarget = latest.snapshot;
        adaptiveWait = Math.min(adaptiveWait + 1, FAST_WAITS.length - 1);
        await waitAndSettle(topBefore, RECOVERY_WAIT, 100);
        if (!assertCaptureCanContinue()) break;
        captureSnapshot();
        updatePanel("Gap suspected. Rolling back and retrying with smaller overlapping steps...");
        continue;
      }

      if (mode === "recovery") {
        if (continuity.continuous) {
          previousBatch = latest.snapshot;
          noProgress = 0;
          var bridge = checkContinuity(latest.snapshot, recoveryTarget);
          if (bridge.continuous) {
            gapsRecovered++;
            unresolvedGaps = Math.max(0, unresolvedGaps - 1);
            continuityVerified = unresolvedGaps === 0;
            recoveryTarget = null;
            adaptiveWait = 0;
          }
        } else {
          noProgress = meaningful ? 0 : noProgress + 1;
        }
      } else {
        previousBatch = latest.snapshot;
        adaptiveWait = continuity.continuous ? 0 : Math.min(adaptiveWait + 1, FAST_WAITS.length - 1);
        noProgress = meaningful || moved ? 0 : noProgress + 1;
      }

      var movedAfter = Math.abs(scrollPosition(scrollElement, negativeScroll) - topBefore) > TOP_TOLERANCE;
      if (mode === "recovery" && (meaningful || moved || movedAfter)) noProgress = 0;
      if (noProgress >= NO_PROGRESS_LIMIT && scrollPosition(scrollElement, negativeScroll) > TOP_TOLERANCE) {
        stopReason = recoveryTarget ? "unresolved-gap" : "no-progress";
        if (recoveryTarget) {
          continuityVerified = false;
          unresolvedGaps = Math.max(1, unresolvedGaps);
        }
      }
    }

    if (!stopReason && !verifiedBeginning && topStability < REQUIRED_TOP_PASSES) {
      stopReason = cancelled ? "user-cancelled" : "continuity-unverified";
    }
  } catch (error) {
    stopReason = stopReason || "capture-error";
    panel.status.textContent = "Capture stopped: " + (error && error.message ? error.message : String(error));
  } finally {
    if (scrollElement && restorePoint) {
      try { await restoreScroll(scrollElement, negativeScroll, restorePoint); } catch (_) { /* best-effort restoration */ }
    }
    if (!finalHtml && messageStore.size) {
      try { finishHtml(); }
      catch (error) {
        panel.status.textContent = "Could not assemble the captured HTML: " + (error && error.message ? error.message : String(error));
        panel.cancel.hidden = true;
        panel.close.hidden = false;
      }
    } else if (!messageStore.size) {
      panel.status.textContent = (mobileCaptureWarning ? mobileCaptureWarning + "\n" : "")
        + "No message content could be captured. Try again after the conversation finishes loading, or use a ChatGPT data export.";
      panel.cancel.hidden = true;
      panel.close.hidden = false;
    }
  }

  function messagesHaveZeroOrdinal() {
    if (!messageStore.size) return false;
    var records = Array.from(messageStore.values());
    return records.every(function (message) { return message.ordinal !== undefined; })
      && Math.min.apply(Math, records.map(function (message) { return message.ordinal; })) === 0;
  }
})();`;

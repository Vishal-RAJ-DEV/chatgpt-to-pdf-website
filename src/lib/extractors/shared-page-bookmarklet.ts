/**
 * Browser-side capture helper for user-opened ChatGPT share pages.
 *
 * This runs only when the user activates the bookmarklet on chatgpt.com.
 * It does not fetch remote content, read cookies, or contact our servers.
 * When present, the embedded mobile conversation payload is copied as inert
 * JSON for local parsing; otherwise the currently mounted DOM is captured.
 */
export const CHATGPT_CAPTURE_BOOKMARKLET = `javascript:(async function(){
  try {
    if (location.hostname !== "chatgpt.com" || !/^\\/share\\/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\\/?$/i.test(location.pathname)) {
      throw new Error("Open a ChatGPT shared conversation (/share/...) first.");
    }
    const safeTitle = document.title.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    const source = location.origin + location.pathname;
    const mobileScript = document.querySelector("script#__WEB_MOBILE_DATA__");
    const mobileJson = mobileScript ? (mobileScript.textContent || "") : "";
    let html;
    let copiedCount = 0;
    if (mobileJson) {
      let payload;
      try { payload = JSON.parse(mobileJson); } catch { throw new Error("The embedded conversation payload is malformed."); }
      const messages = payload && payload.conversation && payload.conversation.messages;
      copiedCount = Array.isArray(messages) ? messages.length : 0;
      const safeJson = mobileJson.replace(/<\\/script/gi, "<\\\\/script");
      html = "<!doctype html><html><head><title>" + safeTitle + "</title><meta name='chatpdf-capture-source' content='" + source + "'></head><body><script id='__WEB_MOBILE_DATA__' type='application/json'>" + safeJson + "</script></body></html>";
    } else {
      const root = document.querySelector("main") || document.querySelector("[role=main]") || document.body;
      if (!root) throw new Error("The shared conversation has not loaded.");
      const clone = root.cloneNode(true);
      clone.querySelectorAll("script,style,noscript,template,iframe,form,button,input,textarea,select,nav,aside,footer").forEach(node => node.remove());
      const markers = clone.querySelectorAll('[data-message-author-role="user"],[data-message-author-role="assistant"],[data-user-message-bubble],[data-conversation-role="user"],[data-conversation-role="assistant"],[data-role="user"],[data-role="assistant"]');
      copiedCount = markers.length;
      if (!copiedCount) throw new Error("No visible message markers or embedded conversation payload were found. Let the share page finish loading, then try again.");
      html = "<!doctype html><html><head><title>" + safeTitle + "</title><meta name='chatpdf-capture-source' content='" + source + "'></head><body>" + clone.outerHTML + "</body></html>";
    }
    if (html.length > 8000000) throw new Error("The captured page exceeds the 8 MB local import limit. Use the extension or a ChatGPT data export.");
    if (!navigator.clipboard || !navigator.clipboard.writeText) throw new Error("Clipboard writing is unavailable in this browser.");
    await navigator.clipboard.writeText(html);
    alert(mobileJson
      ? "Copied the embedded conversation payload (" + copiedCount + " messages). Return to your PDF website and click Import captured conversation."
      : "Copied " + copiedCount + " message markers from the visible DOM. Return to your PDF website and click Import captured conversation. This snapshot may be partial if older messages were not mounted.");
  } catch (error) {
    alert("ChatGPT capture: " + (error && error.message ? error.message : String(error)));
  }
})()`;

/** Clear instructions for browsers that prevent direct clipboard reading. */
export const CAPTURE_HELP =
  "If clipboard access is denied, paste the captured HTML in Advanced: extract from a saved HTML sample.";

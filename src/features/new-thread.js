import {
  findExitSearchButton,
  findNewThreadControl,
  findOpenSidebarButton,
  findPromptInput,
  findVisibleSidebarElement,
  focusElement,
  isAiModePage,
  toPageOptions,
} from '../lib/dom.js';

export const NEW_THREAD_FEATURE_ID = 'new-thread';

const PENDING_NEW_THREAD_TIMEOUT_MS = 2500;

function isCtrlOrCmdShiftO(event) {
  if (!event || event.altKey || !event.shiftKey) return false;
  if (event.ctrlKey === event.metaKey) return false;
  if (event.isComposing || event.keyCode === 229) return false;
  const keyMatch = typeof event.key === 'string' && event.key.toLowerCase() === 'o';
  const codeMatch = event.code === 'KeyO';
  return keyMatch || codeMatch;
}

export function findNewThreadButton(doc = document) {
  const control = findNewThreadControl(doc);
  return control && !control.disabled ? control.element : null;
}

export function createNewThreadFeature({ doc = document, observe = true } = {}) {
  const view = doc.defaultView || null;
  const keyTarget = view || doc;

  let pendingNewThread = false;
  let pendingTimer = null;
  let pendingObserver = null;

  function stopEvent(event) {
    event.preventDefault();
    event.stopPropagation();
    if (typeof event.stopImmediatePropagation === 'function') {
      event.stopImmediatePropagation();
    }
  }

  function clearPendingNewThread() {
    pendingNewThread = false;
    if (pendingTimer !== null) {
      clearTimeout(pendingTimer);
      pendingTimer = null;
    }
    if (pendingObserver) {
      pendingObserver.disconnect();
      pendingObserver = null;
    }
  }

  function activateControl(control) {
    if (!control) return false;
    if (!control.disabled && typeof control.element.click === 'function') {
      control.element.click();
      return true;
    }
    const prompt = findPromptInput(doc);
    if (prompt) {
      focusElement(prompt, doc);
    }
    return true;
  }

  function advancePendingNewThread() {
    if (!pendingNewThread) return;
    if (!isAiModePage(doc)) {
      clearPendingNewThread();
      return;
    }
    const control = findNewThreadControl(doc);
    if (!control) return;
    clearPendingNewThread();
    activateControl(control);
  }

  function armPendingNewThread() {
    clearPendingNewThread();
    pendingNewThread = true;

    const MutationObserverCtor =
      typeof MutationObserver === 'function' ? MutationObserver : view?.MutationObserver || null;
    const root = doc.body || doc.documentElement;
    if (observe && MutationObserverCtor && root) {
      pendingObserver = new MutationObserverCtor(() => {
        advancePendingNewThread();
      });
      const opts = { childList: true, subtree: true, attributes: true };
      try {
        pendingObserver.observe(root, toPageOptions(opts, doc));
      } catch {
        pendingObserver.observe(root, opts);
      }
    }

    pendingTimer = setTimeout(() => {
      clearPendingNewThread();
    }, PENDING_NEW_THREAD_TIMEOUT_MS);
  }

  function handleKeyDown(event) {
    if (!isCtrlOrCmdShiftO(event)) return;
    if (!isAiModePage(doc)) return;

    const control = findNewThreadControl(doc);
    if (control) {
      stopEvent(event);
      if (!event.repeat) {
        clearPendingNewThread();
        activateControl(control);
      }
      return;
    }

    const sidebar = findVisibleSidebarElement(doc);
    const exitSearchBtn = sidebar ? findExitSearchButton(sidebar) : null;
    if (exitSearchBtn && typeof exitSearchBtn.click === 'function') {
      stopEvent(event);
      if (!event.repeat) {
        armPendingNewThread();
        exitSearchBtn.click();
        advancePendingNewThread();
      }
      return;
    }

    const openSidebarBtn = !sidebar ? findOpenSidebarButton(doc) : null;
    if (openSidebarBtn && typeof openSidebarBtn.click === 'function') {
      stopEvent(event);
      if (!event.repeat) {
        armPendingNewThread();
        openSidebarBtn.click();
        advancePendingNewThread();
      }
    }
  }

  function init() {
    keyTarget.addEventListener('keydown', handleKeyDown, true);
  }

  function destroy() {
    keyTarget.removeEventListener('keydown', handleKeyDown, true);
    clearPendingNewThread();
  }

  return {
    id: NEW_THREAD_FEATURE_ID,
    init,
    destroy,
    sync: advancePendingNewThread,
  };
}

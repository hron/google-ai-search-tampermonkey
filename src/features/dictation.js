import { findMicrophoneButton, isAiModePage } from '../lib/dom.js';

export const DICTATION_FEATURE_ID = 'dictation';

function isCtrlM(event) {
  if (!event || !event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return false;
  if (event.isComposing || event.keyCode === 229) return false;
  const keyMatch = typeof event.key === 'string' && event.key.toLowerCase() === 'm';
  const codeMatch = event.code === 'KeyM';
  return keyMatch || codeMatch;
}

export function findDictationButton(doc = document) {
  return findMicrophoneButton(doc);
}

export function createDictationFeature({ doc = document } = {}) {
  const view = doc.defaultView || null;
  const keyTarget = view || doc;

  function handleKeyDown(event) {
    if (!isCtrlM(event)) return;
    if (!isAiModePage(doc)) return;

    const button = findDictationButton(doc);
    if (!button || typeof button.click !== 'function') return;

    event.preventDefault();
    event.stopPropagation();
    if (typeof event.stopImmediatePropagation === 'function') {
      event.stopImmediatePropagation();
    }

    if (!event.repeat) {
      button.click();
    }
  }

  function init() {
    keyTarget.addEventListener('keydown', handleKeyDown, true);
  }

  function destroy() {
    keyTarget.removeEventListener('keydown', handleKeyDown, true);
  }

  return {
    id: DICTATION_FEATURE_ID,
    init,
    destroy,
  };
}

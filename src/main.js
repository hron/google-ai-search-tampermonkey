import { createCitationChipsFeature } from './features/citation-chips.js';
import { createContinueInGeminiFeature } from './features/continue-in-gemini.js';
import { createDictationFeature } from './features/dictation.js';
import { createPageScrollFeature } from './features/page-scroll.js';
import { createSearchThreadsFeature } from './features/search-threads.js';
import { createSidebarToggleFeature } from './features/sidebar-toggle.js';

export function bootstrapGoogleAiSearchShortcuts(doc = document) {
  const features = [
    createPageScrollFeature({ doc }),
    createSearchThreadsFeature({ doc, observe: true }),
    createSidebarToggleFeature({ doc }),
    createDictationFeature({ doc }),
    createCitationChipsFeature({ doc }),
    createContinueInGeminiFeature({ doc, observe: true }),
  ];

  for (const feature of features) {
    feature.init();
  }

  return {
    features,
    destroy() {
      for (const feature of features) {
        feature.destroy();
      }
    },
  };
}

if (typeof document !== 'undefined') {
  bootstrapGoogleAiSearchShortcuts(document);
}

import { useEffect } from 'react';

const BASE = 'RescueAI by Dellivery';

/** Sets a descriptive document title per screen so tabs, history and screen readers make sense. */
export function usePageTitle(title) {
  useEffect(() => {
    document.title = title ? `${title} · ${BASE}` : `${BASE}: Give missed deliveries a second chance`;
  }, [title]);
}

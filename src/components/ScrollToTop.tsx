import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';

/**
 * ScrollManager Component
 * - Resets window scroll position to top when the route changes
 * - Handles smooth scroll to hash/anchor elements
 * - Handles mobile menu scroll behavior
 *
 * Every navigation resets the page, including a same-path navigation and a
 * navigation that lands after the lazy route has mounted. The old version only
 * watched `pathname`, so a route that mounted late (or a browser that restored
 * the previous scroll position) could open a long page — Support Tickets was
 * the visible case — halfway down instead of at the top.
 */
export function ScrollToTop() {
  const { pathname, hash, key } = useLocation();

  // The browser restores the last scroll position on reload/back by default.
  // Managed here only, so the reset below is not undone a frame later.
  useEffect(() => {
    if ('scrollRestoration' in window.history) {
      window.history.scrollRestoration = 'manual';
    }
  }, []);

  useEffect(() => {
    // If there's a hash, scroll to that element
    if (hash) {
      const id = hash.replace('#', '');
      const scrollToHash = () => {
        const element = document.getElementById(id);
        if (element) {
          element.scrollIntoView({ behavior: 'smooth', block: 'start' });
          return true;
        }
        return false;
      };
      // The target may belong to a lazy route that has not mounted yet.
      if (!scrollToHash()) {
        const timer = window.setTimeout(scrollToHash, 120);
        return () => window.clearTimeout(timer);
      }
      return;
    }

    // Otherwise scroll to top instantly
    const reset = () => {
      window.scrollTo(0, 0);
      // Fallback for browsers that don't support scrollTo
      document.documentElement.scrollTop = 0;
      document.body.scrollTop = 0;
    };

    reset();
    // A lazy route renders its content after this effect runs. A focused input
    // or a late layout shift can move the page again, so reset once the frame
    // and once after mount settle.
    const raf = window.requestAnimationFrame(reset);
    const timer = window.setTimeout(reset, 80);
    return () => {
      window.cancelAnimationFrame(raf);
      window.clearTimeout(timer);
    };
  }, [pathname, hash, key]);

  return null;
}

/**
 * Smooth scroll to element by ID
 * Used for in-page navigation
 */
// eslint-disable-next-line react-refresh/only-export-components
export function scrollToElement(elementId: string) {
  const element = document.getElementById(elementId);
  if (element) {
    element.scrollIntoView({
      behavior: 'smooth',
      block: 'start',
    });
  }
}

/**
 * Scroll to top utility
 */
// eslint-disable-next-line react-refresh/only-export-components
export function scrollToTop() {
  window.scrollTo({
    top: 0,
    left: 0,
    behavior: 'smooth',
  });
}

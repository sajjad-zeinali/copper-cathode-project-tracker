import { useLayoutEffect } from 'react';
import { useLocation } from 'react-router-dom';

/**
 * Declarative routers (HashRouter here) do not manage scroll position, and
 * React Router's <ScrollRestoration> requires a data router. Take control of
 * scroll restoration so every route navigation — including Back/Forward —
 * starts at the top, while same-route state changes leave scrolling alone.
 */
export function ScrollToTop() {
  const { key } = useLocation();

  useLayoutEffect(() => {
    const previous = window.history.scrollRestoration;
    window.history.scrollRestoration = 'manual';
    return () => {
      window.history.scrollRestoration = previous;
    };
  }, []);

  useLayoutEffect(() => {
    window.scrollTo(0, 0);
  }, [key]);

  return null;
}

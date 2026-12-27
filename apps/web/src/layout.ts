// Which arrangement a screen gets. It goes by shape, not only width: the iPhone Duo's outer screen (466 x 678 points,
// less Safari's bars) is as wide as a phone but much shorter. The stylesheets repeat these queries: keep them in step.

/** The war, hangar and shipyard put their panel in a sheet along the bottom; otherwise it is beside the view. */
export const SHEET = '(max-width: 900px) and (orientation: portrait), (max-width: 900px) and (min-height: 601px)';
/** An upright screen too short for a phone's proportions: the sheet gets more of it. */
export const SQUAT = '(max-width: 600px) and (orientation: portrait) and (min-aspect-ratio: 62/100)';
/** Fleet battles: the panel lies along the bottom; otherwise it is on the right. */
export const PANEL_UNDER = '(max-width: 1100px) and (orientation: portrait), (max-width: 720px) and (min-height: 601px)';

/** Call `f` whenever the element changes size. Folding a phone can change it without a timely resize event. */
export function onResize(el: Element, f: () => void): () => void {
  const o = new ResizeObserver(f);
  o.observe(el);
  return () => o.disconnect();
}

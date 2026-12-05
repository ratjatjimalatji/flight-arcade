import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import type { Tour, View } from '../tours';

const PAD = 6;

/**
 * Coach marks: a spotlight around the step's element and a card next to it.
 * Not modal: the page stays usable, so people can try the thing being shown.
 * Esc or "End tour" closes it; focus moves to each step's title.
 */
export function TourGuide({ tour, onView, onClose }: {
  tour: Tour;
  onView: (v: View) => void;
  onClose: (finished: boolean) => void;
}) {
  const [i, setI] = useState(0);
  const [rect, setRect] = useState<DOMRect | null>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const step = tour.steps[i];
  const last = i === tour.steps.length - 1;

  // Switch area first, then find the element once it has rendered.
  useEffect(() => {
    if (step.view) onView(step.view);
  }, [step, onView]);

  useLayoutEffect(() => {
    let raf = 0;
    let scrolled = false;
    const find = () => {
      const el = step.target ? document.querySelector<HTMLElement>(`[data-tour="${step.target}"]`) : null;
      if (el && !scrolled) {
        el.scrollIntoView({ block: 'center', behavior: 'auto' });
        scrolled = true;
      }
      const r = el?.getBoundingClientRect() ?? null;
      setRect((prev) =>
        r && r.width > 0
          ? prev && prev.x === r.x && prev.y === r.y && prev.width === r.width && prev.height === r.height ? prev : r
          : null,
      );
      raf = requestAnimationFrame(find);
    };
    raf = requestAnimationFrame(find);
    return () => cancelAnimationFrame(raf);
  }, [step]);

  useEffect(() => {
    titleRef.current?.focus();
  }, [i]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.querySelector('dialog[open]')) onClose(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  // Card below the element if there is room, otherwise above; centred when there is no element.
  const vh = window.innerHeight;
  const card: CSSProperties = rect
    ? rect.bottom + 220 < vh
      ? { top: rect.bottom + PAD + 10, left: clampLeft(rect.left) }
      : { bottom: vh - rect.top + PAD + 10, left: clampLeft(rect.left) }
    : {};

  return (
    <div className="tour" aria-live="polite">
      {rect ? (
        <div
          className="tour-spot"
          aria-hidden="true"
          style={{ top: rect.top - PAD, left: rect.left - PAD, width: rect.width + PAD * 2, height: rect.height + PAD * 2 }}
        />
      ) : (
        <div className="tour-dim" aria-hidden="true" />
      )}
      <div className={`tour-card${rect ? '' : ' centred'}`} style={card} role="dialog" aria-labelledby="tour-step-title">
        <p className="eyebrow">
          {tour.title} · {i + 1}/{tour.steps.length}
        </p>
        <h2 id="tour-step-title" ref={titleRef} tabIndex={-1}>{step.title}</h2>
        <p>{step.body}</p>
        {step.api && <p className="tour-api"><code>{step.api}</code></p>}
        {step.target && !rect && (
          <p className="muted tour-missing">That part isn't on screen for your role or data right now.</p>
        )}
        <div className="row">
          <button className="btn" onClick={() => setI(i - 1)} disabled={i === 0}>Back</button>
          {last ? (
            <button className="btn primary" onClick={() => onClose(true)}>Done</button>
          ) : (
            <button className="btn primary" onClick={() => setI(i + 1)}>Next</button>
          )}
          <button className="btn ghost" onClick={() => onClose(false)}>End tour</button>
        </div>
      </div>
    </div>
  );
}

function clampLeft(x: number): number {
  const w = Math.min(380, window.innerWidth - 24);
  return Math.max(12, Math.min(x, window.innerWidth - w - 12));
}

/** GUIDE menu in the header: every tour, with the ones for roles you don't have marked. */
export function GuideMenu({ tours, canRun, onStart }: {
  tours: Tour[];
  canRun: (t: Tour) => boolean;
  onStart: (t: Tour) => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);

  return (
    <div className="guide" ref={ref}>
      <button type="button" className="btn guide-btn" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        ? GUIDE
      </button>
      {open && (
        <ul className="guide-menu">
          {tours.map((t) => {
            const ok = canRun(t);
            return (
              <li key={t.id}>
                <button
                  type="button"
                  disabled={!ok}
                  onClick={() => {
                    setOpen(false);
                    onStart(t);
                  }}
                >
                  <span>{t.title}</span>
                  <small>{ok ? `${t.steps.length} steps` : `Log in as ${t.role} or higher`}</small>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

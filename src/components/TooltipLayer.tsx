import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

type Placement = 'top' | 'bottom' | 'left' | 'right';

interface ActiveTooltip {
  target: HTMLElement;
  text: string;
  shortcut?: string;
  preferredPlacement?: Placement;
  id: number;
}

interface ComputedPosition {
  top: number;
  left: number;
  placement: Placement;
  arrowOffset: number;
}

const SHOW_DELAY_MS = 900;
const VIEWPORT_MARGIN = 8;
const GAP = 9;

let nextTooltipId = 1;

function resolveTargetElement(raw: EventTarget | null): HTMLElement | null {
  if (!(raw instanceof Element)) return null;

  // Walk up to find the nearest element with data-tooltip or a native title attribute
  const el = raw.closest('[data-tooltip], [title]') as HTMLElement | null;
  if (!el) return null;

  const tag = el.tagName.toLowerCase();
  // Never intercept iframe/svg document titles
  if (tag === 'iframe' || tag === 'svg' || tag === 'title') return null;

  // Upgrade native title -> data-tooltip once so browser default box never appears
  const nativeTitle = el.getAttribute('title');
  if (nativeTitle && nativeTitle.trim()) {
    if (!el.getAttribute('data-tooltip')) {
      el.setAttribute('data-tooltip', nativeTitle.trim());
    }
    el.removeAttribute('title');
  }

  const text = el.getAttribute('data-tooltip')?.trim();
  if (!text) return null;

  return el;
}

function getPlacementPreference(el: HTMLElement, rect: DOMRect): Placement {
  const explicit = el.getAttribute('data-tooltip-placement');
  if (
    explicit === 'top' ||
    explicit === 'bottom' ||
    explicit === 'left' ||
    explicit === 'right'
  ) {
    return explicit;
  }

  // Buttons in top header open downward; controls near the bottom edge open upward
  if (rect.top < 72) return 'bottom';
  if (window.innerHeight - rect.bottom < 56) return 'top';
  return 'top';
}

function computeTooltipPosition(
  targetRect: DOMRect,
  tipRect: DOMRect,
  preferred: Placement
): ComputedPosition {
  const vw = window.innerWidth;
  const vh = window.innerHeight;

  let placement: Placement = preferred;

  // Flip vertically/horizontally when there is insufficient room
  if (placement === 'top' && targetRect.top - tipRect.height - GAP < VIEWPORT_MARGIN) {
    if (vh - targetRect.bottom - tipRect.height - GAP >= VIEWPORT_MARGIN) {
      placement = 'bottom';
    }
  } else if (
    placement === 'bottom' &&
    targetRect.bottom + tipRect.height + GAP > vh - VIEWPORT_MARGIN
  ) {
    if (targetRect.top - tipRect.height - GAP >= VIEWPORT_MARGIN) {
      placement = 'top';
    }
  } else if (
    placement === 'right' &&
    targetRect.right + tipRect.width + GAP > vw - VIEWPORT_MARGIN
  ) {
    if (targetRect.left - tipRect.width - GAP >= VIEWPORT_MARGIN) {
      placement = 'left';
    }
  } else if (
    placement === 'left' &&
    targetRect.left - tipRect.width - GAP < VIEWPORT_MARGIN
  ) {
    if (vw - targetRect.right - tipRect.width - GAP >= VIEWPORT_MARGIN) {
      placement = 'right';
    }
  }

  let top = 0;
  let left = 0;
  let arrowOffset = 0;

  if (placement === 'top' || placement === 'bottom') {
    const centerX = targetRect.left + targetRect.width / 2;
    const rawLeft = centerX - tipRect.width / 2;
    left = Math.max(
      VIEWPORT_MARGIN,
      Math.min(vw - tipRect.width - VIEWPORT_MARGIN, rawLeft)
    );
    top =
      placement === 'top'
        ? targetRect.top - tipRect.height - GAP
        : targetRect.bottom + GAP;
    arrowOffset = Math.max(
      10,
      Math.min(tipRect.width - 10, centerX - left)
    );
  } else {
    const centerY = targetRect.top + targetRect.height / 2;
    const rawTop = centerY - tipRect.height / 2;
    top = Math.max(
      VIEWPORT_MARGIN,
      Math.min(vh - tipRect.height - VIEWPORT_MARGIN, rawTop)
    );
    left =
      placement === 'right'
        ? targetRect.right + GAP
        : targetRect.left - tipRect.width - GAP;
    arrowOffset = Math.max(
      8,
      Math.min(tipRect.height - 8, centerY - top)
    );
  }

  return { top, left, placement, arrowOffset };
}

function getEnterTransform(placement: Placement): string {
  switch (placement) {
    case 'bottom':
      return 'translate3d(0, -4px, 0)';
    case 'left':
      return 'translate3d(4px, 0, 0)';
    case 'right':
      return 'translate3d(-4px, 0, 0)';
    case 'top':
    default:
      return 'translate3d(0, 4px, 0)';
  }
}

export const TooltipLayer: React.FC = () => {
  const [active, setActive] = useState<ActiveTooltip | null>(null);
  const [position, setPosition] = useState<ComputedPosition | null>(null);
  const [portalRoot, setPortalRoot] = useState<HTMLElement>(() =>
    typeof document !== 'undefined' ? document.body : (null as unknown as HTMLElement)
  );

  const tipRef = useRef<HTMLDivElement>(null);
  const showTimerRef = useRef<number | null>(null);
  const currentTargetRef = useRef<HTMLElement | null>(null);

  // Follow fullscreen root so tooltips stay visible in fullscreen video mode
  useEffect(() => {
    const updateRoot = () => {
      setPortalRoot((document.fullscreenElement as HTMLElement) || document.body);
    };
    updateRoot();
    document.addEventListener('fullscreenchange', updateRoot);
    return () => document.removeEventListener('fullscreenchange', updateRoot);
  }, []);

  useEffect(() => {
    const clearTimer = () => {
      if (showTimerRef.current !== null) {
        window.clearTimeout(showTimerRef.current);
        showTimerRef.current = null;
      }
    };

    const hide = () => {
      clearTimer();
      currentTargetRef.current = null;
      setActive(null);
      setPosition(null);
    };

    const scheduleShow = (el: HTMLElement) => {
      // Keep reading live text in case button toggled (e.g. Play -> Pause, Mute -> Unmute)
      const text = el.getAttribute('data-tooltip')?.trim();
      if (!text) return;

      const shortcut = el.getAttribute('data-tooltip-shortcut')?.trim() || undefined;
      const explicit = el.getAttribute('data-tooltip-placement');
      const preferredPlacement =
        explicit === 'top' ||
        explicit === 'bottom' ||
        explicit === 'left' ||
        explicit === 'right'
          ? explicit
          : undefined;

      if (currentTargetRef.current === el) {
        setActive((prev) =>
          prev && prev.target === el
            ? prev.text === text && prev.shortcut === shortcut
              ? prev
              : { ...prev, text, shortcut, preferredPlacement }
            : { target: el, text, shortcut, preferredPlacement, id: nextTooltipId++ }
        );
        return;
      }

      clearTimer();
      currentTargetRef.current = el;

      showTimerRef.current = window.setTimeout(() => {
        showTimerRef.current = null;
        if (!el.isConnected) {
          hide();
          return;
        }
        const liveText = el.getAttribute('data-tooltip')?.trim();
        if (!liveText) {
          hide();
          return;
        }
        const liveShortcut =
          el.getAttribute('data-tooltip-shortcut')?.trim() || undefined;
        setActive({
          target: el,
          text: liveText,
          shortcut: liveShortcut,
          preferredPlacement,
          id: nextTooltipId++,
        });
      }, SHOW_DELAY_MS);
    };

    const onPointerOver = (e: PointerEvent) => {
      // Skip touch pointers to prevent sticky tooltips on phones/tablets
      if (e.pointerType === 'touch') return;
      const target = resolveTargetElement(e.target);
      if (!target) {
        if (currentTargetRef.current) hide();
        return;
      }
      scheduleShow(target);
    };

    const onPointerOut = (e: PointerEvent) => {
      if (!currentTargetRef.current) return;
      const related = e.relatedTarget as Node | null;
      if (related && currentTargetRef.current.contains(related)) return;
      const nextTarget = resolveTargetElement(related);
      if (nextTarget === currentTargetRef.current) return;
      hide();
    };

    const onFocusIn = (e: FocusEvent) => {
      const target = resolveTargetElement(e.target);
      if (!target) return;
      // Only show on keyboard focus (:focus-visible) so clicking doesn't stick tooltips
      try {
        if (!target.matches(':focus-visible')) return;
      } catch {
        // Fallback for older engines
      }
      scheduleShow(target);
    };

    const onFocusOut = () => hide();

    const onPointerDown = () => hide();

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') hide();
    };

    const onScrollOrResize = () => hide();

    document.addEventListener('pointerover', onPointerOver, true);
    document.addEventListener('pointerout', onPointerOut, true);
    document.addEventListener('focusin', onFocusIn, true);
    document.addEventListener('focusout', onFocusOut, true);
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('scroll', onScrollOrResize, true);
    window.addEventListener('resize', onScrollOrResize);
    window.addEventListener('blur', onScrollOrResize);

    return () => {
      clearTimer();
      document.removeEventListener('pointerover', onPointerOver, true);
      document.removeEventListener('pointerout', onPointerOut, true);
      document.removeEventListener('focusin', onFocusIn, true);
      document.removeEventListener('focusout', onFocusOut, true);
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('scroll', onScrollOrResize, true);
      window.removeEventListener('resize', onScrollOrResize);
      window.removeEventListener('blur', onScrollOrResize);
    };
  }, []);

  // Measure target + tooltip and clamp neatly inside viewport
  useLayoutEffect(() => {
    if (!active || !tipRef.current || !active.target.isConnected) return;
    const targetRect = active.target.getBoundingClientRect();
    if (targetRect.width === 0 && targetRect.height === 0) {
      setActive(null);
      return;
    }
    const tipRect = tipRef.current.getBoundingClientRect();
    const preferred =
      active.preferredPlacement || getPlacementPreference(active.target, targetRect);
    setPosition(computeTooltipPosition(targetRect, tipRect, preferred));
  }, [active]);

  // Keep tooltip text fresh when target's data-tooltip changes while hovered (e.g. Play -> Pause)
  useEffect(() => {
    if (!active?.target) return;
    const observer = new MutationObserver(() => {
      if (!active.target.isConnected) {
        setActive(null);
        return;
      }
      const nextText = active.target.getAttribute('data-tooltip')?.trim();
      const nextShortcut =
        active.target.getAttribute('data-tooltip-shortcut')?.trim() || undefined;
      if (!nextText) {
        setActive(null);
        return;
      }
      setActive((prev) =>
        prev && (prev.text !== nextText || prev.shortcut !== nextShortcut)
          ? { ...prev, text: nextText, shortcut: nextShortcut }
          : prev
      );
    });
    observer.observe(active.target, {
      attributes: true,
      attributeFilter: ['data-tooltip', 'data-tooltip-shortcut'],
    });
    return () => observer.disconnect();
  }, [active]);

  if (!active || !portalRoot) return null;

  const placement = position?.placement ?? 'bottom';
  const isMeasured = Boolean(position);

  const arrowStyle: React.CSSProperties =
    placement === 'top'
      ? { bottom: -4, left: (position?.arrowOffset ?? 12) - 4 }
      : placement === 'bottom'
      ? { top: -4, left: (position?.arrowOffset ?? 12) - 4 }
      : placement === 'right'
      ? { left: -4, top: (position?.arrowOffset ?? 12) - 4 }
      : { right: -4, top: (position?.arrowOffset ?? 12) - 4 };

  const arrowBorderClass =
    placement === 'top'
      ? 'border-b border-r'
      : placement === 'bottom'
      ? 'border-t border-l'
      : placement === 'right'
      ? 'border-b border-l'
      : 'border-t border-r';

  const containerStyle: React.CSSProperties = {
    position: 'fixed',
    top: position ? position.top : -9999,
    left: position ? position.left : -9999,
    visibility: isMeasured ? 'visible' : 'hidden',
    ['--tooltip-enter-from' as string]: getEnterTransform(placement),
  };

  return createPortal(
    <div
      key={active.id}
      ref={tipRef}
      role="tooltip"
      style={containerStyle}
      className={`pointer-events-none select-none z-[9999] max-w-[260px] px-2.5 py-1.5 rounded-[8px] bg-[#141414] text-white border border-white/12 shadow-[0_8px_24px_rgba(0,0,0,0.28)] text-[12px] font-medium leading-[1.25] tracking-[-0.005em] flex items-center gap-2 whitespace-normal break-words ${
        isMeasured ? 'animate-tooltip-in' : ''
      }`}
    >
      <span>{active.text}</span>
      {active.shortcut && (
        <kbd className="px-1.5 py-0.5 rounded-[4px] bg-white/14 border border-white/15 text-[10px] font-semibold uppercase leading-none text-white/90 font-sans tracking-wide shrink-0">
          {active.shortcut}
        </kbd>
      )}
      <span
        aria-hidden="true"
        style={arrowStyle}
        className={`absolute w-2 h-2 rotate-45 bg-[#141414] border-white/12 ${arrowBorderClass}`}
      />
    </div>,
    portalRoot
  );
};

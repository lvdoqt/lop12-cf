/**
 * Client-side mobile enhancer for online exam questions.
 * Wraps wide tables, non-KaTeX SVGs, and images in horizontally scrollable containers
 * so variation tables, statistical tables, and graphs never get clipped or squished on phones.
 */

function parseSvgSize(svg: SVGElement): { width: number; height: number } {
  const rect = svg.getBoundingClientRect();
  if (rect.width > 0 || rect.height > 0) {
    return { width: rect.width, height: rect.height };
  }
  const attrW = parseFloat(svg.getAttribute('width') || '0');
  const attrH = parseFloat(svg.getAttribute('height') || '0');
  if (attrW > 0 || attrH > 0) {
    return { width: attrW, height: attrH };
  }
  const vb = (svg.getAttribute('viewBox') || '').trim().split(/[\s,]+/);
  if (vb.length === 4) {
    return {
      width: parseFloat(vb[2]) || 0,
      height: parseFloat(vb[3]) || 0,
    };
  }
  return { width: 0, height: 0 };
}

function wrapInScrollBox(el: HTMLElement | SVGElement, extraClass: string): HTMLDivElement | null {
  const existing = el.closest('.exam-scroll-box');
  if (existing instanceof HTMLDivElement) {
    if (!existing.classList.contains(extraClass)) {
      existing.classList.add(extraClass);
    }
    return existing;
  }

  const parent = el.parentNode;
  if (!parent) return null;

  const wrapper = document.createElement('div');
  wrapper.className = `exam-scroll-box ${extraClass}`;
  parent.insertBefore(wrapper, el);
  wrapper.appendChild(el);
  return wrapper;
}

function getOrCreateHint(box: HTMLElement): HTMLElement {
  const next = box.nextElementSibling;
  if (next && next.classList.contains('exam-scroll-hint')) {
    return next as HTMLElement;
  }
  const hint = document.createElement('div');
  hint.className = 'exam-scroll-hint hidden';
  hint.textContent = '↔ Kéo ngang để xem hết bảng / hình';
  box.parentNode?.insertBefore(hint, box.nextSibling);
  return hint;
}

export function enhanceExamScrollables(root: HTMLElement | null): () => void {
  if (!root || typeof window === 'undefined') {
    return () => {};
  }

  const containers = Array.from(
    root.querySelectorAll<HTMLElement>('.exam-rich-content, .question-text, .prose')
  );
  if (
    root.classList.contains('exam-rich-content') ||
    root.classList.contains('question-text') ||
    root.classList.contains('prose')
  ) {
    containers.unshift(root);
  }

  const cleanupFns: Array<() => void> = [];

  for (const container of containers) {
    // 1. Wrap tables
    container.querySelectorAll<HTMLTableElement>('table').forEach((table) => {
      wrapInScrollBox(table, 'exam-table-scroll');
    });

    // 2. Wrap large standalone SVGs (variation tables / TikZ / GeoGebra SVGs), skipping KaTeX & buttons
    container.querySelectorAll<SVGSVGElement>('svg').forEach((svg) => {
      if (svg.closest('.katex, button, a, .exam-scroll-box')) return;
      const { width } = parseSvgSize(svg);
      if (width > 48) {
        wrapInScrollBox(svg, 'exam-svg-scroll');
      }
    });

    // 3. Wrap images inside rich content
    container.querySelectorAll<HTMLImageElement>('img').forEach((img) => {
      if (img.closest('.katex')) return;
      wrapInScrollBox(img, 'exam-media-scroll');
    });

    // 4. Wrap wide inline KaTeX blocks (e.g. \begin{array} variation tables)
    container.querySelectorAll<HTMLElement>('.katex').forEach((katexEl) => {
      if (katexEl.closest('.katex-display, .exam-scroll-box')) return;
      const parentWidth = katexEl.parentElement?.clientWidth || container.clientWidth || 0;
      const hasArray = Boolean(katexEl.querySelector('.mtable'));
      if (hasArray || (parentWidth > 0 && katexEl.scrollWidth > parentWidth + 4)) {
        wrapInScrollBox(katexEl, 'exam-math-scroll');
      }
    });
  }

  const updateScrollState = () => {
    const isMobile = window.innerWidth < 768;

    // Update image sizing on mobile so wide statistical/variation-table images stay sharp & scrollable
    root.querySelectorAll<HTMLDivElement>('.exam-media-scroll').forEach((wrapper) => {
      const img = wrapper.querySelector<HTMLImageElement>('img');
      if (!img) return;
      const boxWidth = wrapper.clientWidth;
      if (isMobile && boxWidth > 0 && img.complete && img.naturalWidth > boxWidth + 16) {
        const targetWidth = Math.min(img.naturalWidth, Math.max(Math.round(boxWidth * 1.85), 680));
        img.style.width = `${targetWidth}px`;
        img.style.maxWidth = 'none';
        img.style.height = 'auto';
      } else {
        img.style.width = '';
        img.style.maxWidth = '';
        img.style.height = '';
      }
    });

    // Measure overflow for all scroll boxes (including already-wrapped standalone image boxes)
    root.querySelectorAll<HTMLElement>('.exam-scroll-box').forEach((box) => {
      const overflowing = box.scrollWidth > box.clientWidth + 4;
      box.dataset.scrollable = overflowing ? 'true' : 'false';
      const hint = getOrCreateHint(box);
      if (overflowing) {
        hint.classList.remove('hidden');
      } else {
        hint.classList.add('hidden');
      }
    });

    // Mark overflowing KaTeX display formulas/arrays
    root.querySelectorAll<HTMLElement>('.katex-display').forEach((kd) => {
      const overflowing = kd.scrollWidth > kd.clientWidth + 4;
      kd.dataset.scrollable = overflowing ? 'true' : 'false';
    });
  };

  // Attach load listener to unloaded images
  root.querySelectorAll<HTMLImageElement>('.exam-media-scroll img, .exam-rich-content img, .question-text img').forEach((img) => {
    if (!img.complete) {
      const onLoad = () => updateScrollState();
      img.addEventListener('load', onLoad, { once: true });
      cleanupFns.push(() => img.removeEventListener('load', onLoad));
    }
  });

  // Initial measurement (plus a microtask/frame check for late layout/KaTeX paint)
  updateScrollState();
  const rafId = window.requestAnimationFrame(() => updateScrollState());
  const lateTimer = window.setTimeout(() => updateScrollState(), 250);

  let resizeTimer: number | undefined;
  const onResize = () => {
    if (resizeTimer !== undefined) window.clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(updateScrollState, 120);
  };
  window.addEventListener('resize', onResize);

  return () => {
    window.cancelAnimationFrame(rafId);
    window.clearTimeout(lateTimer);
    if (resizeTimer !== undefined) window.clearTimeout(resizeTimer);
    window.removeEventListener('resize', onResize);
    cleanupFns.forEach((fn) => fn());
  };
}

// src/test/a11ySharedComponents.test.ts
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

describe('a11y shared components', () => {
  it('ModalShell close button has aria-label', () => {
    const src = readFileSync('src/components/ModalShell.tsx', 'utf8');
    expect(src).toMatch(/aria-label="Close modal"/);
  });
  it('Toast dismiss button has aria-label', () => {
    const src = readFileSync('src/components/Toast.tsx', 'utf8');
    expect(src).toMatch(/aria-label="Dismiss notification"/);
  });
  it('SiteFooter social links have aria-labels', () => {
    const src = readFileSync('src/components/SiteFooter.tsx', 'utf8');
    expect(src).toMatch(/aria-label="Growlanzo on X \(Twitter\)"/);
    expect(src).toMatch(/aria-label="Growlanzo on Instagram"/);
    expect(src).toMatch(/aria-label="Growlanzo on LinkedIn"/);
  });
  it('social icons meet 44px touch target', () => {
    const src = readFileSync('src/components/SiteFooter.tsx', 'utf8');
    expect(src).toMatch(/h-11 w-11/);
  });
});
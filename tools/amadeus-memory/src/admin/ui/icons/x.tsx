import type { SVGProps } from 'react';

// Keyline Icons, rounded stroke X. MIT; see LICENSE in this directory.
// https://github.com/keyline-icons/keyline-icons/blob/main/icons/stroke/x.svg
/** @summary Keyline close glyph, inheriting the surrounding text color. */
export function XIcon(props: SVGProps<SVGSVGElement>) {
  return <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none"
    stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}>
    <path d="M7 7L17 17M17 7L7 17" />
  </svg>;
}

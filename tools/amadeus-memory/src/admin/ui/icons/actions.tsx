import { XIcon } from './x.tsx';

// Local action glyphs on the same 24px rounded-stroke grid as the existing close icon.
const paths = {
  refresh:'M20 7v5h-5 M4 17v-5h5 M5 9a8 8 0 0 1 13-4l2 2 M4 17l2 2a8 8 0 0 0 13-4',
  previous:'M15 5l-7 7 7 7',
  next:'M9 5l7 7-7 7',
  filter:'M3 4h18l-7 8v6l-4 2v-8z',
  open:'M13 4h7v7 M20 4l-9 9 M11 5H5v14h14v-6',
  edit:'M4 20l5-1 11-11-5-5L4 14z M13 5l5 5',
  save:'M4 4h14l2 2v14H4z M8 4v6h8V4 M8 20v-6h8v6',
  copy:'M8 8h12v12H8z M16 8V4H4v12h4',
  check:'M5 12l5 5L19 7',
  collapse:'M6 15l6-6 6 6',
  expand:'M6 9l6 6 6-6',
  clear:'M4 7h16 M9 7V4h6v3 M6 7l1 13h10l1-13 M10 11v5 M14 11v5',
  cancel:'',
} as const;
export type ActionIconName=keyof typeof paths;

/** @summary Small decorative glyph; the containing button owns its accessible name. */
export function ActionIcon({name}:{name:ActionIconName}) {
  if(name==='cancel') return <XIcon/>;
  return <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[name]}/></svg>;
}

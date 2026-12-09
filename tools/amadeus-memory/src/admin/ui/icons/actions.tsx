import { RefreshCw, ChevronLeft, ChevronRight, Filter, ExternalLink, Pencil, Save, Copy, Check, ChevronUp, ChevronDown, Trash2, X } from 'lucide-react';

// Standard Lucide glyphs, tree-shaken by the existing client builds.
const icons={
  refresh:RefreshCw, previous:ChevronLeft, next:ChevronRight, filter:Filter,
  open:ExternalLink, edit:Pencil, save:Save, copy:Copy, check:Check,
  collapse:ChevronUp, expand:ChevronDown, clear:Trash2, cancel:X,
} as const;
export type ActionIconName=keyof typeof icons;

/** Decorative glyph; the containing button owns its accessible name. */
export function ActionIcon({name}:{name:ActionIconName}) {
  const Icon=icons[name];
  return <Icon aria-hidden="true"/>;
}
